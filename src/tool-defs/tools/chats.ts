import { z } from "zod";
import { UPLOAD_FILE_ID_PATTERN } from "../vendor/upload-file-id";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { compact } from "../surface-mapping";
import { toolErrorResult, type ToolResult } from "../errors";
import { MESSAGE_TYPE_VALUES } from "../message-types";
import { withLocalTimes } from "./utils";
import { normalizeSearchText } from "../vendor/search-match";
import {
  INBOX_MAX_DAYS, INBOX_MAX_LIMIT, inboxCandidates, inboxChatsToRead, inboxWindow, readOfMessages, selectInbox,
  type InboxChat, type InboxChatRead, type InboxLabelInfo, type InboxResult,
} from "./chats-inbox";

const ChatId = z.string().min(3);

export const CHATS_LIMIT_MAX = 200;
const PAGE_HINT_SKIP = 'Only the first page was returned. For more, pass skip=<skip+limit> (limit<=200) and repeat until skip+limit >= total.';
const PAGE_HINT_MESSAGES =
  'Only the newest 200 messages were returned. list_messages has no skip arg: page with cursor="<skip+limit>" (a number as a string, e.g. "200") and repeat until skip+limit >= total or hasMore is false. To bound by date use since/until.';

const limitArg = (howToPage: string) =>
  z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(`Page size, max ${CHATS_LIMIT_MAX}. A larger value is clamped to ${CHATS_LIMIT_MAX} and the result carries limitClamped {requested, applied, max, howToPage}. ${howToPage}`);

const DATETIME_FORMAT_HINT =
  'must be ISO 8601 with a UTC offset, e.g. "2026-12-17T00:00:00+02:00" or "2026-12-17T00:00:00Z" ' +
  '(a date alone or a time without an offset is refused). utils.current_date_time gives the user\'s offset and local day bounds.';
const isoInstant = (field: "since" | "until") =>
  z.string().datetime({ offset: true, message: `${field} ${DATETIME_FORMAT_HINT}` });

const ChatKindEnum = z.enum(["contact", "group", "newsletter"]);

const numberTargetShape = {
  number: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe("Read one of this account's WhatsApp numbers, by its numberId or E.164 phone. 404 NUMBER_NOT_FOUND if it is not this account's; 409 NUMBER_OFFLINE if it has no engine online."),
  fanout_limit: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("With no number target, read at most this many of the account's numbers (default 5). Numbers over the cap are listed in skippedNumbers."),
};

const numberOnlyShape = { number: numberTargetShape.number };

const ListArgs = z
  .object({
    ...numberTargetShape,
    limit: limitArg(PAGE_HINT_SKIP),
    skip: z.number().int().min(0).optional(),
    kinds: z.array(ChatKindEnum).min(1).optional(),
    include_last_message: z.boolean().optional(),
    since: isoInstant("since")
      .optional()
      .describe(
        "Start of a date range, ISO 8601 with a UTC offset (e.g. 2026-12-17T00:00:00+02:00). " +
          "list: keep chats whose last message is at/after it. list_messages / search: keep messages at/after it.",
      ),
    until: isoInstant("until")
      .optional()
      .describe(
        "End of a date range, ISO 8601 with a UTC offset. list_messages / search: keep messages at/before it. " +
          "list: does not narrow the chat list (it keeps every chat active since `since`, untilApplied:false); " +
          "to bound the messages, call list_messages with since+until on those chats (chat_ids[] for several).",
      ),
    include_archive: z.boolean().optional(),
    unread_only: z.boolean().optional(),
  })
  .strict();

const engineTargetShape = {
  engine: z
    .enum(["gateway", "regular"])
    .optional()
    .describe(
      'Force this read to a specific engine TYPE: "gateway" (server-side pod, e.g. Baileys) or "regular" (browser extension). Overrides the default dual-engine read preference — needed to reach a pod when a browser extension is also connected. 409 ENGINE_NOT_ONLINE if none of that type is online.',
    ),
  engine_id: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Exact engine clientId to target (from engine status `id`); wins over `engine`."),
};

const sendSenderShape = {
  ...engineTargetShape,
  from: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'WhatsApp number to send from: its E.164 phone (e.g. "+15550001234"), not a numberId (use `engine_id` to pick by id). Must be a connected number: a match is honoured, a mismatch is rejected (SENDER_MISMATCH, naming the valid number) and nothing is sent. Omit for the default connection (send_button_reply: the number that holds the menu).',
    ),
};

const GetLatestArgs = z
  .object({
    numberOfChats: z.number().int().min(1).max(200).optional(),
    numberOfMessages: z.number().int().min(0).max(100).optional(),
    ...engineTargetShape,
    ...numberTargetShape,
  })
  .strict();

const SearchArgs = z
  .object({
    query: z.string().min(1),
    limit: limitArg(PAGE_HINT_SKIP),
    skip: z.number().int().min(0).optional(),
    include_archive: z.boolean().optional(),
    ...engineTargetShape,
    ...numberTargetShape,
  })
  .strict();

const GetArgs = z.object({ chat_id: ChatId, ...engineTargetShape, ...numberTargetShape }).strict();

const MessageTypeEnum = z.enum(MESSAGE_TYPE_VALUES);

const ListMessagesArgs = z
  .object({
    chat_id: ChatId.optional(),
    chat_ids: z.array(ChatId).min(1).max(25).optional(),
    deadline_ms: z.number().int().min(1000).max(600_000).optional(),
    limit: limitArg(PAGE_HINT_MESSAGES),
    cursor: z.string().optional().describe('Offset for the next page of a chat\'s messages: a number as a string, = previous skip+limit ("200" for the second page of 200). Non-numeric values are ignored (page 0).'),
    mode: z.enum(["latest", "history"]).optional(),
    query: z.string().min(1).max(200).optional(),
    query_any: z.array(z.string().min(1).max(200)).min(1).max(24).optional(),
    since: isoInstant("since").optional(),
    until: isoInstant("until").optional(),
    message_types: z.array(MessageTypeEnum).optional(),
    mime: z.string().min(1).max(255).optional(),
    filename_contains: z.string().min(1).max(255).optional(),
    has_media: z.boolean().optional(),
    sender: z.string().min(1).max(128).optional(),
    ...engineTargetShape,
    ...numberOnlyShape,
  })
  .strict();

const writeTargetShape = {
  ...engineTargetShape,
  number: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe("Act on one of this account's WhatsApp numbers, by its numberId or E.164 phone. 404 NUMBER_NOT_FOUND if it is not this account's; 409 NUMBER_OFFLINE if it has no engine online."),
};

const MarkReadArgs = z.object({ chat_id: ChatId, ...writeTargetShape }).strict();

const GetMediaArgs = z
  .object({
    chat_id: ChatId,
    key: z
      .string()
      .min(1)
      .describe(
        "The target message's waMessageKey._serialized (from a list_messages row), " +
          "e.g. 'false_12025550109@c.us_3EB0ABCDEF'. Not the bare id and not a chat_id.",
      ),
    transcribe: z
      .boolean()
      .optional()
      .describe(
        "For an audio/voice message: also return its transcript as `transcript`. Costs credits " +
          "(1 per started 2 minutes of audio; free if this message was already transcribed, silent, or failed). " +
          "Omit for the media alone.",
      ),
    inline: z
      .boolean()
      .optional()
      .describe(
        "Images only: true returns the bytes inline as data_base64; false returns only the signed url " +
          "(media_ref is returned either way). Default true, except for an agent (false; an agent's inline bytes stop at 64 KB).",
      ),
    ...engineTargetShape,
    ...numberOnlyShape,
  })
  .strict();

