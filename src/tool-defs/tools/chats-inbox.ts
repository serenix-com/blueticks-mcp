import { buildCurrentDateTime } from "./utils";

export type InboxFor = "waiting" | "today";

export const INBOX_DEFAULT_DAYS = 7;
export const INBOX_MAX_DAYS = 30;
export const INBOX_DEFAULT_LIMIT = 20;
export const INBOX_MAX_LIMIT = 100;
export const INBOX_LATE_NIGHT_HOUR = 5;
export const INBOX_MAX_CHAT_READS = 16;
export const INBOX_AUTOMATED_RUN = 5;
export const INBOX_AUTOMATED_MIN = 3;
const PREVIEW_CHARS = 160;

export interface InboxChat {
  chatId: string;
  name?: string | null;
  chatType?: string;
  archived?: boolean;
  muted?: boolean;
  lastMessageAt?: string | null;
  unreadCount?: number | null;
  markedUnread?: boolean;
  lastMessageText?: string | null;
  lastMessageFromMe?: boolean | null;
}

export interface TheirLastMessage {
  at: string;
  text: string | null;
}

export interface InboxChatRead {
  lastFromMe: boolean | null;
  their: TheirLastMessage | null;
  ownerWrote: boolean;
  automatedRun: boolean;
}

const AUTOMATED_TEXT = new RegExp(
  [
    'התחברות', 'פרטי (?:ה)?התחברות', 'כניסה חדשה', 'קוד (?:ה)?אימות', 'קוד חד[- ]פעמי', 'סיסמ[הא]', 'אבטחה', 'דו"?ח (?:יומי|שבועי|חודשי|גרפים)', 'סיכום (?:יומי|שבועי)', 'הודעת בדיקה', 'בדיקה אוטומטית', 'נרשם דרך', 'נרשמ[הו]? דרך', 'הצטרף דרך', 'התראה אוטומטית', 'הודעה אוטומטית', 'אל תשיב', 'המשלוח שלך', 'ההזמנה שלך', 'התשלום התקבל',
    'log ?in', 'logged in', 'sign[- ]?in', 'signed in', 'credentials', 'verification', 'verify', 'one[- ]time', '\\botp\\b', 'passcode', 'password', 'security (?:alert|code|notice)', '(?:daily|weekly|monthly) (?:report|summary|digest|graphs?|stats)', '\\breport\\b', '\\bdigest\\b', 'test message', '\\btest(?:ing)?\\b', 'signed up', 'registered (?:through|via|using)', 'referral', 'automated message', 'do not reply', 'no[- ]?reply', 'your order', 'your delivery', 'payment received',
  ].join('|'),
  'iu',
);
const URL_ONLY = /^\s*(?:https?:\/\/|www\.)\S+\s*$/i;

