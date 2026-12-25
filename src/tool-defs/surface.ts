import type { MessageType } from './message-types';
import type { ToolImageMime } from './errors';
import type { AgentToolArgs } from './backend-shims';
import type { BuilderExtrasArgs } from './backend-shims';
import type { AssistantGapCategory } from './backend-shims';
import type { QualifyLeadOutcome } from './backend-shims';
import type { FlagAttentionOutcome } from './backend-shims';
import type { ReadOutcome as SharedMemoryReadOutcome } from './backend-shims';
import type { WriteLessonsOutcome as SharedMemoryWriteOutcome } from './backend-shims';
import type { SendToChatInput, SendToChatOutcome, SendTargetsOutcome } from './backend-shims';
import type { AttentionKind } from './backend-shims';
import type { LeadStage } from './backend-shims';

export type FollowupsScheduleOutcome =
  | { scheduled: true; id: string; send_at: string; target: 'chat' | 'owner' }
  | { scheduled: false; error: string };
export interface FollowupsListOutcome {
  followups: Array<{ id: string; target: 'chat' | 'owner'; send_at: string; text: string }>;
}
export type FollowupsCancelOutcome = { cancelled: true } | { cancelled: false; error: string };

export type { QualifyLeadOutcome } from './backend-shims';

export interface ReportCapabilityGapOutcome {
  status: "reported" | "deduped" | "failed";
}

export interface BrowseImageSuccess {
  image: true;
  url: string;
  mimeType: ToolImageMime;
  bytes: number;
  data: string;
}
export interface BrowseImageRefusal {
  image: false;
  error: string;
  host?: string;
  hint: string;
}
export type BrowseImageOutcome = BrowseImageSuccess | BrowseImageRefusal;

export interface BlueticksAudiencesApi {
  list(params: { limit?: number; cursor?: string }): Promise<unknown>;
  get(id: string): Promise<unknown>;
  create(body: { name: string }): Promise<unknown>;
  update(id: string, body: { name: string }): Promise<unknown>;
  delete(id: string): Promise<unknown>;
  appendContacts(
    id: string,
    contacts: Array<{ to: string; variables?: Record<string, string> }>,
  ): Promise<unknown>;
  updateContact(
    audienceId: string,
    contactId: string,
    body: { to?: string; variables?: Record<string, string> },
  ): Promise<unknown>;
  deleteContact(audienceId: string, contactId: string): Promise<unknown>;
}

export interface BlueticksCampaignsApi {
  list(params: { limit?: number; cursor?: string }): Promise<unknown>;
  get(id: string): Promise<unknown>;
  create(body: {
    name: string;
    audience_id: string;
    text?: string;
    media_url?: string;
    media_caption?: string;
    on_missing_variable?: 'fail' | 'skip';
    send_at?: string;
    from?: string;
  }): Promise<unknown>;
  pause(id: string): Promise<unknown>;
  resume(id: string): Promise<unknown>;
  cancel(id: string): Promise<unknown>;
}