const ReactArgs = z
  .object({
    chat_id: ChatId,
    key: z
      .string()
      .min(1)
      .describe(
        "The target message's waMessageKey._serialized (from a list_messages row), " +
          "e.g. 'false_12025550109@c.us_3EB0ABCDEF'. Not the bare id and not a chat_id.",
      ),
    emoji: z
      .string()
      .max(32)
      .describe("The emoji to react with. Pass an empty string \"\" to CLEAR your existing reaction."),
    ...writeTargetShape,
  })
  .strict();

const GetPollResultsArgs = z
  .object({
    chat_id: ChatId.optional(),
    key: z
      .string()
      .min(1)
      .describe(
        "The poll message's waMessageKey._serialized (a poll_creation row from list_messages), " +
          "e.g. 'true_120363000000000001@g.us_3EB0ABCDEF_12025550169@c.us'.",
      ),
    ...writeTargetShape,
  })
  .strict();

const GetParticipantsArgs = z.object({ chat_id: ChatId, ...engineTargetShape, ...numberTargetShape }).strict();

export const RESOLVE_IDENTITY_MAX_IDS = 20;
const ResolveIdentityArgs = z
  .object({
    chat_id: ChatId,
    ids: z.array(z.string().min(3)).min(1).max(RESOLVE_IDENTITY_MAX_IDS)
      .describe("The JIDs to resolve, e.g. `12025550167@lid` from a message's `mentionedJids` or `author`."),
  })
  .strict();

const LoadMoreHistoryArgs = z
  .object({
    chat_id: ChatId,
    pages: z.number().int().min(1).max(10).optional(),
    until_date: z.union([z.string(), z.number()]).optional(),
    ...engineTargetShape,
    ...numberOnlyShape,
  })
  .strict();

const ArchiveArgs = z.object({ chat_id: ChatId, ...writeTargetShape }).strict();

const UnarchiveArgs = z.object({ chat_id: ChatId, ...writeTargetShape }).strict();

const SendMessageTextArgs = z
  .object({
    chat_id: ChatId,
    idempotency_key: z.string().trim().min(1).max(64).optional(),
    type: z.literal("text").optional(),
    text: z.string().min(1).max(4096),
    reply_to: z.string().min(1).max(256).optional(),
    mentions: z.array(z.string()).optional(),
    ...sendSenderShape,
  })
  .strict();

const SendMessageMediaArgs = z
  .object({
    chat_id: ChatId,
    idempotency_key: z.string().trim().min(1).max(64).optional(),
    type: z.literal("media").optional(),
    media: z
      .object({
        url: z.string().url().max(2048).optional(),
        data_base64: z.string().optional(),
        media_ref: z.string().min(1).max(600).optional(),
        file_id: z.string().regex(UPLOAD_FILE_ID_PATTERN).optional(),
        mime_type: z.string().min(1).max(255).optional(),
        kind: z
          .enum(["image", "video", "audio", "document", "sticker", "voice", "gif"])
          .optional(),
        caption: z.string().max(1024).optional(),
        filename: z.string().max(255).optional(),
      })
      .strict(),
    reply_to: z.string().min(1).max(256).optional(),
    mentions: z.array(z.string()).optional(),
    ...sendSenderShape,
  })
  .strict();

const SendMessagePollArgs = z
  .object({
    chat_id: ChatId,
    idempotency_key: z.string().trim().min(1).max(64).optional(),
    type: z.literal("poll").optional(),
    poll: z
      .object({
        question: z.string().min(1).max(255),
        options: z.array(z.string().min(1).max(100)).min(2).max(12),
        allow_multiple: z.boolean().optional(),
      })
      .strict(),
    ...sendSenderShape,
  })
  .strict();

const SendButtonReplyArgs = z
  .object({
    chat_id: ChatId,
    reply_to: z.string().min(1).max(256),
    button_id: z.string().min(1).max(256).optional(),
    row_id: z.string().min(1).max(256).optional(),
    ...sendSenderShape,
    number: numberTargetShape.number.describe("Same as `from`: the phone, not a numberId."),
  })
  .strict();

const InboxArgs = z
  .object({
    for: z.enum(["waiting", "today"]),
    days: z.number().int().min(1).max(INBOX_MAX_DAYS).optional(),
    today: z.boolean().optional(),
    include_groups: z.boolean().optional(),
    include_other: z.boolean().optional(),
    limit: z.number().int().min(1).max(INBOX_MAX_LIMIT).optional(),
    label: z.string().trim().min(1).max(100).optional(),
    ...engineTargetShape,
  })
  .strict();

const actions = {
  list: ListArgs,
  inbox: InboxArgs,
  get_latest: GetLatestArgs,
  search: SearchArgs,
  get: GetArgs,
  list_messages: ListMessagesArgs,
  mark_read: MarkReadArgs,
  react: ReactArgs,
  archive: ArchiveArgs,
  unarchive: UnarchiveArgs,
  get_media: GetMediaArgs,
  get_participants: GetParticipantsArgs,
  get_poll_results: GetPollResultsArgs,
  resolve_identity: ResolveIdentityArgs,
  load_more_history: LoadMoreHistoryArgs,
  send_message_text: SendMessageTextArgs,
  send_message_media: SendMessageMediaArgs,
  send_message_poll: SendMessagePollArgs,
  send_button_reply: SendButtonReplyArgs,
};

type ChatsInput =
  | ({ action: "list" } & z.infer<typeof ListArgs>)
  | ({ action: "inbox" } & z.infer<typeof InboxArgs>)
  | ({ action: "get_latest" } & z.infer<typeof GetLatestArgs>)
  | ({ action: "search" } & z.infer<typeof SearchArgs>)
  | ({ action: "get" } & z.infer<typeof GetArgs>)
  | ({ action: "list_messages" } & z.infer<typeof ListMessagesArgs>)
  | ({ action: "mark_read" } & z.infer<typeof MarkReadArgs>)
  | ({ action: "react" } & z.infer<typeof ReactArgs>)
  | ({ action: "archive" } & z.infer<typeof ArchiveArgs>)
  | ({ action: "unarchive" } & z.infer<typeof UnarchiveArgs>)
  | ({ action: "get_media" } & z.infer<typeof GetMediaArgs>)
  | ({ action: "get_participants" } & z.infer<typeof GetParticipantsArgs>)
  | ({ action: "get_poll_results" } & z.infer<typeof GetPollResultsArgs>)
  | ({ action: "resolve_identity" } & z.infer<typeof ResolveIdentityArgs>)
  | ({ action: "load_more_history" } & z.infer<typeof LoadMoreHistoryArgs>)
  | ({ action: "send_message_text" } & z.infer<typeof SendMessageTextArgs>)
  | ({ action: "send_message_media" } & z.infer<typeof SendMessageMediaArgs>)
  | ({ action: "send_message_poll" } & z.infer<typeof SendMessagePollArgs>)
  | ({ action: "send_button_reply" } & z.infer<typeof SendButtonReplyArgs>);

export function writeTarget(a: { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string }): [] | [{ engine?: 'gateway' | 'regular'; engine_id?: string; number?: string }] {
  const t = compact({ engine: a.engine, engine_id: a.engine_id, number: a.number });
  return Object.keys(t).length === 0 ? [] : [t];
}

function sameNumberSelector(a: string, b: string): boolean {
  const digits = (v: string): string => v.replace(/\D/g, "");
  return a.trim() === b.trim() || (/^\+?[\d\s-]+$/.test(a) && /^\+?[\d\s-]+$/.test(b) && digits(a) === digits(b));
}

function conflictingNumbers(): ToolResult {
  return toolErrorResult({
    statusCode: 400,
    code: "CONFLICTING_TARGET",
    message: "`from` and `number` name different numbers. On this action they mean the same thing: pass one.",
  });
}