const STRONG_AUTOMATED = new RegExp(
  [
    'new (?:sign[- ]?in|log[- ]?in|device)', '(?:sign[- ]?in|log[- ]?in) (?:attempt|alert|notification|details (?:were|have been) sent|from a new)', 'signed in (?:to|from) ', 'security (?:alert|notice|notification)', 'unusual (?:activity|sign[- ]?in)', 'password (?:was|has been) (?:changed|reset)', 'reset your password',
    'התחברות חדשה', 'כניסה חדשה לחשבון', 'פרטי ההתחברות (?:שלך )?נשלחו', 'התראת אבטחה', 'הסיסמה (?:שלך )?(?:שונתה|אופסה)',
    '(?:verification|sign[- ]?in|log[- ]?in|security|confirmation|one[- ]time|otp|access) (?:code|pin|password)\\b[^?]{0,40}\\d{4,8}', '\\bcode is:? ?\\d{4,8}', '\\bis your [^.?]{0,40}(?:code|otp|pin)\\b', '\\botp\\b[^?]{0,20}\\d{4,8}',
    'קוד (?:ה)?(?:אימות|כניסה|אישור|חד[- ]פעמי)[^?]{0,30}\\d{4,8}', 'הקוד שלך[^?]{0,20}\\d{4,8}',
    "you(?:'|’)?re next up", "you(?:'|’)?re (?:still )?on the wait ?list", 'is (?:now )?set up\\b', "i(?:'|’)?ll text you here", 'just signed up (?:through|via|using|with) your (?:link|code|referral)', 'joined (?:through|via|using) your (?:link|referral)', 'welcome to [^.?!]{1,30}[.!]? (?:your account|you(?:\'|’)?re (?:all set|in))',
    'נרשמ?[הו]? דרך הקישור שלך', 'הצטרפ?[הו]? דרך הקישור שלך', 'אתה (?:עדיין )?ברשימת ההמתנה',
    '^\\W*(?:your )?(?:daily|weekly|monthly) (?:report|summary|digest|graphs?|stats|statistics|update)\\b', '^\\W*דו"?ח (?:גרפים )?(?:יומי|שבועי|חודשי)', '^\\W*דו"?ח גרפים', '^\\W*סיכום (?:יומי|שבועי|חודשי)',
    'your (?:order|package|parcel|delivery|shipment) (?:has|is|was|will be) (?:been )?(?:shipped|delivered|out for delivery|on its way|dispatched|ready)', 'tracking (?:number|code|link)', 'out for delivery',
    'החבילה שלך (?:נמסרה|בדרך|יצאה|ממתינה)', 'המשלוח שלך (?:נמסר|בדרך|יצא|ממתין)', 'מספר מעקב',
    'do not reply', "don(?:'|’)?t reply to this", 'this is an automated', 'automated message', 'אין להשיב להודעה', 'הודעה אוטומטית', 'נא לא להשיב',
    '(?:conversation|chat|ticket|case|request) (?:has been|was|is now) (?:closed|resolved|received|opened)', '\\bticket (?:#|no\\.?|number)\\s*\\d', 'your (?:ticket|case|request) (?:number|#)',
    '(?:ה)?שיחה (?:שלך )?(?:נסגרה|תיסגר)', '(?:ה)?פנייה (?:שלך )?(?:נסגרה|התקבלה|נפתחה|טופלה)', 'מספר (?:ה)?(?:פנייה|קריאה)', 'נסגרה אוטומטית', 'נציג(?:ה)? (?:יחזור|תחזור|יחזרו) אליך',
  ].join('|'),
  'imu',
);