export interface BlueticksChatsApi {
  list(params: {
    query?: string;
    limit?: number;
    skip?: number;
    kinds?: Array<'contact' | 'group' | 'newsletter'>;
    include_last_message?: boolean;
    since?: string;
    include_archive?: boolean;
    engine?: 'gateway' | 'regular';
    engine_id?: string;
  }): Promise<unknown>;
  getLatestChatsAndMessages(params?: {
    numberOfChats?: number;
    numberOfMessages?: number;
    engine?: 'gateway' | 'regular';
    engine_id?: string;
  }): Promise<unknown>;
  get(chatId: string, opts?: { engine?: 'gateway' | 'regular'; engine_id?: string }): Promise<unknown>;
  listMessages(
    chatId: string,
    params: {
      limit?: number;
      cursor?: string;
      mode?: 'history' | 'latest';
      query?: string;
      query_any?: string[];
      since?: string;
      until?: string;
      mime?: string;
      filename_contains?: string;
      has_media?: boolean;
      sender?: string;
      message_types?: MessageType[];
      engine?: 'gateway' | 'regular';
      engine_id?: string;
      number?: string;
    },
  ): Promise<unknown>;
  listAllMessages?(params: Parameters<BlueticksChatsApi['listMessages']>[1]): Promise<unknown>;
  listWaLabels?(opts?: { engine?: 'gateway' | 'regular'; engine_id?: string }): Promise<unknown>;
  getChatWaLabels?(chatId: string, opts?: { engine?: 'gateway' | 'regular'; engine_id?: string }): Promise<unknown>;
  listMessagesBatch?(
    chatIds: string[],
    params: {
      limit?: number;
      cursor?: string;
      mode?: 'history' | 'latest';
      query?: string;
      query_any?: string[];
      since?: string;
      until?: string;
      mime?: string;
      filename_contains?: string;
      has_media?: boolean;
      sender?: string;
      message_types?: string[];
      deadline_ms?: number;
      engine?: 'gateway' | 'regular';
      engine_id?: string;
      number?: string;
    },
  ): Promise<unknown>;
  getMedia(
    chatId: string,
    key: string,
    opts?: { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string; transcribe?: boolean; inline?: boolean },
  ): Promise<unknown>;
  markRead(chatId: string, opts?: ChatWriteTarget): Promise<unknown>;
  react(chatId: string, key: string, emoji: string, opts?: ChatWriteTarget): Promise<unknown>;
  getPollResults(chatId: string | undefined, key: string, opts?: ChatWriteTarget): Promise<unknown>;
  resolveIdentities(chatId: string, ids: string[]): Promise<unknown>;
  archive(chatId: string, opts?: ChatWriteTarget): Promise<unknown>;
  unarchive(chatId: string, opts?: ChatWriteTarget): Promise<unknown>;
  batchMessageAcks(body: { message_keys: string[] }): Promise<unknown>;
  listParticipants(
    chatId: string,
    opts?: { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string },
  ): Promise<unknown>;
  loadOlderMessages(
    chatId: string,
    opts?: { pages?: number; until_date?: string | number; engine?: 'gateway' | 'regular'; engine_id?: string; number?: string },
  ): Promise<unknown>;
  sendMessage(chatId: string, body: Record<string, unknown>, opts?: { idempotencyKey?: string }): Promise<unknown>;
}

export interface ChatWriteTarget { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string }

export interface BlueticksContactsApi {
  list(params: { limit?: number; cursor?: string; query?: string; engine?: 'gateway' | 'regular'; engine_id?: string; number?: string; fanout_limit?: number }): Promise<unknown>;
  getProfilePicture(chatId: string): Promise<unknown>;
  commonGroups(chatId: string): Promise<unknown>;
}

export interface BlueticksEnginesApi {
  status(): Promise<unknown>;
  logout(opts?: { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string }): Promise<unknown>;
  reload(opts?: { engine?: 'gateway' | 'regular'; engine_id?: string; number?: string }): Promise<unknown>;
}

export interface BlueticksGroupsApi {
  get(
    groupId: string,
    opts?: { signal?: AbortSignal; include?: string[]; engine?: string; engine_id?: string; number?: string },
  ): Promise<unknown>;
  create(body: { name: string; participants: string[] }, target?: { engine?: string; engine_id?: string; number?: string }): Promise<unknown>;
  update(
    groupId: string,
    body: {
      name?: string;
      settings?: { announce?: boolean; restrict?: boolean };
    },
    target?: { engine?: string; engine_id?: string; number?: string },
  ): Promise<unknown>;
  leave(groupId: string, target?: { engine?: string; engine_id?: string; number?: string }): Promise<unknown>;
  getPicture(groupId: string, target?: { engine?: string; engine_id?: string; number?: string }): Promise<unknown>;
  setPicture(
    groupId: string,
    body: { url?: string; fileDataUrl?: string; fileMimeType?: string },
    target?: { engine?: string; engine_id?: string; number?: string },
  ): Promise<unknown>;
  removePicture(groupId: string, target?: { engine?: string; engine_id?: string; number?: string }): Promise<unknown>;
}