export function foldFromIntoNumber(input: { from?: string; number?: string }): ToolResult | undefined {
  const { from } = input;
  if (from === undefined) return undefined;
  if (input.number !== undefined && !sameNumberSelector(input.number, from)) {
    return conflictingNumbers();
  }
  input.number = input.number ?? from;
  delete input.from;
  return undefined;
}

function foldNumberIntoFrom(input: { from?: string; number?: string }): ToolResult | undefined {
  const { number } = input;
  if (number === undefined) return undefined;
  if (input.from !== undefined && !sameNumberSelector(number, input.from)) return conflictingNumbers();
  input.from = input.from ?? number;
  delete input.number;
  return undefined;
}

interface LimitClamped { requested: number; applied: number; max: number; howToPage: string }

export function sanitizeChatId(id: string): string {
  let out = id.trim();
  while (
    out.length >= 2 &&
    ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith("'") && out.endsWith("'")))
  ) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

function sanitizeChatIdFields(input: { action: string; chat_id?: unknown; chat_ids?: unknown }): void {
  if (typeof input.chat_id === "string") input.chat_id = sanitizeChatId(input.chat_id);
  if (Array.isArray(input.chat_ids)) {
    input.chat_ids = input.chat_ids.map((v) => (typeof v === "string" ? sanitizeChatId(v) : v));
  }
}

export const LIST_UNTIL_NOTE =
  "`until` does not narrow chats.list: a chat whose LAST message is after `until` may still hold messages inside " +
  "your window, so every chat active since `since` is listed (some may only be active after `until`). For the " +
  "messages inside the window, call list_messages with since+until on these chats (chat_ids[] reads several in one call).";

async function chatTitle(
  client: Pick<BlueticksSurface, "chats">,
  chatId: string,
  opts: { engine?: "gateway" | "regular"; engine_id?: string },
): Promise<string | null> {
  try {
    const chat: unknown = await client.chats.get(chatId, opts);
    const name: unknown = chat !== null && typeof chat === "object" ? Reflect.get(chat, "name") : undefined;
    return typeof name === "string" && name.trim() !== "" ? name : null;
  } catch {
    return null;
  }
}

function withChatTitle(page: unknown, chatId: string, name: string | null): unknown {
  return page !== null && typeof page === "object" && !Array.isArray(page) ? { ...page, chat: { chatId, name } } : page;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isInboxChat = (v: unknown): v is InboxChat => isRecord(v) && typeof v.chatId === "string";

export async function readInbox(
  client: Pick<BlueticksSurface, "chats" | "inboxExclude">,
  input: z.infer<typeof InboxArgs>,
  tz: string,
  now: Date = new Date(),
  readDeadlineMs: number = INBOX_READ_DEADLINE_MS,
): Promise<InboxResult> {
  const window = inboxWindow(input.for, now, tz, input.days, input.today === true);
  const target = compact({ engine: input.engine, engine_id: input.engine_id });
  const selectOpts = { mode: input.for, window, tz, now, includeGroups: input.include_groups, includeOther: input.include_other, limit: input.limit };
  const labels = input.label ? await inboxLabelIds(client, input.label, target) : undefined;
  if (labels && labels.ids.size === 0) return { ...selectInbox([], new Map(), selectOpts), label: labels.info };
  const since = window.since.toISOString();
  const chats: InboxChat[] = [];
  let scanTruncated = false;
  let pageTruncated = false;
  for (let pageNo = 0; pageNo < INBOX_MAX_LIST_PAGES; pageNo++) {
    const skip = pageNo * CHATS_LIMIT_MAX;
    const listed: unknown = await client.chats.list({ kinds: input.include_groups ? ["contact", "group"] : ["contact"], include_last_message: true, since, limit: CHATS_LIMIT_MAX, ...(skip > 0 ? { skip } : {}), ...target });
    const page = isRecord(listed) ? listed : {};
    const data = Array.isArray(page.data) ? page.data : [];
    chats.push(...data.filter(isInboxChat));
    if (isRecord(page.scan) && page.scan.truncated === true) scanTruncated = true;
    pageTruncated = typeof page.total === "number" && page.total > skip + data.length;
    if (!pageTruncated || data.length < CHATS_LIMIT_MAX) break;
  }
  let candidates = inboxCandidates(chats, { window, includeGroups: input.include_groups, exclude: client.inboxExclude });
  if (labels) {
    const kept = await inboxChatsWithLabel(client, candidates, input.for, labels.ids, target, readDeadlineMs);
    candidates = kept.candidates;
    labels.info.checked = kept.checked;
    if (kept.unchecked > 0) labels.info.unchecked = kept.unchecked;
  }
  const reads = new Map<string, InboxChatRead>();
  const toRead = inboxChatsToRead(candidates, input.for);
  await withDeadline(
    toRead.map(async (chatId) => {
      try {
        const res: unknown = await client.chats.listMessages(chatId, { limit: 10, ...target });
        return () => {
          if (isRecord(res) && Array.isArray(res.data)) reads.set(chatId, readOfMessages(res.data));
        };
      } catch {
        return undefined;
      }
    }),
    readDeadlineMs,
  );
  const result = selectInbox(candidates, reads, { ...selectOpts, scanTruncated: scanTruncated || pageTruncated });
  const unopened = toRead.filter((id) => !reads.has(id)).length;
  return {
    ...result,
    ...(pageTruncated ? { page_truncated: true } : {}),
    ...(unopened > 0 ? { unopened } : {}),
    ...(labels ? { label: labels.info } : {}),
  };
}

export const INBOX_MAX_LIST_PAGES = 5;
const INBOX_LABEL_CONCURRENCY = 8;

async function withDeadline(reads: Array<Promise<(() => void) | undefined>>, deadlineMs: number): Promise<void> {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, deadlineMs);
  });
  const all = Promise.all(reads.map((r) => r.then((apply) => {
    if (!done) apply?.();
  })));
  await Promise.race([all, deadline]);
  done = true;
  if (timer) clearTimeout(timer);
}

const labelRows = (res: unknown): Array<{ id: string; name: string }> => {
  const rows = Array.isArray(res) ? res : isRecord(res) && Array.isArray(res.data) ? res.data : isRecord(res) && Array.isArray(res.labels) ? res.labels : [];
  return rows.flatMap((r: unknown) => {
    if (!isRecord(r)) return [];
    const id = typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : typeof r.labelId === "string" ? r.labelId : null;
    return id ? [{ id, name: typeof r.name === "string" ? r.name : "" }] : [];
  });
};

async function inboxLabelIds(
  client: Pick<BlueticksSurface, "chats">,
  asked: string,
  target: Record<string, unknown>,
): Promise<{ ids: Set<string>; info: InboxLabelInfo }> {
  const unsupported = { ids: new Set<string>(), info: { asked, matched: [], applied: false, reason: "unsupported" as const } };
  if (!client.chats.listWaLabels || !client.chats.getChatWaLabels) return unsupported;
  let all: Array<{ id: string; name: string }>;
  try {
    all = labelRows(await client.chats.listWaLabels(target));
  } catch {
    return unsupported;
  }
  if (all.length === 0) return { ids: new Set(), info: { asked, matched: [], applied: false, reason: "no_labels" } };
  const q = normalizeSearchText(asked);
  const exact = all.filter((l) => normalizeSearchText(l.name) === q);
  const hits = exact.length ? exact : all.filter((l) => q !== "" && normalizeSearchText(l.name).includes(q));
  if (hits.length === 0) return { ids: new Set(), info: { asked, matched: [], applied: false, reason: "not_found", available: all.map((l) => l.name).filter(Boolean) } };
  return { ids: new Set(hits.map((l) => l.id)), info: { asked, matched: hits.map((l) => l.name), applied: true } };
}