export function isSystemNotice(text: string | null | undefined): boolean {
  return typeof text === "string" && !/[?？]/.test(text) && STRONG_AUTOMATED.test(text);
}
const PROMO_WORDS = new RegExp(
  [
    'מבצע', 'הנחה', 'הנחות', 'קופון', 'חינם', 'במתנה', 'בונוס', 'הזדמנות', 'לזמן מוגבל', 'מוגבל(?:ת)? בזמן', 'רק היום', 'הצטרפ(?:ו|י)? עכשיו', 'השקע(?:ה|ות)', 'תשוא(?:ה|ות)', 'מסחר', 'חשבון מסחר', 'קריפטו', 'פורקס', 'רווח(?:ים)? (?:של|מובטח)', 'הכנסה פסיבית',
    '\\bsale\\b', 'discount', 'coupon', '\\bpromo', '\\bfree\\b', '\\bbonus\\b', 'limited time', 'offer ends', 'exclusive offer', 'special offer', 'act now', 'join now', '\\binvest(?:ment|ing)?\\b', '\\btrading\\b', '\\bforex\\b', '\\bcrypto', 'passive income', 'guaranteed (?:return|profit)', '\\broi\\b',
  ].join('|'),
  'iu',
);
const MONEY_OR_PERCENT = /[$€£₪]\s?\d[\d,.]*|\d[\d,.]*\s?(?:[$€£₪]|ש"?ח|שקל|dollars?|usd|nis)|\d+(?:[.,]\d+)?\s?%|\b\d+\s?[kK]\b/u;

export function isMarketingOffer(text: string | null | undefined): boolean {
  if (typeof text !== "string" || !PROMO_WORDS.test(text)) return false;
  return MONEY_OR_PERCENT.test(text) || /https?:\/\/|(?:^|\s)www\.|wa\.me\/|bit\.ly\//i.test(text);
}
const AUTOMATED_NAME = /\b(?:test(?:ing)?|bot|no[- ]?reply|alerts?|notifications?|reports?|system)\b|בדיקות|בוט\b/iu;

export function looksAutomated(text: string | null | undefined): boolean {
  return typeof text === "string" && (URL_ONLY.test(text) || AUTOMATED_TEXT.test(text));
}

const opening = (text: string | null): string | null => {
  const words = (text ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  return words.length >= 4 ? words.slice(0, 3).join(" ") : null;
};

export function readOfMessages(messages: readonly unknown[]): InboxChatRead {
  const rows = messages
    .flatMap((m) => {
      if (!m || typeof m !== "object") return [];
      const r = m as { fromMe?: unknown; timestamp?: unknown; text?: unknown; type?: unknown };
      if (typeof r.fromMe !== "boolean" || typeof r.timestamp !== "string" || !Number.isFinite(new Date(r.timestamp).getTime())) return [];
      const text = typeof r.text === "string" && r.text.trim() ? r.text : typeof r.type === "string" && r.type !== "chat" ? `[${r.type}]` : null;
      return [{ fromMe: r.fromMe, at: r.timestamp, text }];
    })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const their = rows.find((r) => !r.fromMe);
  const run = rows.slice(0, INBOX_AUTOMATED_RUN);
  const openings = new Map<string, number>();
  for (const r of run) {
    const o = opening(r.text);
    if (o) openings.set(o, (openings.get(o) ?? 0) + 1);
  }
  const automated = run.filter((r) => looksAutomated(r.text) || (openings.get(opening(r.text) ?? "") ?? 0) >= INBOX_AUTOMATED_MIN).length;
  const automatedRun = run.length > 0 && run.every((r) => !r.fromMe) && automated >= Math.min(INBOX_AUTOMATED_MIN, run.length);
  return { lastFromMe: rows[0]?.fromMe ?? null, their: their ? { at: their.at, text: their.text } : null, ownerWrote: rows.some((r) => r.fromMe), automatedRun };
}

export interface InboxWindow {
  since: Date;
  todaySince: Date;
  today: string;
  yesterday: string;
  includesYesterday: boolean;
  days: number | null;
  todayOnly: boolean;
}

const local = (at: Date, tz: string) => buildCurrentDateTime(at, tz);

function localMidnight(at: Date, tz: string): Date {
  const t = local(at, tz);
  const guess = new Date(`${t.local_date}T00:00:00${t.local_iso.slice(19)}`);
  const g = local(guess, tz);
  return g.local_date === t.local_date && g.local_iso.slice(11, 19) === "00:00:00" ? guess : new Date(`${t.local_date}T00:00:00${g.local_iso.slice(19)}`);
}

export function inboxWindow(mode: InboxFor, now: Date, tz: string, days: number = INBOX_DEFAULT_DAYS, todayOnly = false): InboxWindow {
  const midnight = localMidnight(now, tz);
  const previousMidnight = localMidnight(new Date(midnight.getTime() - 12 * 3_600_000), tz);
  const includesYesterday = Number(local(now, tz).local_iso.slice(11, 13)) < INBOX_LATE_NIGHT_HOUR;
  const todaySince = includesYesterday ? previousMidnight : midnight;
  const span = Math.min(Math.max(1, Math.trunc(days)), INBOX_MAX_DAYS);
  const today = mode === "today" || todayOnly;
  return {
    since: today ? todaySince : new Date(now.getTime() - span * 86_400_000),
    todaySince,
    today: local(now, tz).local_date,
    yesterday: local(previousMidnight, tz).local_date,
    includesYesterday,
    days: mode === "waiting" && !today ? span : null,
    todayOnly: mode === "waiting" && today,
  };
}

const ACK_WORDS: ReadonlySet<string> = new Set([
  "תודה", "רבה", "תודות", "תנקס", "אחי", "אוקיי", "אוקי", "אוקיו", "אוקי", "בסדר", "גמור", "סבבה", "מעולה", "מצוין", "מצויין", "אחלה", "יופי", "סגור", "סגרנו", "סגורים", "קיבלתי", "טוב", "יום", "ערב", "לילה", "שבוע", "ביי", "להתראות", "בכיף", "בשמחה", "מושלם", "נהדר",
  "כן", "לא", "ברור", "בטח", "נכון", "מסכים", "מסכימה", "הבנתי", "אין", "בעיה", "בעד", "יאללה", "מדהים", "וואלה", "אמן", "חחח", "חח",
  "thanks", "thank", "you", "thx", "tnx", "ty", "ok", "okay", "k", "great", "perfect", "cool", "nice", "got", "it", "noted", "bye", "goodbye", "good", "night", "cheers", "a", "lot", "very", "much", "sure", "np",
  "yes", "yep", "yeah", "no", "nope", "done", "deal", "closed", "agreed", "fine", "right", "understood", "lol", "haha",
  "obrigado", "obrigada", "gracias", "merci", "valeu", "sim", "si",
]);
const CLOSER_OPENERS: ReadonlySet<string> = new Set(["סבבה", "אוקיי", "אוקי", "בסדר", "סגור", "סגרנו", "מעולה", "אחלה", "יופי", "ok", "okay", "great", "perfect", "cool", "deal", "done"]);
const ASKING = /(?:^|\s)(?:מתי|איפה|למה|איך|מה|כמה|האם|אפשר|מי|תוכל|תוכלי|יכול|יכולה|תתקשר|תתקשרי|תקשר|תחזור|תחזרי|תשלח|תשלחי|when|where|why|how|what|who|can|could|please|call)(?:\s|$)/u;
const EMPTY_MEDIA = /^\s*\[(?:sticker|reaction|gif)\]\s*$/i;

const PLEASANTRY = new RegExp(
  [
    'שמח(?:ה|ים)? לשמוע', 'שמח(?:ה)? (?:שעזרתי|לעזור)', 'תהנ(?:ה|י|ו)', 'תיהנ(?:ה|י|ו)', 'בהצלחה', 'בשמחה', 'בכיף', 'על לא דבר', 'אין בעד מה', 'שיהיה (?:בהצלחה|לך|לכם)', 'רפואה שלמה', 'מזל טוב', 'שבת שלום', 'סופ"?ש נעים', 'חג שמח', 'המשך יום (?:טוב|נעים)', 'יום (?:טוב|נעים) לך', 'ערב (?:טוב|נעים) לך', 'לילה טוב',
    'glad to hear', 'happy to help', 'good luck', '\\benjoy\\b', "you(?:'|’)?re welcome", 'no problem', 'have a (?:nice|great|good) (?:day|evening|weekend|one)', 'congrat', 'take care', 'good night',
  ].join('|'),
  'iu',
);
const PLEASANTRY_MAX_WORDS = 8;
const GREETING_WORDS: ReadonlySet<string> = new Set(["היי", "הי", "שלום", "אהלן", "הלו", "בוקר", "צהריים", "צהרים", "ערב", "טוב", "טובים", "hi", "hey", "hello", "hola", "ola", "olá", "good", "morning", "afternoon", "evening", "bom", "dia", "boa", "tarde", "buenos", "dias", "días"]);
const THANKS = /(?:^|\s)(?:תודה|תודות|תנקס|thanks|thank|thx|tnx|ty|obrigad[oa]|gracias|merci)(?:\s|$)/u;
const THANKS_MAX_WORDS = 4;

const known = (word: string, words: ReadonlySet<string>): boolean => words.has(word) || words.has(word.replace(/(.)\1+$/u, "$1"));

export function isQuestion(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  return /[?？]/.test(text) || ASKING.test(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " "));
}

export function isBareAck(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  if (EMPTY_MEDIA.test(text)) return true;
  if (/^\s*\[[a-z_]+\]\s*$/i.test(text)) return false;
  if (isQuestion(text)) return false;
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return text.trim() !== "";
  if (words.length <= 4 && words.every((w) => known(w, ACK_WORDS))) return true;
  if (words.length === 1 && /^\p{L}$/u.test(words[0] ?? "")) return true;
  if (words.length <= PLEASANTRY_MAX_WORDS && PLEASANTRY.test(text)) return true;
  if (words.length <= 3 && words.every((w) => known(w, GREETING_WORDS))) return true;
  if (words.length <= THANKS_MAX_WORDS && THANKS.test(words.join(" "))) return true;
  return words.length <= 3 && known(words[0] ?? "", CLOSER_OPENERS);
}

const PHONE_LIKE = /^[\s+\d()\-.\u2066\u2069\u202a\u202c\u200e\u200f]+$/u;
export function isSavedName(name: string | null | undefined): boolean {
  return typeof name === "string" && name.trim() !== "" && !PHONE_LIKE.test(name);
}

const LINK = /https?:\/\/|(?:^|\s)www\.|wa\.me\/|bit\.ly\//i;
const OPT_OUT = /להסרה|הסר(?:ה)?\s|הסירו|להפסקת|לביטול הרישום|unsubscribe|opt[\s-]?out|reply stop|stop to (?:end|unsubscribe)|השב(?:\/י)? הסר/iu;

export function isBroadcast(row: { name: string | null; text: string | null; ownerWrote?: boolean; automatedRun?: boolean }): boolean {
  const text = row.text ?? "";
  if (OPT_OUT.test(`${text} `) || row.automatedRun === true || isSystemNotice(text) || isMarketingOffer(text)) return true;
  if (isSavedName(row.name)) return false;
  return LINK.test(text) || row.ownerWrote === false;
}

const MEDIA_KINDS: Readonly<Record<string, string>> = {
  ptt: 'voice_note', audio: 'audio', image: 'photo', video: 'video', gif: 'gif', document: 'file', sticker: 'sticker',
  location: 'location', vcard: 'contact_card', multi_vcard: 'contact_card', poll_creation: 'poll', reaction: 'reaction',
};
const MEDIA_WORDS: Readonly<Record<string, string>> = {
  voice_note: 'voice note', audio: 'audio file', photo: 'photo', video: 'video', gif: 'GIF', file: 'file', sticker: 'sticker',
  location: 'location', contact_card: 'contact card', poll: 'poll', reaction: 'reaction', media: 'media message',
};

export function mediaKindOf(text: string | null | undefined): string | null {
  const m = typeof text === 'string' ? /^\s*\[([a-z_]+)\]\s*$/i.exec(text) : null;
  return m ? MEDIA_KINDS[(m[1] ?? "").toLowerCase()] ?? 'media' : null;
}

export interface InboxRow {
  chat_id: string;
  name: string | null;
  kind: string;
  at: string;
  date: string;
  time: string;
  weekday: string;
  last_from: "them" | "owner" | "unknown";
  unread: number;
  preview: string | null;
  media: string | null;
  waiting_for_owner: boolean;
  wrote_today: boolean | null;
  saved: boolean;
  reason: "question" | "unread" | "media" | "last_inbound" | "broadcast";
}

export interface InboxResult {
  for: InboxFor;
  timezone: string;
  now_local: string;
  window: { since_local: string; days: number | null; today_only: boolean; today: string; yesterday: string | null };
  total: number;
  listed: number;
  more: number;
  other: number;
  scanned: number;
  scan_truncated: boolean;
  unverified: number;
  unopened?: number;
  page_truncated?: boolean;
  label?: InboxLabelInfo;
  rows: InboxRow[];
}

export interface InboxLabelInfo {
  asked: string;
  matched: string[];
  applied: boolean;
  available?: string[];
  reason?: "not_found" | "no_labels" | "unsupported";
  checked?: number;
  unchecked?: number;
}

const oneLine = (text: string | null | undefined): string | null => {
  const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return t ? (t.length > PREVIEW_CHARS ? `${t.slice(0, PREVIEW_CHARS - 1)}…` : t) : null;
};

const ms = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : NaN);