export interface BlueticksMessagesApi {
  send(body: {
    to: string;
    text?: string;
    media_url?: string;
    media_base64?: string;
    media_kind?: 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'voice' | 'gif';
    media_mime_type?: string;
    media_filename?: string;
    media_caption?: string;
    file_id?: string;
    poll?: {
      question: string;
      options: string[];
      allow_multiple?: boolean;
    };
    send_at?: string;
    recurrence?: {
      frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
      interval?: number;
      by_weekday?: Array<'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU'>;
      ends_after?: number;
      ends_on?: string;
      timezone?: string;
    };
    cancel_if_replied?: boolean;
    from?: string;
    recipient_name?: string;
    mentions?: string[];
  }): Promise<unknown>;
  get(id: string): Promise<unknown>;
  list(params: {
    limit?: number;
    cursor?: string;
    chat_id?: string;
    status?: 'pending' | 'confirmed' | 'received' | 'read' | 'played' | 'failed';
    include_sent?: boolean;
    include_preview?: boolean;
  }): Promise<unknown>;
  update(
    id: string,
    body: {
      text?: string;
      media_url?: string;
      media_caption?: string;
      send_at?: string;
    },
  ): Promise<unknown>;
  cancel(id: string): Promise<unknown>;
  createUpload(body: { content_type: string; size_bytes: number; filename?: string }): Promise<unknown>;
}

export interface BlueticksUtilsApi {
  validatePhone(body: { phone_or_chat_id: string }): Promise<unknown>;
  linkPreview(params: { url: string }): Promise<unknown>;
  currentDateTime(): Promise<unknown>;
}

export interface BlueticksSunoApi {
  generateSong(body: {
    lyrics: string;
    style: string;
    negativeStyle?: string;
    vocalGender?: 'm' | 'f';
    weirdness?: number;
    styleInfluence?: number;
    audioInfluence?: number;
    instrumental?: boolean;
    model?: string;
    title?: string;
    uploadId?: string;
  }): Promise<unknown>;
  getSong(id: string): Promise<unknown>;
  uploadAudio(body: { audioUrl?: string; audioBase64?: string; fileName?: string }): Promise<unknown>;
  account(): Promise<unknown>;
  makeSongs?(body: { chat_id: string; message_key?: string; lyrics?: string }): Promise<unknown>;
}

export interface BlueticksCalendarApi {
  freebusy(q: { from: string; to: string }): Promise<unknown>;
  book(body: { start: string; end: string; summary: string; description?: string; attendeeEmail?: string }): Promise<unknown>;
}

export interface WebhookCreateBody {
  url: string;
  events: string[];
  description?: string;
  chat_ids?: string[];
  include_status_and_channels?: boolean;
  headers?: Record<string, string>;
}

export interface BlueticksWebhooksApi {
  list(params: { limit?: number; cursor?: string }): Promise<unknown>;
  get(id: string): Promise<unknown>;
  create(body: WebhookCreateBody): Promise<unknown>;
  update(
    id: string,
    body: Partial<Omit<WebhookCreateBody, 'description' | 'headers'>> & { status?: 'enabled' | 'disabled'; description?: string | null; headers?: Record<string, string> | null },
  ): Promise<unknown>;
  delete(id: string): Promise<unknown>;
  test(id: string, event?: string): Promise<unknown>;
}