async function inboxChatsWithLabel(
  client: Pick<BlueticksSurface, "chats">,
  candidates: InboxChat[],
  mode: "waiting" | "today",
  labelIds: ReadonlySet<string>,
  target: Record<string, unknown>,
  deadlineMs: number,
): Promise<{ candidates: InboxChat[]; checked: number; unchecked: number }> {
  const getLabels = client.chats.getChatWaLabels;
  if (!getLabels) return { candidates, checked: 0, unchecked: 0 };
  const relevant = mode === "today" ? candidates : candidates.filter((c) => c.lastMessageFromMe !== true || (c.unreadCount ?? 0) > 0 || c.markedUnread === true);
  const labelled = new Set<string>();
  const read = new Set<string>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < relevant.length) {
      const chat = relevant[next++];
      if (chat === undefined) break;
      try {
        const res = await getLabels(chat.chatId, target);
        if (Date.now() > stopAt) return;
        read.add(chat.chatId);
        if (labelRows(res).some((l) => labelIds.has(l.id))) labelled.add(chat.chatId);
      } catch {
      }
    }
  };
  const stopAt = Date.now() + deadlineMs;
  await withDeadline(Array.from({ length: Math.min(INBOX_LABEL_CONCURRENCY, relevant.length) }, () => worker().then(() => undefined)), deadlineMs);
  const unread = relevant.length - read.size;
  next = relevant.length;
  return { candidates: relevant.filter((c) => labelled.has(c.chatId)), checked: read.size, unchecked: unread };
}

export async function searchChats(
  client: Pick<BlueticksSurface, "chats"> & Partial<Pick<BlueticksSurface, "contacts" | "whatsAppLinkedAt">>,
  params: NonNullable<Parameters<BlueticksSurface["chats"]["list"]>[0]>,
): Promise<unknown> {
  const first: unknown = await client.chats.list(params);
  const empty = isRecord(first) && Array.isArray(first.data) && first.data.length === 0;
  const firstPage = params.skip === undefined || params.skip === 0;
  if (!empty || params.include_archive !== undefined || !firstPage || typeof params.query !== "string") return first;
  const again: unknown = await client.chats.list({ ...params, include_archive: true });
  const withArchive = isRecord(again) ? { ...again, archived_included: true } : again;
  const stillEmpty = isRecord(again) && Array.isArray(again.data) && again.data.length === 0;
  if (!stillEmpty) return withArchive;
  const withContacts = await withSavedContacts(client, params, withArchive);
  return isRecord(withContacts) && withContacts.saved_contacts ? withContacts : withChannels(client, params, withContacts);
}

export function looseName(text: string | null | undefined): string {
  return (text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}

const looseWords = (text: string): string[] => text.split(/\s+/u).map(looseName).filter((w) => w.length >= 2);

export function looselyNames(name: string | null | undefined, query: string): boolean {
  const n = looseName(name);
  const q = looseName(query);
  if (!n || q.length < 3) return false;
  if (n.includes(q)) return true;
  const words = looseWords(query);
  return words.length > 1 && words.every((w) => n.includes(w));
}

export const RECENTLY_LINKED_MS = 10 * 60 * 1000;

const CHANNEL_NAMES_MAX = 30;

const CHANNELS_PAGE = CHATS_LIMIT_MAX;

async function withChannels(
  client: Pick<BlueticksSurface, "chats"> & Partial<Pick<BlueticksSurface, "whatsAppLinkedAt">>,
  params: NonNullable<Parameters<BlueticksSurface["chats"]["list"]>[0]>,
  result: unknown,
): Promise<unknown> {
  if (typeof params.query !== "string" || !isRecord(result)) return result;
  const query = params.query;
  const [listed, linkedAt] = await Promise.all([
    client.chats
      .list(compact({ kinds: ["newsletter" as const], include_archive: true, limit: CHANNELS_PAGE, engine: params.engine, engine_id: params.engine_id, number: (params as { number?: string }).number }))
      .catch(() => null),
    client.whatsAppLinkedAt && !params.engine && !params.engine_id && !(params as { number?: string }).number ? client.whatsAppLinkedAt().catch(() => null) : Promise.resolve(null),
  ]);
  const minutesAgo = linkedAt ? Math.max(0, Math.floor((Date.now() - linkedAt.getTime()) / 60_000)) : null;
  const recentlyLinked = linkedAt !== null && Date.now() - linkedAt.getTime() < RECENTLY_LINKED_MS;
  const loading = recentlyLinked
    ? {
        still_loading: true,
        still_loading_note:
          `The owner's WhatsApp was linked ${minutesAgo} minute(s) ago: its chats, contacts and channels may still be loading. ` +
          "Tell the owner it may still be loading and to try again in a minute; never say the chat or channel does not exist.",
      }
    : {};
  if (!isRecord(listed) || !Array.isArray(listed.data)) return { ...result, ...loading };
  const channels = listed.data.filter((row): row is Record<string, unknown> => isRecord(row));
  const hits = channels.filter((row) => looselyNames(typeof row.name === "string" ? row.name : null, query));
  if (hits.length > 0) {
    return {
      ...result,
      channels: hits,
      channels_note:
        "No chat matches that exact spelling, but these WhatsApp Channels match it (accents, case, emoji and spacing aside). " +
        "Each chatId ending in @newsletter is a channel: to post in it, draft the message to that chatId like any chat " +
        "(the owner approves it as usual). Only a channel the owner owns or administers takes a post; if several match, ask which one.",
    };
  }
  if (channels.length === 0) {
    return { ...result, channels_checked: 0, ...loading };
  }
  return {
    ...result,
    channels_checked: channels.length,
    channel_names: channels.map((row) => row.name).filter((n): n is string => typeof n === "string" && n.length > 0).slice(0, CHANNEL_NAMES_MAX),
    channels_note:
      `None of the ${channels.length} WhatsApp Channel(s) on this WhatsApp matches that name. Say so plainly, and if the owner ` +
      "meant one of channel_names, ask which; it may be on another WhatsApp number of theirs.",
    ...loading,
  };
}

async function withSavedContacts(
  client: Partial<Pick<BlueticksSurface, "contacts">>,
  params: NonNullable<Parameters<BlueticksSurface["chats"]["list"]>[0]>,
  result: unknown,
): Promise<unknown> {
  if (!client.contacts?.list || typeof params.query !== "string" || !isRecord(result)) return result;
  const found: unknown = await client.contacts
    .list(compact({ query: params.query, limit: params.limit, engine: params.engine, engine_id: params.engine_id, number: (params as { number?: string }).number }))
    .catch(() => null);
  const rows = isRecord(found) && Array.isArray(found.data) ? found.data : [];
  if (rows.length === 0) return result;
  return {
    ...result,
    saved_contacts: rows,
    saved_contacts_note:
      "No chat matches, but these people saved in the owner's WhatsApp contacts do (no conversation with them yet). " +
      "They exist: offer them by name, and use their chatId to draft a message to them or add them to a group.",
  };
}

export const INBOX_READ_DEADLINE_MS = 8_000;

export const UNREAD_SCAN_PAGE = CHATS_LIMIT_MAX;
export const UNREAD_SCAN_MAX = 3000;
const UNREAD_SCAN_PARALLEL = 4;

const unreadOf = (row: unknown): number =>
  isRecord(row) && typeof row.unreadCount === "number" && row.unreadCount > 0 ? row.unreadCount : 0;

export async function listUnreadChats(
  client: Pick<BlueticksSurface, "chats">,
  query: Record<string, unknown> & { skip?: number; limit?: number },
): Promise<Record<string, unknown>> {
  const { skip = 0, limit = 50, ...rest } = query;
  const pageAt = async (offset: number): Promise<{ rows: unknown[]; total?: number; truncated: boolean }> => {
    const res: unknown = await client.chats.list(compact({ ...rest, skip: offset, limit: UNREAD_SCAN_PAGE }));
    const page = isRecord(res) ? res : {};
    return {
      rows: Array.isArray(page.data) ? page.data : [],
      total: typeof page.total === "number" ? page.total : undefined,
      truncated: isRecord(page.scan) && page.scan.truncated === true,
    };
  };
  const first = await pageAt(0);
  const pages = [first];
  const listTotal = first.total ?? first.rows.length;
  const end = Math.min(listTotal, UNREAD_SCAN_MAX);
  const offsets: number[] = [];
  if (first.rows.length > 0) for (let o = UNREAD_SCAN_PAGE; o < end; o += UNREAD_SCAN_PAGE) offsets.push(o);
  for (let i = 0; i < offsets.length; i += UNREAD_SCAN_PARALLEL) {
    pages.push(...(await Promise.all(offsets.slice(i, i + UNREAD_SCAN_PARALLEL).map(pageAt))));
  }
  const matched = pages.flatMap((p) => p.rows).filter((r) => unreadOf(r) > 0 || (isRecord(r) && r.markedUnread === true));
  return {
    unreadApplied: true,
    total: matched.length,
    unread_messages: matched.reduce((n: number, r) => n + unreadOf(r), 0),
    skip,
    limit,
    data: matched.slice(skip, skip + limit),
    scan: {
      scanned: pages.reduce((n, p) => n + p.rows.length, 0),
      listTotal,
      truncated: listTotal > UNREAD_SCAN_MAX || pages.some((p) => p.truncated),
    },
  };
}

const REQUIRED_ARG_CHECKED_ACTIONS = [
  "get", "get_media", "get_participants", "get_poll_results", "mark_read", "react",
  "archive", "unarchive", "resolve_identity", "load_more_history",
] as const;
type RequiredArgCheckedAction = (typeof REQUIRED_ARG_CHECKED_ACTIONS)[number];

function requiredFieldsOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>): readonly string[] {
  const shape: z.ZodRawShape = schema.shape;
  return Object.entries(shape)
    .filter(([, field]) => !field.isOptional())
    .map(([name]) => name);
}

