export function compact<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) out[key] = obj[key];
  }
  return out;
}

export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function cursorToSkip(cursor?: string): number | undefined {
  if (cursor === undefined) return undefined;
  const n = Number(cursor);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function modeToOrder(mode?: string): 'asc' | 'desc' | undefined {
  return mode === 'history' ? 'asc' : mode === 'latest' ? 'desc' : undefined;
}

export interface EngineTargetArgs { engine?: string; engine_id?: string; number?: string; fanout_limit?: number; }
export function mapNumberSelector(number?: string, fanoutLimit?: number): Record<string, unknown> {
  const isId = number !== undefined && /^[0-9a-f]{24}$/i.test(number);
  return compact({
    numberId: isId ? number : undefined,
    phone: number !== undefined && !isId ? number : undefined,
    fanoutLimit,
  });
}
export function mapEngineTarget(a?: EngineTargetArgs | null): Record<string, unknown> {
  return compact({ engine: a?.engine, engineId: a?.engine_id, ...mapNumberSelector(a?.number, a?.fanout_limit) });
}

export interface ListChatsArgs extends EngineTargetArgs {
  query?: string; limit?: number; skip?: number; kinds?: unknown;
  include_last_message?: boolean; since?: string; include_archive?: boolean;
}
export function mapListChatsQuery(a: ListChatsArgs = {}): Record<string, unknown> {
  return compact({
    searchToken: a.query, limit: a.limit, skip: a.skip, kinds: a.kinds,
    includeLastMessage: a.include_last_message, since: a.since, includeArchive: a.include_archive,
    ...mapEngineTarget(a),
  });
}

export interface LatestChatsArgs extends EngineTargetArgs { numberOfChats?: number; numberOfMessages?: number; }
export function mapLatestChatsQuery(a: LatestChatsArgs = {}): Record<string, unknown> {
  return compact({ numberOfChats: a.numberOfChats, numberOfMessages: a.numberOfMessages, ...mapEngineTarget(a) });
}

export interface ListMessagesArgs extends EngineTargetArgs {
  limit?: number; cursor?: string; mode?: string; query?: string; query_any?: unknown;
  since?: string; until?: string; message_types?: unknown; mime?: string;
  filename_contains?: string; has_media?: boolean; sender?: string;
}
export function mapListMessagesQuery(a: ListMessagesArgs = {}): Record<string, unknown> {
  return compact({
    searchToken: a.query, queryAny: a.query_any, mime: a.mime, filenameContains: a.filename_contains,
    hasMedia: a.has_media, sender: a.sender, limit: a.limit, skip: cursorToSkip(a.cursor),
    order: modeToOrder(a.mode), since: a.since, until: a.until, messageTypes: a.message_types,
    engine: a.engine, engineId: a.engine_id, ...mapNumberSelector(a.number),
  });
}

export interface ListContactsArgs extends EngineTargetArgs { query?: string; limit?: number; cursor?: string; }
export function mapListContactsQuery(a: ListContactsArgs = {}): Record<string, unknown> {
  return compact({ searchToken: a.query, limit: a.limit, skip: cursorToSkip(a.cursor), ...mapEngineTarget(a) });
}

export interface LoadOlderArgs { pages?: number; until_date?: string | number; }
export function mapLoadOlderBody(a: LoadOlderArgs = {}): Record<string, unknown> {
  return compact({ pages: a.pages, until_date: a.until_date });
}

export interface GroupGetOpts extends EngineTargetArgs { include?: readonly string[]; }
export function mapGroupGetQuery(opts?: GroupGetOpts): Record<string, unknown> {
  return { ...(opts?.include?.length ? { include: opts.include.join(',') } : {}), ...mapEngineTarget(opts) };
}

export function mapBatchAcksBody(body: { message_keys: string[] }): { messageKeys: string[] } {
  return { messageKeys: body.message_keys };
}

export function mapChatsSendBody(body: unknown): Record<string, unknown> {
  const b: Record<string, unknown> = isPlainRecord(body) ? body : {};
  const { reply_to, media, poll, engine_id, ...rest } = b;
  const out: Record<string, unknown> = { ...rest };
  if (reply_to !== undefined && out.replyTo === undefined) out.replyTo = reply_to;
  if (engine_id !== undefined && out.engineId === undefined) out.engineId = engine_id;
  if (isPlainRecord(media)) {
    const m = media;
    if (typeof m.file_id === 'string' && m.file_id.length > 0) out.mediaFileId = m.file_id;
    else if (typeof m.url === 'string' && m.url.length > 0) out.mediaUrl = m.url;
    else if (typeof m.data_base64 === 'string' && m.data_base64.length > 0) out.mediaBase64 = m.data_base64;
    if (m.kind !== undefined) out.mediaKind = m.kind;
    if (m.filename !== undefined) out.mediaFilename = m.filename;
    if (m.mime_type !== undefined) out.mediaMimeType = m.mime_type;
    if (typeof m.caption === 'string' && m.caption.length > 0 && out.text === undefined) out.text = m.caption;
  }
  if (isPlainRecord(poll)) {
    const p = poll;
    if (p.question !== undefined) out.pollQuestion = p.question;
    if (p.options !== undefined) out.pollOptions = p.options;
    if (p.allow_multiple !== undefined) out.pollAllowMultiple = p.allow_multiple;
  }
  return out;
}