export interface BlueticksBoardsApi {
  list(params: { domain?: string; agent_managed?: boolean }): Promise<unknown>;
  create(body: {
    domain?: string;
    entity_kind?: string;
    name?: string;
    description?: string;
    memory_retention_days?: number;
  }): Promise<unknown>;
  get(boardId: string): Promise<unknown>;
  listItems(
    boardId: string,
    params: {
      active_only?: boolean;
      status?: string;
      updated_since?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<unknown>;
  createItem(
    boardId: string,
    body: {
      text: string;
      status?: string;
      priority?: string;
      due_date?: string;
      cells?: Record<string, string | number>;
      source?: Record<string, unknown>;
      confidence?: number;
    },
  ): Promise<unknown>;
  updateItem(
    boardId: string,
    itemId: string,
    body: {
      text?: string;
      status?: string;
      priority?: string;
      due_date?: string;
      cells?: Record<string, string | number>;
      source?: Record<string, unknown>;
      confidence?: number;
      deleted?: boolean;
      note?: string;
    },
  ): Promise<unknown>;
  bulkUpsert(
    boardId: string,
    items: Array<{
      text: string;
      status?: string;
      priority?: string;
      due_date?: string;
      cells?: Record<string, string | number>;
      source?: Record<string, unknown>;
      confidence?: number;
    }>,
  ): Promise<unknown>;
  findSimilar(
    boardId: string,
    candidates: Array<{ text: string }>,
  ): Promise<unknown>;
}

export interface BlueticksTaskSource {
  chat_id?: string;
  chat_name?: string;
  message_key?: string;
  excerpt?: string;
}

export interface BlueticksAgentMessageSend {
  to: string;
  kind: "fyi" | "question";
  text: string;
  reply_to?: string;
  deadline?: string;
  request_id?: string;
  wake?: boolean;
  caused_by?: string;
}
export interface BlueticksAgentMessagingApi {
  myAgents(): Promise<unknown>;
  find(agentId: string | undefined, query: string | undefined): Promise<unknown>;
  send(agentId: string | undefined, body: BlueticksAgentMessageSend): Promise<unknown>;
  inbox(agentId: string | undefined, waitSeconds: number | undefined): Promise<unknown>;
  status(agentId: string | undefined, messageId: string): Promise<unknown>;
}

export interface BlueticksTasksApi {
  listBoards(params: { limit?: number; offset?: number }): Promise<unknown>;
  getBoard(boardId: string): Promise<unknown>;
  listTasks(
    boardId: string,
    params: { status?: string; updated_since?: string; limit?: number; offset?: number },
  ): Promise<unknown>;
  createTask(
    boardId: string | undefined,
    body: {
      text: string;
      status?: string;
      priority?: string;
      due_date?: string;
      cells?: Record<string, string | number>;
      source?: BlueticksTaskSource;
      allow_duplicate?: boolean;
    },
  ): Promise<unknown>;
  updateTask(
    boardId: string,
    taskId: string,
    body: {
      text?: string;
      status?: string;
      priority?: string;
      due_date?: string;
      cells?: Record<string, string | number>;
      deleted?: boolean;
      note?: string;
    },
  ): Promise<unknown>;
}

export interface BlueticksSurface {
  localTimezone?: () => Promise<string | null>;
  inboxExclude?: readonly string[];
  whatsAppLinkedAt?: () => Promise<Date | null>;
  audiences: BlueticksAudiencesApi;
  campaigns: BlueticksCampaignsApi;
  chats: BlueticksChatsApi;
  contacts: BlueticksContactsApi;
  engines: BlueticksEnginesApi;
  groups: BlueticksGroupsApi;
  messages: BlueticksMessagesApi;
  utils: BlueticksUtilsApi;
  webhooks: BlueticksWebhooksApi;
  suno?: BlueticksSunoApi;
  images?: {
    combine(body: { chat_id: string; message_keys?: string[]; image_urls?: string[]; instruction: string; quality?: "standard" | "high" }): Promise<unknown>;
  };
  voice?: {
    say(body: { chat_id: string; text: string }): Promise<unknown>;
  };
  followups?: {
    schedule(body: { chat_id: string; target: 'chat' | 'owner'; text: string; send_at?: string; in_minutes?: number; keep_on_reply?: boolean; calendar_event_id?: string; calendar_id?: string }): Promise<FollowupsScheduleOutcome>;
    list(body: { chat_id: string }): Promise<FollowupsListOutcome>;
    cancel(body: { chat_id: string; followup_id: string }): Promise<FollowupsCancelOutcome>;
  };
  qualifyLead?: {
    save(body: { chat_id: string; stage: LeadStage; fields?: Record<string, string> }): Promise<QualifyLeadOutcome>;
  };
  flagAttention?: {
    save(body: { chat_id: string; kind: AttentionKind; summary: string }): Promise<FlagAttentionOutcome>;
  };
  sharedMemory?: {
    read(body: { section?: 'facts' | 'lessons' | 'customer-reported' }): Promise<SharedMemoryReadOutcome>;
  };
  sharedMemoryWrite?: {
    lesson(body: { chat_id: string; lessons: string[] }): Promise<SharedMemoryWriteOutcome>;
  };
  sendToChat?: {
    targets(): Promise<SendTargetsOutcome>;
    send(body: SendToChatInput): Promise<SendToChatOutcome>;
  };
  browsePage?: {
    read(body: { url: string }): Promise<unknown>;
    image(body: { url: string }): Promise<BrowseImageOutcome>;
  };
  reportCapabilityGap?: {
    report(body: { capability: string; description: string }): Promise<ReportCapabilityGapOutcome>;
  };
  drafts?: {
    create(body: { chat_id?: string; text: string; kind?: 'whatsapp' | 'email'; to?: string; subject?: string; send_at?: string; cancel_if_replied?: boolean }): Promise<unknown>;
    list(): Promise<unknown>;
    cancel(body: { draft_id?: string }): Promise<unknown>;
    retime(body: { draft_id?: string; send_at: string }): Promise<unknown>;
  };
  connections?: {
    list(body: { query?: string }): Promise<unknown>;
    connect(body: { service: string; phone?: string }): Promise<unknown>;
    disconnect(body: { service: string }): Promise<unknown>;
    startTrial?(): Promise<unknown>;
    credits?(): Promise<unknown>;
    plans?(): Promise<unknown>;
    help?(body: { topic: string }): Promise<unknown>;
    offerTelegram?(): Promise<unknown>;
    telegramLink?(): Promise<unknown>;
    imessageLink?(): Promise<unknown>;
    createWhatsAppChat?(): Promise<unknown>;
  };
  memory?: {
    read(): Promise<unknown>;
    write(body: { memory: string }): Promise<unknown>;
  };
  reportAssistantGap?: {
    report(body: { category: AssistantGapCategory; requested: string; missing: string; tried?: string; suggestion?: string }): Promise<unknown>;
  };
  schedules?: {
    list(): Promise<unknown>;
    stop(body: { schedule_id: string }): Promise<unknown>;
    remind(body: { text: string; in_minutes?: number; at?: string; freq?: "daily" | "weekly" | "monthly"; time?: string; weekdays?: number[]; monthday?: number; timezone?: string }): Promise<unknown>;
    setTimezone(body: { timezone: string }): Promise<unknown>;
    change(body: { schedule_id: string; time?: string; weekdays?: number[]; monthday?: number; text?: string }): Promise<unknown>;
    addBrief(body: { brief: "morning_brief" | "week_ahead"; time?: string; weekdays?: number[] }): Promise<unknown>;
  };
  sites?: {
    create(body: { brief: string; name?: string; language?: string; upload_ids?: string[] }): Promise<unknown>;
    change(body: { site?: string; request: string; upload_ids?: string[] }): Promise<unknown>;
    text_edit(body: { site?: string; old: string; new: string }): Promise<unknown>;
    status(body: { site?: string }): Promise<unknown>;
    list(body: Record<string, never>): Promise<unknown>;
    history(body: { site?: string }): Promise<unknown>;
    undo(body: { site?: string }): Promise<unknown>;
    undo_batch(body: { site?: string; batch?: string; confirm?: string }): Promise<unknown>;
    restore(body: { site?: string; version: number }): Promise<unknown>;
    link(body: { site?: string; version?: number }): Promise<unknown>;
    stop(body: { site?: string }): Promise<unknown>;
    rename(body: { site?: string; name: string }): Promise<unknown>;
    delete(body: { site?: string }): Promise<unknown>;
    publish(body: { site?: string; version?: number; address?: string }): Promise<unknown>;
    unpublish(body: { site?: string }): Promise<unknown>;
    address(body: { site?: string; address: string }): Promise<unknown>;
    leads(body: { site?: string; number?: number; reply_text?: string }): Promise<unknown>;
    appeal(body: { site?: string }): Promise<unknown>;
  };
  browser?: {
    search(body: { query: string }): Promise<unknown>;
    read(body: { url: string }): Promise<unknown>;
  };
  calendar?: BlueticksCalendarApi;
  boards?: BlueticksBoardsApi;
  tasks?: BlueticksTasksApi;
  aiConversations?: BlueticksAiConversationsApi;
  files?: BlueticksFilesApi;
  agents?: BlueticksAgentsApi;
  agentSchedules?: BlueticksAgentSchedulesApi;
  agentMessaging?: BlueticksAgentMessagingApi;
}

export interface AgentScheduleRecurrenceInput {
  freq: 'hourly' | 'daily' | 'weekly' | 'monthly';
  hour: number;
  minute: number;
  interval?: number;
  weekdays?: number[];
  monthday?: number;
  timezone?: string;
}

export interface AgentTimeTriggerInput {
  recurrence: AgentScheduleRecurrenceInput;
  prompt: string;
  source_chat_id: string;
  dest_chat_id?: string;
  label?: string;
}

export interface BlueticksAgentsApi {
  create(body: {
    client_id?: string;
    label: string;
    identity_prompt?: string;
    identity_prompt_upload_id?: string;
    knowledge_upload_ids?: string[];
    trigger_chat_ids?: string[];
    read_message_chat_ids?: string[];
    read_all_messages?: boolean;
    read_chats_list?: boolean;
    read_owner_self_chat?: boolean;
    songs?: boolean;
    images?: boolean;
    include_new_chats?: boolean;
    voice_replies?: boolean;
    voice_when?: string;
    voice_name?: string;
    answer_calls?: boolean;
    manage_boards?: boolean;
    chat_types?: 'all' | 'private';
    send_chat_ids?: string[];
    knowledge_text?: string;
    time_triggers?: AgentTimeTriggerInput[];
    mcp_servers?: string[];
    enabled?: boolean;
  } & AgentToolArgs & BuilderExtrasArgs): Promise<unknown>;
  update(body: {
    agent_id: string;
    label?: string;
    identity_prompt?: string;
    identity_prompt_upload_id?: string;
    knowledge_upload_ids?: string[];
    trigger_chat_ids?: string[];
    read_message_chat_ids?: string[];
    read_all_messages?: boolean;
    read_chats_list?: boolean;
    read_owner_self_chat?: boolean;
    songs?: boolean;
    images?: boolean;
    include_new_chats?: boolean;
    voice_replies?: boolean;
    voice_when?: string;
    voice_name?: string;
    answer_calls?: boolean;
    manage_boards?: boolean;
    chat_types?: 'all' | 'private';
    send_chat_ids?: string[];
    time_triggers?: AgentTimeTriggerInput[];
    mcp_servers?: string[];
    enabled?: boolean;
    knowledge_text?: string;
  } & AgentToolArgs & BuilderExtrasArgs): Promise<unknown>;
  list(): Promise<unknown>;
  get(agentId: string): Promise<unknown>;
  addKnowledgeFile?(body: { agent_id: string; upload_id: string; file_name?: string }): Promise<unknown>;
  upload?(body: { file_name: string; file_text?: string; file_base64?: string; mime_type?: string }): Promise<unknown>;
}

export interface BlueticksAgentSchedulesApi {
  set(body: {
    agent_id: string;
    client_id: string;
    prompt: string;
    source_chat_id: string;
    dest_chat_id?: string;
    recurrence: AgentScheduleRecurrenceInput;
    label?: string;
  }): Promise<unknown>;
  list(agentId?: string): Promise<unknown>;
}

export interface BlueticksAiConversationsApi {
  create(body: { topic?: string }): Promise<unknown>;
}

export interface BlueticksFilesApi {
  identify(body: { message_key?: string; url?: string; upload_id?: string; filename?: string }): Promise<unknown>;
  ingestInvoice(body: {
    message_key?: string;
    url?: string;
    upload_id?: string;
    board_id?: string;
    filename?: string;
  }): Promise<unknown>;
}