export interface InboxSelectOptions {
  mode: InboxFor;
  window: InboxWindow;
  tz: string;
  now: Date;
  includeGroups?: boolean;
  exclude?: readonly string[];
  limit?: number;
  includeOther?: boolean;
  scanTruncated?: boolean;
}

export function inboxCandidates(chats: readonly InboxChat[], opts: Pick<InboxSelectOptions, "window" | "includeGroups" | "exclude">): InboxChat[] {
  const since = opts.window.since.getTime();
  const excluded = new Set(opts.exclude ?? []);
  const seen = new Set<string>();
  return chats
    .filter((c) => {
      if (!c || typeof c.chatId !== "string" || seen.has(c.chatId) || excluded.has(c.chatId)) return false;
      seen.add(c.chatId);
      const kind = c.chatType ?? (c.chatId.endsWith("@g.us") ? "group" : c.chatId.endsWith("@newsletter") ? "newsletter" : "contact");
      if (kind !== "contact" && !(kind === "group" && opts.includeGroups)) return false;
      if (c.archived === true || c.muted === true) return false;
      const at = ms(c.lastMessageAt);
      return Number.isFinite(at) && at >= since;
    })
    .sort((a, b) => ms(b.lastMessageAt) - ms(a.lastMessageAt));
}

export function inboxChatsToRead(candidates: readonly InboxChat[], mode: InboxFor): string[] {
  const noPreview = candidates.filter((c) => typeof c.lastMessageFromMe !== "boolean").map((c) => c.chatId);
  const answered = mode === "today" ? candidates.filter((c) => c.lastMessageFromMe === true).map((c) => c.chatId) : [];
  const unsaved =
    mode === "waiting"
      ? candidates.filter((c) => c.lastMessageFromMe === false && !isSavedName(c.name) && !isBareAck(c.lastMessageText) && !isBroadcast({ name: c.name ?? null, text: c.lastMessageText ?? null })).map((c) => c.chatId)
      : [];
  const systems = mode === "waiting" ? candidates.filter((c) => c.lastMessageFromMe === false && !isSystemNotice(c.lastMessageText) && (looksAutomated(c.lastMessageText) || AUTOMATED_NAME.test(c.name ?? ""))).map((c) => c.chatId) : [];
  return [...new Set([...noPreview, ...answered, ...systems, ...unsaved])].slice(0, INBOX_MAX_CHAT_READS);
}

