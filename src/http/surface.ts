// The BlueticksSurface the vendored tool defs call, implemented over /v1 HTTP.
//
// Mirrors the hosted server's in-process adapter
// (whatsapp-scheduler-backend src/mcp/services/in-process-blueticks.ts) route by
// route, reusing the same argument mappers (tool-defs/surface-mapping.ts, plus
// the adapter-local ones ported into ./v1-mapping.ts), so a tool call reaches
// /v1 with the same query and body whichever server it runs on.
//
// Not provided, and why:
// - `chats.resolveIdentities`: no /v1 route. The manifest does not list `resolve_identity`.
// - agent messages: no /v1 route serves them to an API key.
// - `chats.listMessagesBatch`: no /v1 route. The chats tool falls back to one
//   `listMessages` call per chat when it is absent.
// - agents / agent schedules: no /v1 route serves them to an API key.
// - suno, images, voice, followups, calendar, browsePage, qualifyLead,
//   reportCapabilityGap, boards, files, aiConversations: agent-session or
//   hosted-only tools; the npm manifest does not register them.
import type {
  BlueticksAudiencesApi,
  BlueticksCampaignsApi,
  BlueticksChatsApi,
  BlueticksContactsApi,
  BlueticksEnginesApi,
  BlueticksGroupsApi,
  BlueticksMessagesApi,
  BlueticksSurface,
  BlueticksTasksApi,
  BlueticksUtilsApi,
  BlueticksWebhooksApi,
} from "../tool-defs";
import {
  compact,
  mapBatchAcksBody,
  mapChatsSendBody,
  mapEngineTarget,
  mapGroupGetQuery,
  mapLatestChatsQuery,
  mapListChatsQuery,
  mapListContactsQuery,
  mapListMessagesQuery,
  mapLoadOlderBody,
} from "../tool-defs/surface-mapping";
import { BlueticksApiError, type HttpTransport, seg } from "./transport";
import {
  buildScheduledMessagePatch,
  buildScheduledMessagesListQuery,
  buildScheduledSendBody,
  omitSigningSecret,
} from "./v1-mapping";

/** The surface this package serves: every core API, plus tasks on the user's UI boards. */
export type HttpSurface = Pick<
  BlueticksSurface,
  | "audiences"
  | "campaigns"
  | "chats"
  | "contacts"
  | "engines"
  | "groups"
  | "messages"
  | "utils"
  | "webhooks"
> & { tasks: BlueticksTasksApi };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * BE#1599 (mirrors the hosted fix, whatsapp-scheduler-backend #2641): the in-process
 * engine-dispatch error for "zero engines online". It carries the same `data.code` the vendored
 * `toolErrorResult` maps to `no_engine_connected`, so both servers answer the model alike.
 */
export class NoEngineOnlineError extends Error {
  readonly statusCode = 503;
  readonly data: { readonly code: "no_engine_online" } = { code: "no_engine_online" };
  constructor() {
    super("No WhatsApp engine is connected for this account");
    this.name = "NoEngineOnlineError";
  }
}

/**
 * An empty /v1/messages page that no engine answered (no `answeredBy`) and the backup tier did
 * not fill (no `sources`). REST keeps answering 200 for it (BE#1553), so on its own it cannot be
 * told apart from a chat that is genuinely empty.
 */
function isUnansweredEmptyPage(page: unknown): boolean {
  return (
    isRecord(page) &&
    Array.isArray(page.data) &&
    page.data.length === 0 &&
    page.sources === undefined &&
    page.answeredBy === undefined
  );
}

/**
 * GET /v1/messages, with the BE#1599 rule: when nothing was read at all, say WhatsApp is not
 * connected instead of returning an empty page the model reports as "no messages". An agent
 * once told its owner a chat full of messages was empty this way. The engine list (`[]` = no
 * engine connected) is asked only for an unanswered empty page. If that probe itself fails, the
 * page is returned unchanged, as before.
 */
async function readMessages(http: HttpTransport, query: Record<string, unknown>): Promise<unknown> {
  const page = await http.get("/v1/messages", query);
  if (!isUnansweredEmptyPage(page)) return page;
  const engines = await http.get("/v1/engines").catch((): undefined => undefined);
  if (isRecord(engines) && Array.isArray(engines.data) && engines.data.length === 0) throw new NoEngineOnlineError();
  return page;
}