const REQUIRED_ARGS: Record<RequiredArgCheckedAction, readonly string[]> = {
  get: requiredFieldsOf(actions.get),
  get_media: requiredFieldsOf(actions.get_media),
  get_participants: requiredFieldsOf(actions.get_participants),
  get_poll_results: requiredFieldsOf(actions.get_poll_results),
  mark_read: requiredFieldsOf(actions.mark_read),
  react: requiredFieldsOf(actions.react),
  archive: requiredFieldsOf(actions.archive),
  unarchive: requiredFieldsOf(actions.unarchive),
  resolve_identity: requiredFieldsOf(actions.resolve_identity),
  load_more_history: requiredFieldsOf(actions.load_more_history),
};

function isRequiredArgCheckedAction(action: string): action is RequiredArgCheckedAction {
  return REQUIRED_ARG_CHECKED_ACTIONS.some((a) => a === action);
}

function missingRequiredArgs(input: { action: string } & Record<string, unknown>): string[] {
  if (!isRequiredArgCheckedAction(input.action)) return [];
  return REQUIRED_ARGS[input.action].filter((name) => {
    const v = input[name];
    return v === undefined || v === null || (typeof v === "string" && v.trim() === "" && /(^|_)(id|ids|key)$/.test(name));
  });
}

function missingArgsResult(action: string, missing: string[]): ToolResult {
  const message = `chats.${action} needs ${missing.join(" and ")}. Provide ${missing.length > 1 ? "them" : "it"} and call again.`;
  return toolErrorResult({
    statusCode: 400,
    code: "bad_request",
    message,
    details: missing.map((path) => ({ path, code: "required", message: `${path} is required for chats.${action}` })),
  });
}