const rankOf = (row: InboxRow): number => (!row.saved ? 3 : row.reason === "last_inbound" || row.reason === "media" ? 2 : 1);

const isMediaOnly = (text: string | null): boolean => text === null || text.trim() === "" || (/^\s*\[[a-z_]+\]\s*$/i.test(text) && !EMPTY_MEDIA.test(text));

export function selectInbox(candidates: readonly InboxChat[], reads: ReadonlyMap<string, InboxChatRead>, opts: InboxSelectOptions): InboxResult {
  const { mode, window, tz } = opts;
  const todaySince = window.todaySince.getTime();
  let unverified = 0;
  const rows: InboxRow[] = [];
  const others: InboxRow[] = [];
  for (const c of candidates) {
    const opened = reads.get(c.chatId);
    const fromMe = typeof c.lastMessageFromMe === "boolean" ? c.lastMessageFromMe : opened?.lastFromMe ?? null;
    const lastFrom: InboxRow["last_from"] = fromMe === true ? "owner" : fromMe === false ? "them" : "unknown";
    const unread = typeof c.unreadCount === "number" && c.unreadCount > 0 ? c.unreadCount : 0;
    const theirs = c.lastMessageFromMe === false ? { at: c.lastMessageAt ?? "", text: c.lastMessageText ?? null } : opened?.their ?? null;
    const about = theirs ?? { at: c.lastMessageAt ?? "", text: c.lastMessageText ?? null };
    const media = mediaKindOf(about.text);
    const preview = media ? MEDIA_WORDS[media] ?? MEDIA_WORDS.media ?? null : oneLine(about.text);
    const unreadable = lastFrom === "unknown" && isSavedName(c.name);
    const waiting = lastFrom !== "owner" ? (lastFrom === "them" || unreadable || unread > 0 || c.markedUnread === true) && !isBareAck(about.text) : unread > 0 || c.markedUnread === true;
    let wroteToday: boolean | null;
    if (theirs) wroteToday = ms(theirs.at) >= todaySince;
    else if (ms(c.lastMessageAt) < todaySince) wroteToday = false;
    else if (opened) wroteToday = false;
    else wroteToday = null;
    if (mode === "today" && wroteToday === null) unverified++;
    if (mode === "waiting" ? !waiting : wroteToday !== true) continue;
    const t = local(new Date(about.at), tz);
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : null;
    const broadcast = isBroadcast({ name, text: about.text, ...(opened ? { ownerWrote: opened.ownerWrote, automatedRun: opened.automatedRun } : {}) });
    (broadcast && mode === "waiting" ? others : rows).push({
      chat_id: c.chatId,
      name,
      kind: c.chatType ?? "contact",
      at: t.local_iso,
      date: t.local_date,
      time: t.local_iso.slice(11, 16),
      weekday: t.weekday,
      last_from: lastFrom,
      unread,
      preview,
      media,
      waiting_for_owner: waiting && !broadcast,
      wrote_today: wroteToday,
      saved: isSavedName(name),
      reason: broadcast ? "broadcast" : isQuestion(about.text) ? "question" : unread > 0 || c.markedUnread === true ? "unread" : isMediaOnly(about.text) ? "media" : "last_inbound",
    });
  }
  const newestFirst = (a: InboxRow, b: InboxRow) => new Date(b.at).getTime() - new Date(a.at).getTime();
  rows.sort((a, b) => (mode === "waiting" ? rankOf(a) - rankOf(b) : 0) || newestFirst(a, b));
  others.sort(newestFirst);
  const limit = Math.min(Math.max(1, Math.trunc(opts.limit ?? INBOX_DEFAULT_LIMIT)), INBOX_MAX_LIMIT);
  const kept = rows.slice(0, limit).sort(newestFirst);
  return {
    for: mode,
    timezone: tz,
    now_local: local(opts.now, tz).local_iso,
    window: { since_local: local(window.since, tz).local_iso, days: window.days, today_only: window.todayOnly, today: window.today, yesterday: (mode === "today" || window.todayOnly) && window.includesYesterday ? window.yesterday : null },
    total: rows.length,
    listed: kept.length,
    more: rows.length - kept.length,
    other: others.length,
    scanned: candidates.length,
    scan_truncated: opts.scanTruncated === true,
    unverified,
    rows: opts.includeOther ? [...kept, ...others] : kept,
  };
}