function audiences(http: HttpTransport): BlueticksAudiencesApi {
  return {
    list: (q) => http.get("/v1/audiences", q),
    get: (id) => http.get(`/v1/audiences/${seg(id)}`),
    create: (body) => http.post("/v1/audiences", body),
    update: (id, body) => http.patch(`/v1/audiences/${seg(id)}`, body),
    delete: (id) => http.delete(`/v1/audiences/${seg(id)}`),
    appendContacts: (id, contacts) => http.post(`/v1/audiences/${seg(id)}/contacts`, { contacts }),
    updateContact: (audienceId, contactId, body) =>
      http.patch(`/v1/audiences/${seg(audienceId)}/contacts/${seg(contactId)}`, body),
    deleteContact: (audienceId, contactId) =>
      http.delete(`/v1/audiences/${seg(audienceId)}/contacts/${seg(contactId)}`),
  };
}

function campaigns(http: HttpTransport): BlueticksCampaignsApi {
  return {
    list: (q) => http.get("/v1/campaigns", q),
    get: (id) => http.get(`/v1/campaigns/${seg(id)}`),
    // The surface is snake_case; v1 is camelCase.
    create: (body) =>
      http.post(
        "/v1/campaigns",
        compact({
          name: body.name,
          audienceId: body.audience_id,
          text: body.text,
          mediaUrl: body.media_url,
          mediaCaption: body.media_caption,
          onMissingVariable: body.on_missing_variable,
          sendAt: body.send_at,
          from: body.from,
        }),
      ),
    pause: (id) => http.post(`/v1/campaigns/${seg(id)}/pause`),
    resume: (id) => http.post(`/v1/campaigns/${seg(id)}/resume`),
    cancel: (id) => http.post(`/v1/campaigns/${seg(id)}/cancel`),
  };
}

function chats(http: HttpTransport): BlueticksChatsApi & { listAllMessages: NonNullable<BlueticksChatsApi["listAllMessages"]> } {
  return {
    list: (args = {}) => http.get("/v1/chats", mapListChatsQuery(args)),
    getLatestChatsAndMessages: (args = {}) => http.get("/v1/latest-chats", mapLatestChatsQuery(args)),
    get: (chatId, opts) => http.get(`/v1/chats/${seg(chatId)}`, mapEngineTarget(opts)),
    listMessages: (chatId, args = {}) => readMessages(http, { chatId, ...mapListMessagesQuery(args) }),
    // No chat: the engine searches every chat.
    listAllMessages: (args = {}) => readMessages(http, mapListMessagesQuery(args)),
    // BE#145: MCP callers get small images inlined as base64; plain REST gets a url only.
    getMedia: (chatId, key, opts) =>
      http.get(`/v1/messages/media/${seg(key)}`, { chatId, ...mapEngineTarget(opts), inline_base64: true }),
    // #2106: a write that names its Number / engine rides it in the query (the backend pins the call to it).
    markRead: (chatId, opts) => http.post(`/v1/chats/${seg(chatId)}/mark_read`, undefined, { query: mapEngineTarget(opts) }),
    react: (chatId, key, emoji, opts) => http.post(`/v1/messages/reactions/${seg(key)}`, { emoji }, { query: { chatId, ...mapEngineTarget(opts) } }),
    resolveIdentities: () =>
      Promise.reject(
        new BlueticksApiError({
          statusCode: 404,
          code: "not_found",
          message: "resolve_identity is not available with an API key. Use the hosted connector at https://api.blueticks.co/mcp.",
          requestId: null,
        }),
      ),
    // Native WhatsApp Business labels, for `inbox` with a label.
    listWaLabels: () => http.get("/v1/wa-labels"),
    getChatWaLabels: (chatId, opts) => http.get(`/v1/chats/${seg(chatId)}/wa-labels`, mapEngineTarget(opts)),
    getPollResults: (chatId, key, opts) => http.get(`/v1/messages/poll_results/${seg(key)}`, { chatId, ...mapEngineTarget(opts) }),
    archive: (chatId, opts) => http.post(`/v1/chats/${seg(chatId)}/archive`, undefined, { query: mapEngineTarget(opts) }),
    unarchive: (chatId, opts) => http.post(`/v1/chats/${seg(chatId)}/unarchive`, undefined, { query: mapEngineTarget(opts) }),
    batchMessageAcks: (body) => http.post("/v1/messages/acks", mapBatchAcksBody(body)),
    listParticipants: (chatId, opts) => http.get(`/v1/chats/${seg(chatId)}/participants`, mapEngineTarget(opts)),
    loadOlderMessages: (chatId, opts) =>
      http.post(`/v1/messages/load_older/${seg(chatId)}`, mapLoadOlderBody(opts ?? {}), {
        query: mapEngineTarget(opts),
      }),
    // Without a caller key no Idempotency-Key header is sent, so the server's
    // automatic chat+content key (#590) still guards a retried send.
    sendMessage: (chatId, body, opts) =>
      http.post(`/v1/messages/${seg(chatId)}`, mapChatsSendBody(body), {
        ...(opts?.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}),
      }),
  };
}