const chatsTool = {
  name: "chats" as const,
  description: [
    "Read or send WhatsApp messages inside chats on the connected engine.",
    "Available actions:",
    "  - list: list chats, newest message first. OFFSET pagination: the result",
    "      echoes {skip, limit, total}. To get the next page pass skip=<skip+limit>;",
    "      stop once skip+limit >= total. (There is no cursor — use the integer skip.)",
    "      Triage params (avoid scanning junk / find who's waiting):",
    "        kinds              — keep only these kinds, e.g. [\"contact\"] for DMs",
    "                             (skips groups/newsletters). Omit for all.",
    "        include_last_message — attach lastMessageText + lastMessageFromMe per",
    "                             row. lastMessageFromMe=false with unreadCount>0",
    "                             ≈ a chat waiting for YOUR reply — no per-chat",
    "                             messages call needed to triage.",
    "        since (ISO 8601)   — keep only chats active at/after that instant",
    "                             (\"chats with activity this week\"). Newest first;",
    "                             skip/limit page over the filtered list (skip+limit",
    "                             is safe), `total` is the match count among the chats",
    "                             scanned; the result carries sinceApplied:true and",
    "                             scan:{scanned,engineTotal,truncated} (truncated:true =",
    "                             3000-row cap / time budget hit before `since`, so",
    "                             older matches may exist and total is a lower bound). `until` does NOT narrow the",
    "                             list (it would drop chats active after the window that",
    "                             still hold in-window messages): it is accepted, the result",
    "                             says untilApplied:false, and you bound the window per chat",
    "                             via list_messages since+until.",
    "        include_archive    — archived chats are EXCLUDED by default; pass true",
    "                             to include them.",
    "        unread_only        — keep only chats with unread messages. Reads every page",
    "                             for you: total = how many chats have unread messages,",
    "                             unread_messages = how many unread messages they hold",
    "                             (scan.truncated:true = lower bound). Answer a \"how many",
    "                             unread\" question from these numbers; never count rows.",
    "      Each row carries: unreadCount, markedUnread, pinned, archived,",
    "      lastMessageAt, chatType (+ lastMessageText/lastMessageFromMe when",
    "      include_last_message is set).",
    "  - inbox: who is waiting for the account owner, or who wrote to them today, decided for you from one read.",
    "      {for: \"waiting\"} = 1:1 chats active in the last `days` (default 7) that wait for the owner: the last message",
    "      is the other side's, or the chat has unread messages; a closing word (thanks, yes, ok, a sticker) and archived",
    "      or muted chats are left out. Over `limit` (default 20) the rank decides who is kept (saved contacts with a",
    "      question or unread messages, then other saved contacts, then unsaved numbers); rows are newest first. Broadcast / marketing chats are",
    "      only counted, in `other` (include_other lists them last, reason \"broadcast\"), and so is a chat a system",
    "      writes in (its newest messages are all inbound login / code / report / test notices), a system's notice (a",
    "      support desk closing a conversation, a code, a delivery update) and an ad or offer (a promotion with a sum,",
    "      a percentage or a link), even from a saved contact. today: true = only chats active since today began",
    "      (asked about today); window.days is then null and window.today_only true.",
    "      {for: \"today\"} = 1:1 chats whose other side wrote since the owner's local midnight (before 05:00 also the day",
    "      that just ended: window.yesterday is then set). include_groups adds groups. Returns {for, timezone, now_local,",
    "      window: {since_local, days, today_only, today, yesterday}, total, listed, more, other, scanned, scan_truncated, unverified,",
    "      rows: [{chat_id, name, kind, at, date, time, weekday, last_from: them|owner|unknown, unread, preview, media,",
    "      waiting_for_owner, wrote_today, saved, reason: question|unread|media|last_inbound|broadcast}]}; total = listed + more;",
    "      media = what a message with no text is (voice_note, photo, video, file, sticker…; null for text), and its",
    "      preview then says it in words (\"voice note\"): tell the owner in their language (\"הודעה קולית\"). A voice note",
    "      from a person is that person writing to the owner, like a text.",
    "      at/date/time/weekday are already on the owner's clock. Every row answers the question: list them all, in the",
    "      order given. Prefer this over list + list_messages for these two questions.",
    "      label: \"<name>\" = only chats carrying that WhatsApp Business label (\"customers under my label X waiting\"): use",
    "      it instead of searching messages. label.applied false = nothing was filtered: reason not_found (label.available",
    "      lists the account's labels: ask which one), no_labels, or unsupported; never answer \"nobody\" then.",
    "      label.unchecked = chats whose labels could not be read in time (left out: say the list may be incomplete).",
    "      Up to 1,000 chats of the window are looked at; page_truncated / scan_truncated = older chats were not, so",
    "      say the list may be incomplete and offer fewer days.",
    "  - get_latest: fastest way to get an overview — the most-recent non-archived",
    "      chats (pinned first), EACH already carrying its latest messages",
    "      (newest-first), in ONE call. Params: numberOfChats (default 50),",
    "      numberOfMessages per chat (default 20). Prefer this over list +",
    "      per-chat list_messages when you want a broad recent snapshot.",
    "  - search: list chats matching a name/keyword query. Same offset pagination",
    "      (skip/limit/total) as `list`.",
    "      Archived chats are excluded by default — pass include_archive=true",
    "      to find an archived chat (e.g. to get its chat_id before unarchive).",
    "  - get: retrieve a single chat by chat_id (e.g. 12025550109@c.us)",
    "  - list_messages: list messages inside a chat (chat_id), across MULTIPLE",
    "      chats in one call (chat_ids[] — up to 25, PREFER this when inspecting",
    "      several chats: the backend loops them with traffic-aware pacing and",
    "      returns {chats:[{chatId, messages, coverage, autoLoadedPages, total}]}",
    "      in one round-trip; per-chat limit defaults to 20), or across all chats",
    "      via GET /v1/messages when no chat is scoped.",
    "      Each message may carry `reactions: [{emoji, senderId?, fromMe?, timestamp?}]`",
    "      (live emoji reactions; omitted when none or when the engine doesn't",
    "      supply them — currently Chrome engine only, Baileys pending).",
    "      Batch honesty rules: `deadline_ms` (default 120000) bounds the batch",
    "      wall-time — entries {skipped:true, reason:\"deadline\"} were NOT read;",
    "      say so, never count them as covered. The batch also caps total",
    "      auto-loaded history pages — once spent, remaining cold chats return",
    "      sinceReached:false with no paging (honest cold, not \"no messages\").",
    "      Supports content search and media/document filters in ONE call:",
    "        query        — single substring term.",
    "        query_any    — keyword-set OR: matches body/caption/filename if ANY",
    "                       term hits (e.g. [\"ftp\",\"host\",\"password\"]). One pass,",
    "                       not N separate searches.",
    "        message_types— restrict to kinds, e.g. [\"document\"] for PDFs.",
    "                       [\"call_log\"] = only calls: each carries call",
    "                       {direction, media, outcome, durationSec?, isGroup}.",
    "                       [\"vcard\",\"multi_vcard\"] = contact cards: each carries",
    "                       contacts [{name, phones[], waId?}].",
    "                       [\"location\"] = location pins: each carries location",
    "                       {latitude, longitude, name?, address?, url?, isLive}.",
    "        mime         — MIME prefix, e.g. \"application/pdf\" or \"image/\".",
    "        filename_contains, has_media, sender — narrow document/media hunts.",
    "      Result carries a `coverage` envelope: {messagesScanned, truncated,",
    "      indexOnly, oldestScannedIso}. Read it before concluding \"not found\":",
    "        - truncated:true  = the scan hit its cap; older matches may exist —",
    "          page further / narrow the range before denying.",
    "        - indexOnly:true  = only WA's search index was consulted (cold chats,",
    "          captions and filenames were NOT scanned) — inconclusive.",
    "        - []+neither flag = an honest \"scanned N messages, none matched\".",
    "        - total:0 with coverage.notLoaded / canLoadFromPhone:true = the chat's",
    "          history was never pulled onto this number, NOT an empty chat: call",
    "          load_more_history for it before saying there are no messages. (An",
    "          unfiltered read of such a chat already tries one page itself.)",
    "      READ-THROUGH on `since`: when you pass `since` and the chat's local",
    "      store hasn't loaded back that far, the backend auto-pages older history",
    "      (WA-paced, bounded) BEFORE returning, so an empty page is a real",
    "      \"nothing since then\" — not a cold store. The result reports",
    "      `autoLoadedPages` and `coverage.oldestLoadedIso`; if the bound is hit",
    "      before reaching `since`, coverage's oldest date stays newer than",
    "      `since` (older messages may still exist — say so, don't deny).",
    "      `partial:true` (with `partialEngines`) = one engine behind this chat could not",
    "      answer, so the page may be missing messages or chats from it — say so, never",
    "      present the page as complete.",
    "  - mark_read: mark all messages in a chat as read",
    "  - react: react to one message with an emoji. Body: {chat_id, key, emoji} where",
    "      `key` is the message's waMessageKey._serialized (from list_messages). One",
    "      reaction per message — a new emoji replaces the old; pass emoji \"\" (empty",
    "      string) to CLEAR your reaction.",
    "  - archive: archive a chat (hide it from the main chat list)",
    "  - unarchive: unarchive a chat (restore it to the main chat list)",
    "  - get_media: download media for one message. Images ≤ 5 MiB are",
    "      returned inline as `data_base64` (RAW base64 — no data: prefix;",
    "      combine it with `mimetype`). Larger images and all non-image media",
    "      (video/audio/documents) return a short-lived signed `url` only — GET",
    "      that url to fetch the bytes. Also returns mimetype/filename +",
    "      original_quality flag (false when WA returned a preview rather than",
    "      the original; currently only happens for own-sent newsletter media).",
    "      Body: {chat_id, key} where `key` is the message's",
    "      waMessageKey._serialized (from a list_messages row) — NOT the bare",
    "      message id and NOT a chat_id.",
    "      Audio/voice messages: pass transcribe:true to also get `transcript`",
    "      {status ok|silence|unavailable, text, language, durationMs, cached,",
    "      creditsCharged, creditsRemaining}. Costs 1 credit per started 2 minutes",
    "      of audio, charged once per message (free on a repeat, on silence, or on",
    "      an error). status unavailable carries a `reason` (e.g. disabled,",
    "      insufficient_credits); the media itself is still returned.",
    "      inline:false skips the inline data_base64 (url only). Every result has",
    "      a `media_ref`: to send that file again, pass send_message_media",
    "      media: {media_ref} (no bytes are needed). To re-send or forward a file, pass",
    "      inline:false and use its media_ref with send_message_media. An agent gets url-only by default;",
    "      in its reply it puts media: [{path: \"<media_ref>\", caption?}].",
    "      Media copies expire within 7 days.",
    "  - get_participants: list the members of a group chat; the result also carries `chat: {chatId, name}`, the group's title (name is null when unknown)",
    "  - get_poll_results: who voted for which option in a poll. Body: {key, chat_id?}",
    "      where `key` is the poll message's waMessageKey._serialized (a poll_creation",
    "      row from list_messages). Returns per-option voteCount + voters and per-voter",
    "      votes (latest vote per person). A vote whose option couldn't be determined",
    "      has decoded:false and is counted in undecodedVotes — report it as",
    "      'voted, choice unknown', never drop it. Members who did not vote: compare",
    "      get_participants with the voters.",
    "  - resolve_identity: turn @lid ids into phone numbers. Body: {chat_id, ids}. A group message's",
    "      `mentionedJids` (who it @mentions) and a member's `author` are `<n>@lid` when the phone isn't",
    "      known; pass them here (max 20, `chat_id` = the chat they appeared in). Returns per id",
    "      {resolved, inChat, phone, canonical, lid}; only members of chat_id are resolved (inChat:false",
    "      otherwise). resolved:false means WhatsApp has not told us the number:",
    "      report the number as unknown rather than guessing one. Match a mention to a member through get_participants.",
    "  - load_more_history: request OLDER history for ONE specific chat",
    "      (chat_id) from the phone, so a subsequent list_messages can page",
    "      further back. Use it whenever a chat's loaded messages don't reach",
    "      far enough back for what you need.",
    "      Paced and limited: one request per chat at a time, WA-paced — a call",
    "      while that chat's request is in flight or cooling down returns",
    "      added:0 (not an error); wait and retry. While the initial sync is",
    "      still running the call throws a not_connected error. After repeated",
    "      unanswered requests WhatsApp history requests pause: the result's",
    "      `error` starts \"cooling_down:\" and says how long to wait — retry",
    "      after that, don't treat it as \"no history\".",
    "      A chat with no messages AND no chat activity on the engine (e.g. a",
    "      saved contact whose conversation WhatsApp's first sync never",
    "      delivered: `get` returns it with lastMessageAt null) has nothing",
    "      to page back from, so added stays 0. Once one message is sent or",
    "      received in that chat, its older history can be requested.",
    "      Body: {chat_id, pages?: 1-10, until_date?}. `pages` replays the pull",
    "      that many times, WA-paced ~2.5s apart, stopping early on exhaustion,",
    "      error, or reaching `until_date` (ISO 8601 or epoch). Use `pages` +",
    "      `until_date` to cover a range (\"go back a year\") in one call instead",
    "      of many single-page calls.",
    "      Result: {totalMessages, added (sum over pages), canLoadMore,",
    "      historyUnavailable, reason?, pagesExecuted, error, coverage}. Read it as:",
    "        - reason:\"phone_has_none\" = the phone answer stored no older",
    "          messages under the known identifiers of this chat; a repeat request is likely to return the same answer",
    "          until the pod restarts or 6 hours pass.",
    "        - added:0 + canLoadMore:true (no reason) = transient hiccup — worth retrying",
    "          (unless the chat has no messages and no activity, see above).",
    "        - canLoadMore:false = history is genuinely exhausted — stop paging.",
    "        - coverage.oldestLoadedIso = how far back is ACTUALLY loaded now;",
    "          check it against your target to confirm you reached far enough.",
    "  - send_message_text: send a text message NOW (fire-and-forget).",
    "      Body: {chat_id, type: \"text\", text}",
    "  - send_message_media: send an image/video/audio/document NOW.",
    "      Body: {chat_id, type: \"media\", media: {url | data_base64 | media_ref, mime_type?,",
    "      kind?, caption?, filename?}} — give ONE of: a public https `url`, inline",
    "      `data_base64` (bytes you already hold, e.g. a Gmail attachment or a file",
    "      you downloaded; pass `mime_type` with a bare base64 payload), or the",
    "      `media_ref` a get_media call returned (resend/forward a WhatsApp file).",
    "  - send_message_poll: send a poll NOW.",
    "      Body: {chat_id, type: \"poll\", poll: {question, options[2..12], allow_multiple?}}",
    "  - Sender (send_message_text/media/poll): optional `from` = the WhatsApp number to send from;",
    "      optional `engine` (gateway|regular) / `engine_id` pin the sending engine. A matching",
    "      value is honoured; a mismatch is rejected (409 SENDER_MISMATCH names the valid number,",
    "      409 ENGINE_NOT_ONLINE the online engines) and nothing is sent. Omit all for the default.",
    "      `engine` alone takes the first engine of that type, whichever number it is on.",
    "",
    "  - send_button_reply: press a button / pick a list row on a menu NOW.",
    "      Body: {chat_id, reply_to: <menu waMessageKey>, button_id | row_id}. The reply text",
    "      is taken from the menu (read the menu first: list_messages shows `interactive.options`).",
    "      409 menu_not_found = the menu is no longer on the engine; 400 unknown_option; 409",
    "      engine_unsupported = only gateway (Baileys) engines can send it for now. It goes out from the",
    "      number that holds the menu; 409 AMBIGUOUS_NUMBER if several do, so pass `from` then",
    "      (`engine` alone chooses no number).",
    "",
    "  `type` is derived automatically from the action (\"text\"/\"media\"/\"poll\"),",
    "  so you don't need to send it; include it only if you want to be explicit.",
    "",
    "send_message_* is for IMMEDIATE delivery into a chat — use the",
    "`scheduled_messages` tool's `send` action to schedule a future send (with",
    "`send_at`) or to keep the message in a queue you can edit/cancel before",
    "dispatch.",
    "",
    "Examples:",
    "  - list: 'show me my recent chats' (next page: pass skip=<prev skip+limit>)",
    "  - list: 'unanswered DMs this week' → kinds:[\"contact\"], since:<week ago>,",
    "      include_last_message:true (then lastMessageFromMe=false + unreadCount>0)",
    "  - search: 'find chats with noam'",
    "  - list_messages: 'last 20 messages with +12025550109'",
    "  - list_messages (batch): 'scan these 10 chats' → chat_ids:[…] in ONE call",
    "  - send_message_text: 'reply hi to +12025550109'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    list: { readOnlyHint: true },
    inbox: { readOnlyHint: true },
    get_latest: { readOnlyHint: true },
    search: { readOnlyHint: true },
    get: { readOnlyHint: true },
    list_messages: { readOnlyHint: true },
    mark_read: {},
    react: {},
    archive: {},
    unarchive: {},
    get_media: { readOnlyHint: true },
    get_participants: { readOnlyHint: true },
    get_poll_results: { readOnlyHint: true },
    resolve_identity: { readOnlyHint: true },
    load_more_history: {},
    send_message_text: {},
    send_message_media: {},
    send_message_poll: {},
    send_button_reply: {},
  },
  parse(input: unknown): ChatsInput {
    const { action, ...args } = z.object({ action: z.string() }).passthrough().parse(input);
    switch (action) {
      case "list": return { action, ...actions.list.parse(args) };
      case "get_latest": return { action, ...actions.get_latest.parse(args) };
      case "search": return { action, ...actions.search.parse(args) };
      case "get": return { action, ...actions.get.parse(args) };
      case "list_messages": return { action, ...actions.list_messages.parse(args) };
      case "inbox": return { action, ...actions.inbox.parse(args) };
      case "mark_read": return { action, ...actions.mark_read.parse(args) };
      case "react": return { action, ...actions.react.parse(args) };
      case "archive": return { action, ...actions.archive.parse(args) };
      case "unarchive": return { action, ...actions.unarchive.parse(args) };
      case "get_media": return { action, ...actions.get_media.parse(args) };
      case "get_participants": return { action, ...actions.get_participants.parse(args) };
      case "get_poll_results": return { action, ...actions.get_poll_results.parse(args) };
      case "resolve_identity": return { action, ...actions.resolve_identity.parse(args) };
      case "load_more_history": return { action, ...actions.load_more_history.parse(args) };
      case "send_message_text": return { action, ...actions.send_message_text.parse(args) };
      case "send_message_media": return { action, ...actions.send_message_media.parse(args) };
      case "send_message_poll": return { action, ...actions.send_message_poll.parse(args) };
      case "send_button_reply": return { action, ...actions.send_button_reply.parse(args) };
      default: throw new Error("Unsupported tool action");
    }
  },
  async dispatch(input: ChatsInput, client: Pick<BlueticksSurface, 'chats' | 'localTimezone' | 'inboxExclude'>): Promise<ToolResult> {
    try {
      sanitizeChatIdFields(input);
      const missingArgs = missingRequiredArgs(input);
      if (missingArgs.length > 0) return missingArgsResult(input.action, missingArgs);
      if (
        input.action !== "send_message_text" &&
        input.action !== "send_message_media" &&
        input.action !== "send_message_poll" &&
        input.action !== "send_button_reply" &&
        input.action !== "resolve_identity" &&
        input.action !== "inbox"
      ) {
        const conflict = foldFromIntoNumber(input);
        if (conflict) return conflict;
      }
      if (input.action === "send_button_reply") {
        const conflict = foldNumberIntoFrom(input);
        if (conflict) return conflict;
      }
      let limitClamped: LimitClamped | undefined;
      if ('limit' in input && typeof input.limit === 'number' && input.limit > CHATS_LIMIT_MAX) {
        limitClamped = {
          requested: input.limit,
          applied: CHATS_LIMIT_MAX,
          max: CHATS_LIMIT_MAX,
          howToPage: input.action === 'list_messages' ? PAGE_HINT_MESSAGES : PAGE_HINT_SKIP,
        };
        input.limit = CHATS_LIMIT_MAX;
      }
      let data: unknown;
      switch (input.action) {
        case "list": {
          const { action: _action, until, unread_only, ...query } = input;
          data = unread_only === true ? await listUnreadChats(client, compact(query)) : await client.chats.list(compact(query));
          if (until !== undefined && data !== null && typeof data === "object" && !Array.isArray(data)) {
            data = { ...data, untilApplied: false, untilNote: LIST_UNTIL_NOTE };
          }
          break;
        }
        case "inbox": {
          const { action: _action, ...args } = input;
          data = await readInbox(client, args, (await client.localTimezone?.()) ?? "UTC");
          break;
        }
        case "get_latest": {
          data = await client.chats.getLatestChatsAndMessages(compact({
            numberOfChats: input.numberOfChats,
            numberOfMessages: input.numberOfMessages,
            engine: input.engine,
            engine_id: input.engine_id,
            number: input.number,
            fanout_limit: input.fanout_limit,
          }));
          break;
        }
        case "search": {
          const { query, limit, skip, include_archive, engine, engine_id, number, fanout_limit } = input;
          data = await searchChats(client, compact({ query, limit, skip, include_archive, engine, engine_id, number, fanout_limit }));
          break;
        }
        case "get":
          data = await client.chats.get(input.chat_id, compact({ engine: input.engine, engine_id: input.engine_id, number: input.number, fanout_limit: input.fanout_limit }));
          break;
        case "list_messages": {
          const { chat_id, chat_ids, deadline_ms, limit, cursor, mode, query, query_any, since, until, message_types, mime, filename_contains, has_media, sender, engine, engine_id, number } = input;
          const perChat = compact({ limit, cursor, mode, query, query_any, since, until, message_types, mime, filename_contains, has_media, sender, engine, engine_id, number });
          if (chat_ids && chat_ids.length > 0) {
            if (!client.chats.listMessagesBatch) {
              const chats: Array<{ chatId: string; result?: unknown; error?: string }> = [];
              for (const id of chat_ids) {
                try {
                  const res = await client.chats.listMessages(id, perChat);
                  chats.push({ chatId: id, result: res });
                } catch (e) {
                  chats.push({ chatId: id, error: e instanceof Error ? e.message : String(e) });
                }
              }
              data = { chats };
            } else {
              data = await client.chats.listMessagesBatch(
                chat_ids,
                compact({ ...perChat, deadline_ms }),
              );
            }
            break;
          }
          if (!chat_id) {
            if (!client.chats.listAllMessages) {
              return toolErrorResult(
                new Error("list_messages requires either chat_id (single) or chat_ids (batch)"),
              );
            }
            data = await client.chats.listAllMessages(perChat);
            break;
          }
          data = await client.chats.listMessages(chat_id, perChat);
          break;
        }
        case "mark_read":
          data = await client.chats.markRead(input.chat_id, ...writeTarget(input));
          break;
        case "react":
          data = await client.chats.react(input.chat_id, input.key, input.emoji, ...writeTarget(input));
          break;
        case "get_poll_results":
          data = await client.chats.getPollResults(input.chat_id, input.key, ...writeTarget(input));
          break;
        case "archive":
          data = await client.chats.archive(input.chat_id, ...writeTarget(input));
          break;
        case "unarchive":
          data = await client.chats.unarchive(input.chat_id, ...writeTarget(input));
          break;
        case "get_media":
          data = await client.chats.getMedia(
            input.chat_id,
            input.key,
            compact({
              engine: input.engine,
              engine_id: input.engine_id,
              number: input.number,
              transcribe: input.transcribe,
              inline: input.inline,
            }),
          );
          break;
        case "get_participants": {
          const page = await client.chats.listParticipants(
            input.chat_id,
            compact({ engine: input.engine, engine_id: input.engine_id, number: input.number, fanout_limit: input.fanout_limit }),
          );
          const name = await chatTitle(client, input.chat_id, compact({ engine: input.engine, engine_id: input.engine_id }));
          data = withChatTitle(page, input.chat_id, name);
          break;
        }
        case "resolve_identity":
          data = await client.chats.resolveIdentities(input.chat_id, input.ids);
          break;
        case "load_more_history":
          data = await client.chats.loadOlderMessages(
            input.chat_id,
            compact({ pages: input.pages, until_date: input.until_date, engine: input.engine, engine_id: input.engine_id, number: input.number }),
          );
          break;
        case "send_message_text": {
          const { chat_id, action: _a, idempotency_key, ...body } = input;
          data = await client.chats.sendMessage(chat_id, compact({ ...body, type: "text" }), idempotency_key ? { idempotencyKey: idempotency_key } : undefined);
          break;
        }
        case "send_message_media": {
          const { chat_id, action: _a, idempotency_key, ...body } = input;
          data = await client.chats.sendMessage(chat_id, compact({ ...body, type: "media" }), idempotency_key ? { idempotencyKey: idempotency_key } : undefined);
          break;
        }
        case "send_message_poll": {
          const { chat_id, action: _a, idempotency_key, ...body } = input;
          data = await client.chats.sendMessage(chat_id, compact({ ...body, type: "poll" }), idempotency_key ? { idempotencyKey: idempotency_key } : undefined);
          break;
        }
        case "send_button_reply": {
          const { chat_id, reply_to, button_id, row_id, from, engine, engine_id } = input;
          if ((button_id === undefined) === (row_id === undefined)) {
            throw new Error("send_button_reply needs exactly one of button_id or row_id");
          }
          data = await client.chats.sendMessage(chat_id, compact({ buttonReply: compact({ replyTo: reply_to, buttonId: button_id, rowId: row_id }), from, engine, engine_id }));
          break;
        }
      }
      if (limitClamped && data !== null && typeof data === 'object' && !Array.isArray(data)) {
        data = { ...data, limitClamped };
      }
      const tz = await client.localTimezone?.();
      return { content: [{ type: "text", text: JSON.stringify(tz ? withLocalTimes(data ?? {}, tz) : data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default chatsTool;