function contacts(http: HttpTransport): BlueticksContactsApi {
  return {
    list: (args = {}) => http.get("/v1/contacts", mapListContactsQuery(args)),
    getProfilePicture: (chatId) => http.get(`/v1/contacts/${seg(chatId)}/profile_picture`),
    // /v1 does not say whether every group's members are known, so never claim the list is complete.
    commonGroups: async (chatId) => {
      const page = await http.get(`/v1/contacts/${seg(chatId)}/common_groups`);
      if (!isRecord(page) || !Array.isArray(page.data)) return page;
      const groups = page.data.filter(isRecord).map((g) => ({ id: g.id, name: g.name }));
      return { groups, total: page.total, complete: false };
    },
  };
}

function engines(http: HttpTransport): BlueticksEnginesApi {
  return {
    status: () => http.get("/v1/engines"),
    logout: (target) => http.post("/v1/engines/logout", undefined, { query: mapEngineTarget(target) }),
    reload: (target) => http.post("/v1/engines/reload", undefined, { query: mapEngineTarget(target) }),
  };
}

function groups(http: HttpTransport): BlueticksGroupsApi {
  return {
    get: (groupId, opts) => http.get(`/v1/groups/${seg(groupId)}`, mapGroupGetQuery(opts)),
    create: (body, target) => http.post("/v1/groups", body, { query: mapEngineTarget(target) }),
    // PATCH answers with a status only; read the group back, as hosted does. Both calls go to the same number.
    update: async (groupId, body, target) => {
      const query = mapEngineTarget(target);
      await http.patch(`/v1/groups/${seg(groupId)}`, body, query);
      return http.get(`/v1/groups/${seg(groupId)}`, query);
    },
    leave: (groupId, target) => http.delete(`/v1/groups/${seg(groupId)}/members/me`, mapEngineTarget(target)),
    getPicture: (groupId, target) => http.get(`/v1/groups/${seg(groupId)}/picture`, mapEngineTarget(target)),
    setPicture: (groupId, body, target) => http.put(`/v1/groups/${seg(groupId)}/picture`, body, mapEngineTarget(target)),
    removePicture: (groupId, target) => http.delete(`/v1/groups/${seg(groupId)}/picture`, mapEngineTarget(target)),
  };
}

function messages(http: HttpTransport): BlueticksMessagesApi {
  return {
    send: (body) => http.post(`/v1/scheduled-messages/${seg(body.to)}`, buildScheduledSendBody(body)),
    get: (id) => http.get(`/v1/scheduled-messages/${seg(id)}`),
    list: (q) => http.get("/v1/scheduled-messages", { ...buildScheduledMessagesListQuery(q) }),
    update: (id, body) => http.patch(`/v1/scheduled-messages/${seg(id)}`, buildScheduledMessagePatch(body)),
    cancel: (id) => http.post(`/v1/scheduled-messages/${seg(id)}/cancel`),
    // /v1 returns no read link (hosted does): the file is for a send.
    createUpload: async ({ content_type, size_bytes, filename }) => {
      const upload = await http.post("/v1/uploads", compact({ contentType: content_type, sizeBytes: size_bytes, filename }));
      if (!isRecord(upload)) return upload;
      return {
        file_id: upload.fileId,
        upload_url: upload.uploadUrl,
        method: upload.method,
        headers: upload.headers,
        upload_url_expires_at: upload.expiresAt,
        expires_at: upload.deleteAt,
        max_bytes: upload.maxBytes,
        content_type: upload.contentType,
      };
    },
  };
}

function utils(http: HttpTransport): BlueticksUtilsApi {
  return {
    validatePhone: (body) => http.post("/v1/utils/validate_phone", { phoneOrChatId: body.phone_or_chat_id }),
    linkPreview: (q) => http.get("/v1/utils/link_preview", q),
    currentDateTime: () => http.get("/v1/utils/current_date_time"),
  };
}

function webhooks(http: HttpTransport): BlueticksWebhooksApi {
  return {
    // #179: the signing secret is returned on create only.
    list: async (q) => omitSigningSecret(await http.get("/v1/webhooks", q)),
    get: async (id) => omitSigningSecret(await http.get(`/v1/webhooks/${seg(id)}`)),
    create: (body) => http.post("/v1/webhooks", body),
    update: async (id, body) => omitSigningSecret(await http.patch(`/v1/webhooks/${seg(id)}`, body)),
    delete: (id) => http.delete(`/v1/webhooks/${seg(id)}`),
    test: (id, event) => http.post(`/v1/webhooks/${seg(id)}/test`, compact({ event })),
  };
}

function boardNotFound(boardId: string): BlueticksApiError {
  return new BlueticksApiError({
    statusCode: 404,
    code: "not_found",
    message: `No board found for id ${boardId}`,
    requestId: null,
  });
}

/**
 * #1457: tasks on the user's own UI boards. Hosted scopes every call to UI
 * boards server-side (`boardScope: 'ui'`), which /v1 does not expose to a REST
 * caller. Here the list drops agent-managed boards, and each by-id call first
 * proves the board is a UI board: not agent-managed, and not an audience (an
 * audience is a board underneath and shares its id). Anything else is a 404,
 * as on hosted. Because the list is filtered client-side, `total` can count
 * hidden memory boards.
 */
function tasks(http: HttpTransport): BlueticksTasksApi {
  const isNotFound = (err: unknown): boolean => err instanceof BlueticksApiError && err.statusCode === 404;

  const requireUiBoard = async (boardId: string): Promise<unknown> => {
    const [board, audience] = await Promise.all([
      http.get(`/v1/boards/${seg(boardId)}`),
      http.get(`/v1/audiences/${seg(boardId)}`).then(
        () => true,
        (err: unknown) => {
          if (isNotFound(err)) return false;
          throw err;
        },
      ),
    ]);
    if (audience || !isRecord(board) || board.agent_managed !== false) throw boardNotFound(boardId);
    return board;
  };

  // Hosted opens a first board for an owner with none; /v1 can only create agent memory boards, so this says so.
  const onlyUiBoardId = async (): Promise<string> => {
    const ids: string[] = [];
    let skip = 0;
    for (;;) {
      const page = await http.get("/v1/boards", { limit: 100, skip });
      const data: unknown[] = isRecord(page) && Array.isArray(page.data) ? page.data : [];
      for (const b of data) if (isRecord(b) && b.agent_managed === false && typeof b.board_id === "string") ids.push(b.board_id);
      skip += data.length;
      if (ids.length > 1 || data.length === 0 || !isRecord(page) || typeof page.total !== "number" || skip >= page.total) break;
    }
    const [only, second] = ids;
    if (only !== undefined && second === undefined) return only;
    throw new BlueticksApiError({
      statusCode: 400,
      code: "bad_request",
      message: only === undefined
        ? "There is no task board yet: open one in the Blueticks web app, then retry."
        : "There are several boards: pass board_id (list_boards shows them).",
      requestId: null,
    });
  };

  return {
    listBoards: async ({ limit, offset }) => {
      const page = await http.get("/v1/boards", compact({ limit, skip: offset }));
      if (!isRecord(page) || !Array.isArray(page.data)) return page;
      return { ...page, data: page.data.filter((b) => isRecord(b) && b.agent_managed === false) };
    },
    getBoard: (boardId) => requireUiBoard(boardId),
    listTasks: async (boardId, { status, updated_since, limit, offset }) => {
      await requireUiBoard(boardId);
      return http.get(`/v1/boards/${seg(boardId)}/items`, compact({ status, updated_since, limit, skip: offset }));
    },
    createTask: async (boardId, body) => {
      if (boardId !== undefined) await requireUiBoard(boardId);
      const target = boardId ?? (await onlyUiBoardId());
      return http.post(`/v1/boards/${seg(target)}/items`, body);
    },
    updateTask: async (boardId, taskId, body) => {
      await requireUiBoard(boardId);
      return http.patch(`/v1/boards/${seg(boardId)}/items/${seg(taskId)}`, body);
    },
  };
}

export function createHttpSurface(http: HttpTransport): HttpSurface {
  return {
    audiences: audiences(http),
    campaigns: campaigns(http),
    chats: chats(http),
    contacts: contacts(http),
    engines: engines(http),
    groups: groups(http),
    messages: messages(http),
    utils: utils(http),
    webhooks: webhooks(http),
    tasks: tasks(http),
  };
}
