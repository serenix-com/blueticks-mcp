/**
 * The `chats` `inbox` action: who is waiting for the account owner's reply, or who wrote to them today, decided
 * here from ONE chat-list read, never by the model. A model asked to pick the chats itself dropped people between two
 * runs over the same chats and leaned on its earlier answer; with this it only words the rows it is given.
 *
 * Everything in this file is pure (the reads are the action's, tools/chats.ts): the window, the flags, the order.
 */
import { buildCurrentDateTime } from "./utils";

export type InboxFor = "waiting" | "today";

/** The days of "waiting" when the caller gives none, and the most it can ask for. */
export const INBOX_DEFAULT_DAYS = 7;
export const INBOX_MAX_DAYS = 30;
/**
 * Rows listed when the caller gives no limit, and the most it can ask for. Rows are ranked before the cut (people
 * with a question or unread messages first), so the default never cuts a real open question in favour of noise.
 */
export const INBOX_DEFAULT_LIMIT = 20;
export const INBOX_MAX_LIMIT = 100;
/** Before this local hour the owner has not slept yet: "today" also covers the day that just ended. */
export const INBOX_LATE_NIGHT_HOUR = 5;
/**
 * The most per-chat reads one call makes on top of the list (a missing preview, an answered chat in "today"; in
 * "waiting" a chat that looks automated, and an unsaved number).
 */
export const INBOX_MAX_CHAT_READS = 16;
/** A chat is a system's when its newest messages are all the other side's and this many of them look automated. */
export const INBOX_AUTOMATED_RUN = 5;
export const INBOX_AUTOMATED_MIN = 3;
const PREVIEW_CHARS = 160;

/** One chat as the chat list returns it (v1 `Chat`, with the last-message preview). */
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

/** The newest message from the other side that a per-chat read found (tools/chats.ts). */
export interface TheirLastMessage {
  at: string;
  text: string | null;
}

/** What opening one chat told: who sent its last message, and the other side's newest message inside the window (null: none). */
export interface InboxChatRead {
  lastFromMe: boolean | null;
  their: TheirLastMessage | null;
  /** The owner wrote at least one of the messages read: a chat they take part in, not a broadcast at them. */
  ownerWrote: boolean;
  /**
   * The chat's newest {@link INBOX_AUTOMATED_RUN} messages are all the other side's and at least
   * {@link INBOX_AUTOMATED_MIN} of them look automated (a login / code / report / test notice, a link alone, or the
   * same opening words again and again): a system writes here, not a person. Never true only because the owner did
   * not answer.
   */
  automatedRun: boolean;
}

/**
 * What a system writes (he + en): sign-in and security notices, codes, reports and digests, test messages, sign-up
 * and referral notices, delivery and payment notices. One such message proves nothing; see {@link InboxChatRead.automatedRun}.
 */
const AUTOMATED_TEXT = new RegExp(
  [
    'התחברות', 'פרטי (?:ה)?התחברות', 'כניסה חדשה', 'קוד (?:ה)?אימות', 'קוד חד[- ]פעמי', 'סיסמ[הא]', 'אבטחה', 'דו"?ח (?:יומי|שבועי|חודשי|גרפים)', 'סיכום (?:יומי|שבועי)', 'הודעת בדיקה', 'בדיקה אוטומטית', 'נרשם דרך', 'נרשמ[הו]? דרך', 'הצטרף דרך', 'התראה אוטומטית', 'הודעה אוטומטית', 'אל תשיב', 'המשלוח שלך', 'ההזמנה שלך', 'התשלום התקבל',
    'log ?in', 'logged in', 'sign[- ]?in', 'signed in', 'credentials', 'verification', 'verify', 'one[- ]time', '\\botp\\b', 'passcode', 'password', 'security (?:alert|code|notice)', '(?:daily|weekly|monthly) (?:report|summary|digest|graphs?|stats)', '\\breport\\b', '\\bdigest\\b', 'test message', '\\btest(?:ing)?\\b', 'signed up', 'registered (?:through|via|using)', 'referral', 'automated message', 'do not reply', 'no[- ]?reply', 'your order', 'your delivery', 'payment received',
  ].join('|'),
  'iu',
);
const URL_ONLY = /^\s*(?:https?:\/\/|www\.)\S+\s*$/i;

/**
 * Phrases only a system writes (he + en), specific enough that ONE message decides: a sign-in or security notice, a
 * verification or one-time code, an onboarding notice ("you're next up", "still on the waitlist", "… is set up"), a
 * daily or weekly report header, a delivery or tracking update, "do not reply". Never a single common word: "login",
 * "report" or "code" alone are things people say.
 */
const STRONG_AUTOMATED = new RegExp(
  [
    // sign-in / security
    'new (?:sign[- ]?in|log[- ]?in|device)', '(?:sign[- ]?in|log[- ]?in) (?:attempt|alert|notification|details (?:were|have been) sent|from a new)', 'signed in (?:to|from) ', 'security (?:alert|notice|notification)', 'unusual (?:activity|sign[- ]?in)', 'password (?:was|has been) (?:changed|reset)', 'reset your password',
    'התחברות חדשה', 'כניסה חדשה לחשבון', 'פרטי ההתחברות (?:שלך )?נשלחו', 'התראת אבטחה', 'הסיסמה (?:שלך )?(?:שונתה|אופסה)',
    // codes
    '(?:verification|sign[- ]?in|log[- ]?in|security|confirmation|one[- ]time|otp|access) (?:code|pin|password)\\b[^?]{0,40}\\d{4,8}', '\\bcode is:? ?\\d{4,8}', '\\bis your [^.?]{0,40}(?:code|otp|pin)\\b', '\\botp\\b[^?]{0,20}\\d{4,8}',
    'קוד (?:ה)?(?:אימות|כניסה|אישור|חד[- ]פעמי)[^?]{0,30}\\d{4,8}', 'הקוד שלך[^?]{0,20}\\d{4,8}',
    // onboarding / waitlist / referral
    "you(?:'|’)?re next up", "you(?:'|’)?re (?:still )?on the wait ?list", 'is (?:now )?set up\\b', "i(?:'|’)?ll text you here", 'just signed up (?:through|via|using|with) your (?:link|code|referral)', 'joined (?:through|via|using) your (?:link|referral)', 'welcome to [^.?!]{1,30}[.!]? (?:your account|you(?:\'|’)?re (?:all set|in))',
    'נרשמ?[הו]? דרך הקישור שלך', 'הצטרפ?[הו]? דרך הקישור שלך', 'אתה (?:עדיין )?ברשימת ההמתנה',
    // reports / digests
    '^\\W*(?:your )?(?:daily|weekly|monthly) (?:report|summary|digest|graphs?|stats|statistics|update)\\b', '^\\W*דו"?ח (?:גרפים )?(?:יומי|שבועי|חודשי)', '^\\W*דו"?ח גרפים', '^\\W*סיכום (?:יומי|שבועי|חודשי)',
    // delivery / tracking
    'your (?:order|package|parcel|delivery|shipment) (?:has|is|was|will be) (?:been )?(?:shipped|delivered|out for delivery|on its way|dispatched|ready)', 'tracking (?:number|code|link)', 'out for delivery',
    'החבילה שלך (?:נמסרה|בדרך|יצאה|ממתינה)', 'המשלוח שלך (?:נמסר|בדרך|יצא|ממתין)', 'מספר מעקב',
    // do not reply
    'do not reply', "don(?:'|’)?t reply to this", 'this is an automated', 'automated message', 'אין להשיב להודעה', 'הודעה אוטומטית', 'נא לא להשיב',
    // a support desk closing or logging a conversation (N8: "the conversation was closed automatically")
    '(?:conversation|chat|ticket|case|request) (?:has been|was|is now) (?:closed|resolved|received|opened)', '\\bticket (?:#|no\\.?|number)\\s*\\d', 'your (?:ticket|case|request) (?:number|#)',
    '(?:ה)?שיחה (?:שלך )?(?:נסגרה|תיסגר)', '(?:ה)?פנייה (?:שלך )?(?:נסגרה|התקבלה|נפתחה|טופלה)', 'מספר (?:ה)?(?:פנייה|קריאה)', 'נסגרה אוטומטית', 'נציג(?:ה)? (?:יחזור|תחזור|יחזרו) אליך',
  ].join('|'),
  'imu',
);

/**
 * The message alone says a system wrote it (pure): one of the strong phrases above, and no question in it. A person
 * asking about such a thing ("did you get the login code I sent?") is a person.
 */
export function isSystemNotice(text: string | null | undefined): boolean {
  return typeof text === "string" && !/[?？]/.test(text) && STRONG_AUTOMATED.test(text);
}
/**
 * Words an ad or a marketing / investment offer uses (he + en). Never decides alone: see {@link isMarketingOffer}.
 */
const PROMO_WORDS = new RegExp(
  [
    'מבצע', 'הנחה', 'הנחות', 'קופון', 'חינם', 'במתנה', 'בונוס', 'הזדמנות', 'לזמן מוגבל', 'מוגבל(?:ת)? בזמן', 'רק היום', 'הצטרפ(?:ו|י)? עכשיו', 'השקע(?:ה|ות)', 'תשוא(?:ה|ות)', 'מסחר', 'חשבון מסחר', 'קריפטו', 'פורקס', 'רווח(?:ים)? (?:של|מובטח)', 'הכנסה פסיבית',
    '\\bsale\\b', 'discount', 'coupon', '\\bpromo', '\\bfree\\b', '\\bbonus\\b', 'limited time', 'offer ends', 'exclusive offer', 'special offer', 'act now', 'join now', '\\binvest(?:ment|ing)?\\b', '\\btrading\\b', '\\bforex\\b', '\\bcrypto', 'passive income', 'guaranteed (?:return|profit)', '\\broi\\b',
  ].join('|'),
  'iu',
);
/** A sum of money or a percentage, as an offer states it ("$100,000", "100,000$", "₪500", "50%", "100K"). */
const MONEY_OR_PERCENT = /[$€£₪]\s?\d[\d,.]*|\d[\d,.]*\s?(?:[$€£₪]|ש"?ח|שקל|dollars?|usd|nis)|\d+(?:[.,]\d+)?\s?%|\b\d+\s?[kK]\b/u;

/**
 * An ad or a marketing / investment offer (pure): a promotional word together with a sum, a percentage or a link
 * ("הצעת מסחר בחשבון של 100,000$", "50% off today only: https://…"). A question in it does not make it a person's:
 * ads ask ("רוצה להצטרף?"). A person naming a price with no promotional word ("כמה זה 500 ש"ח?") is a person.
 */
export function isMarketingOffer(text: string | null | undefined): boolean {
  if (typeof text !== "string" || !PROMO_WORDS.test(text)) return false;
  return MONEY_OR_PERCENT.test(text) || /https?:\/\/|(?:^|\s)www\.|wa\.me\/|bit\.ly\//i.test(text);
}
/** A chat name that says a system is on the other side. */
const AUTOMATED_NAME = /\b(?:test(?:ing)?|bot|no[- ]?reply|alerts?|notifications?|reports?|system)\b|בדיקות|בוט\b/iu;

/** One message that reads like a system's (pure). */
export function looksAutomated(text: string | null | undefined): boolean {
  return typeof text === "string" && (URL_ONLY.test(text) || AUTOMATED_TEXT.test(text));
}

/** The first three words of a message, for "the same opening again and again" (null: too short to be a template). */
const opening = (text: string | null): string | null => {
  const words = (text ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  return words.length >= 4 ? words.slice(0, 3).join(" ") : null;
};

/** The messages of one chat read (v1 `PublicMessage` rows, any order) as an {@link InboxChatRead} (pure). */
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
  // A chat with fewer messages than the minimum: every one of them must look automated.
  const automatedRun = run.length > 0 && run.every((r) => !r.fromMe) && automated >= Math.min(INBOX_AUTOMATED_MIN, run.length);
  return { lastFromMe: rows[0]?.fromMe ?? null, their: their ? { at: their.at, text: their.text } : null, ownerWrote: rows.some((r) => r.fromMe), automatedRun };
}

export interface InboxWindow {
  /** Chats whose last message is older than this are outside the question. */
  since: Date;
  /** The start of what counts as "today": local midnight, or the previous midnight late at night. */
  todaySince: Date;
  /** The owner's local date now, and the date before it. */
  today: string;
  yesterday: string;
  /** Late at night: "today" covers `yesterday` too. */
  includesYesterday: boolean;
  /** "waiting" only: how many days back (null with `todayOnly`). */
  days: number | null;
  /** "waiting" asked about today: the window starts where "today" starts, not `days` back. */
  todayOnly: boolean;
}

const local = (at: Date, tz: string) => buildCurrentDateTime(at, tz);

/** Local midnight of the day `at` falls on, in `tz` (the offset of that day's own midnight is used, so a clock change is right). */
function localMidnight(at: Date, tz: string): Date {
  const t = local(at, tz);
  const guess = new Date(`${t.local_date}T00:00:00${t.local_iso.slice(19)}`);
  const g = local(guess, tz);
  return g.local_date === t.local_date && g.local_iso.slice(11, 19) === "00:00:00" ? guess : new Date(`${t.local_date}T00:00:00${g.local_iso.slice(19)}`);
}

/**
 * The window of one question, on the owner's clock (pure). `todayOnly` ("who waits for my reply TODAY"): "waiting"
 * looks only at chats active since today began (the same start as "today"), never `days` back.
 */
export function inboxWindow(mode: InboxFor, now: Date, tz: string, days: number = INBOX_DEFAULT_DAYS, todayOnly = false): InboxWindow {
  const midnight = localMidnight(now, tz);
  // Noon of the previous local day is safely inside it whatever the clock did at midnight.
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

/**
 * Words that close a conversation and ask nothing, in the languages the owners write in. A small list on purpose:
 * add a word here when a closer is seen listed as "waiting".
 */
const ACK_WORDS: ReadonlySet<string> = new Set([
  "תודה", "רבה", "תודות", "תנקס", "אחי", "אוקיי", "אוקי", "אוקיו", "אוקי", "בסדר", "גמור", "סבבה", "מעולה", "מצוין", "מצויין", "אחלה", "יופי", "סגור", "סגרנו", "סגורים", "קיבלתי", "טוב", "יום", "ערב", "לילה", "שבוע", "ביי", "להתראות", "בכיף", "בשמחה", "מושלם", "נהדר",
  "כן", "לא", "ברור", "בטח", "נכון", "מסכים", "מסכימה", "הבנתי", "אין", "בעיה", "בעד", "יאללה", "מדהים", "וואלה", "אמן", "חחח", "חח",
  "thanks", "thank", "you", "thx", "tnx", "ty", "ok", "okay", "k", "great", "perfect", "cool", "nice", "got", "it", "noted", "bye", "goodbye", "good", "night", "cheers", "a", "lot", "very", "much", "sure", "np",
  "yes", "yep", "yeah", "no", "nope", "done", "deal", "closed", "agreed", "fine", "right", "understood", "lol", "haha",
  "obrigado", "obrigada", "gracias", "merci", "valeu", "sim", "si",
]);
/** A word that opens a short closing line which then adds a detail ("סבבה היא באה", "ok see you there"). */
const CLOSER_OPENERS: ReadonlySet<string> = new Set(["סבבה", "אוקיי", "אוקי", "בסדר", "סגור", "סגרנו", "מעולה", "אחלה", "יופי", "ok", "okay", "great", "perfect", "cool", "deal", "done"]);
/** A word that makes a short line a question even with no question mark. */
const ASKING = /(?:^|\s)(?:מתי|איפה|למה|איך|מה|כמה|האם|אפשר|מי|תוכל|תוכלי|יכול|יכולה|תתקשר|תתקשרי|תקשר|תחזור|תחזרי|תשלח|תשלחי|when|where|why|how|what|who|can|could|please|call)(?:\s|$)/u;
/** Media the preview shows as a placeholder that asks nothing by itself. */
const EMPTY_MEDIA = /^\s*\[(?:sticker|reaction|gif)\]\s*$/i;

/**
 * Closing pleasantries (he + en): a line that wishes well or says "glad" and asks nothing ("שמח לשמוע, תהנה!", "בהצלחה
 * מחר", "glad to hear, enjoy"). Only closers: a greeting that goes on ("hi, I'm free") is not
 * one, so it still waits.
 */
const PLEASANTRY = new RegExp(
  [
    'שמח(?:ה|ים)? לשמוע', 'שמח(?:ה)? (?:שעזרתי|לעזור)', 'תהנ(?:ה|י|ו)', 'תיהנ(?:ה|י|ו)', 'בהצלחה', 'בשמחה', 'בכיף', 'על לא דבר', 'אין בעד מה', 'שיהיה (?:בהצלחה|לך|לכם)', 'רפואה שלמה', 'מזל טוב', 'שבת שלום', 'סופ"?ש נעים', 'חג שמח', 'המשך יום (?:טוב|נעים)', 'יום (?:טוב|נעים) לך', 'ערב (?:טוב|נעים) לך', 'לילה טוב',
    'glad to hear', 'happy to help', 'good luck', '\\benjoy\\b', "you(?:'|’)?re welcome", 'no problem', 'have a (?:nice|great|good) (?:day|evening|weekend|one)', 'congrat', 'take care', 'good night',
  ].join('|'),
  'iu',
);
/** A pleasantry is short: past this many words a line says more than a goodbye. */
const PLEASANTRY_MAX_WORDS = 8;
/** The words a greeting is made of. A line made only of them ("בוקר טוב", "hi") says hello and asks nothing (cycle 6 P2). */
const GREETING_WORDS: ReadonlySet<string> = new Set(["היי", "הי", "שלום", "אהלן", "הלו", "בוקר", "צהריים", "צהרים", "ערב", "טוב", "טובים", "hi", "hey", "hello", "hola", "ola", "olá", "good", "morning", "afternoon", "evening", "bom", "dia", "boa", "tarde", "buenos", "dias", "días"]);
/** A thanks: a short line that carries one thanks whatever words sit around it ("מהעבודה תודה", "thanks from work"). */
const THANKS = /(?:^|\s)(?:תודה|תודות|תנקס|thanks|thank|thx|tnx|ty|obrigad[oa]|gracias|merci)(?:\s|$)/u;
/** A thanks with this many words or fewer is only a thanks; past it, the line says something more. */
const THANKS_MAX_WORDS = 4;

/** A word as the list knows it: a stretched ending ("סגרנוו", "okkk", "תודהה") counts as the word. */
const known = (word: string, words: ReadonlySet<string>): boolean => words.has(word) || words.has(word.replace(/(.)\1+$/u, "$1"));

/** The message asks something: a question mark, or a word that asks or requests (pure). */
export function isQuestion(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  return /[?？]/.test(text) || ASKING.test(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " "));
}

/**
 * A last message nobody is waiting for an answer to (pure): a thanks, a yes / ok / "closed", a goodbye, emoji or a
 * sticker; or a short line that opens with such a closer and adds a detail ("סבבה היא באה"); a closing pleasantry of
 * at most {@link PLEASANTRY_MAX_WORDS} words ("שמח לשמוע, תהנה!"); a lone letter ("H", "k"). Never a message that asks
 * something. A greeting alone ("בוקר טוב") or a thanks of at most four words ("תודה על הכל") asks nothing either (cycle 6 P2).
 * Conservative: anything else (a greeting that goes on, two real words, a statement) still waits.
 */
export function isBareAck(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  if (EMPTY_MEDIA.test(text)) return true;
  // Any other media placeholder ("[ptt]", "[image]") is a message with content the preview cannot show.
  if (/^\s*\[[a-z_]+\]\s*$/i.test(text)) return false;
  if (isQuestion(text)) return false;
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return text.trim() !== ""; // emoji only
  if (words.length <= 4 && words.every((w) => known(w, ACK_WORDS))) return true;
  // A lone letter (a typo, a stray key): nothing to answer. A lone number ("3") may be an answer the owner asked for.
  if (words.length === 1 && /^\p{L}$/u.test(words[0] ?? "")) return true;
  if (words.length <= PLEASANTRY_MAX_WORDS && PLEASANTRY.test(text)) return true;
  // A greeting alone, or a short thanks: nothing in it waits for an answer (a greeting that goes on, still waits).
  if (words.length <= 3 && words.every((w) => known(w, GREETING_WORDS))) return true;
  if (words.length <= THANKS_MAX_WORDS && THANKS.test(words.join(" "))) return true;
  return words.length <= 3 && known(words[0] ?? "", CLOSER_OPENERS);
}

/** A chat name that is only a phone number: the sender is not a saved contact. */
const PHONE_LIKE = /^[\s+\d()\-.\u2066\u2069\u202a\u202c\u200e\u200f]+$/u;
export function isSavedName(name: string | null | undefined): boolean {
  return typeof name === "string" && name.trim() !== "" && !PHONE_LIKE.test(name);
}

const LINK = /https?:\/\/|(?:^|\s)www\.|wa\.me\/|bit\.ly\//i;
/** How a broadcast tells its readers to get off the list. */
const OPT_OUT = /להסרה|הסר(?:ה)?\s|הסירו|להפסקת|לביטול הרישום|unsubscribe|opt[\s-]?out|reply stop|stop to (?:end|unsubscribe)|השב(?:\/י)? הסר/iu;

/**
 * A message sent AT the owner, not to them (pure): it tells how to get off a list, whoever sent it; or the message
 * itself is a system's notice ({@link isSystemNotice}) or an ad / offer ({@link isMarketingOffer}), whatever the
 * history and whoever the contact (a business saved by name sends ads too); or the chat's
 * newest messages are a system's ({@link InboxChatRead.automatedRun}), whoever it is saved as; or it comes from a
 * number that is not a saved contact and carries a link, or sits in a chat the owner never wrote in.
 */
export function isBroadcast(row: { name: string | null; text: string | null; ownerWrote?: boolean; automatedRun?: boolean }): boolean {
  const text = row.text ?? "";
  if (OPT_OUT.test(`${text} `) || row.automatedRun === true || isSystemNotice(text) || isMarketingOffer(text)) return true;
  if (isSavedName(row.name)) return false;
  return LINK.test(text) || row.ownerWrote === false;
}

/**
 * What a media message is, from the engine's placeholder ("[ptt]", "[image]"): a kind the row carries and words the
 * preview shows instead of the token, so no internal token ever reaches the owner (cycle 3 P4: "[ptt]" was shown).
 */
const MEDIA_KINDS: Readonly<Record<string, string>> = {
  ptt: 'voice_note', audio: 'audio', image: 'photo', video: 'video', gif: 'gif', document: 'file', sticker: 'sticker',
  location: 'location', vcard: 'contact_card', multi_vcard: 'contact_card', poll_creation: 'poll', reaction: 'reaction',
};
const MEDIA_WORDS: Readonly<Record<string, string>> = {
  voice_note: 'voice note', audio: 'audio file', photo: 'photo', video: 'video', gif: 'GIF', file: 'file', sticker: 'sticker',
  location: 'location', contact_card: 'contact card', poll: 'poll', reaction: 'reaction', media: 'media message',
};

/** The media kind of a message that is only a placeholder ("[ptt]" → "voice_note"; an unknown one → "media"), else null (pure). */
export function mediaKindOf(text: string | null | undefined): string | null {
  const m = typeof text === 'string' ? /^\s*\[([a-z_]+)\]\s*$/i.exec(text) : null;
  return m ? MEDIA_KINDS[(m[1] ?? "").toLowerCase()] ?? 'media' : null;
}

export interface InboxRow {
  chat_id: string;
  name: string | null;
  kind: string;
  /** The message this row is about, on the owner's clock: the chat's last message, or (an answered chat in "today") their last one. */
  at: string;
  date: string;
  time: string;
  weekday: string;
  /** Who sent the chat's LAST message. */
  last_from: "them" | "owner" | "unknown";
  unread: number;
  /**
   * One line of the message this row is about; null when the engine gave none. A media message with no text is said in
   * words ("voice note", "photo"), never as the engine's placeholder token.
   */
  preview: string | null;
  /** The message is media with no text: its kind (voice_note, photo, video, file, sticker…); null for a text message. */
  media: string | null;
  waiting_for_owner: boolean;
  /** They wrote inside the "today" window. null: the chat's last message is the owner's and it was not checked. */
  wrote_today: boolean | null;
  /** The sender is a saved contact (the chat has a name that is not just its number). */
  saved: boolean;
  /**
   * Why the row is there, for the wording: `question` (their message asks or requests something), `unread` (the owner
   * has not opened it), `media` (they sent a photo, a file or a voice note with no text), `last_inbound` (they wrote
   * last), `broadcast` (an `other` row, only with include_other).
   */
  reason: "question" | "unread" | "media" | "last_inbound" | "broadcast";
}

export interface InboxResult {
  for: InboxFor;
  timezone: string;
  now_local: string;
  /** today_only: a "waiting" question about today (days is then null; the answer says "today", not a number of days). */
  window: { since_local: string; days: number | null; today_only: boolean; today: string; yesterday: string | null };
  /** People who answer the question (broadcasts not counted). Always `listed + more`. */
  total: number;
  /** How many of them are in `rows`. */
  listed: number;
  /** How many of them are not (over `limit`). */
  more: number;
  /** "waiting" only: broadcast / marketing chats that would otherwise be rows. Counted, listed only with include_other. */
  other: number;
  /** Chats active in the window that were looked at. */
  scanned: number;
  /** The list did not reach the start of the window: older chats may be missing. */
  scan_truncated: boolean;
  /** "today" only: answered chats that were not opened (over the read cap, or the read failed), so not counted. */
  unverified: number;
  /** Chats that needed opening but were not (the read failed, or missed the read deadline): their rows are as the list showed them. Absent when 0. */
  unopened?: number;
  /** More chats were active in the window than one call lists (INBOX_MAX_LIST_PAGES pages): older ones were not looked at. Absent when false. */
  page_truncated?: boolean;
  /** Only with `label`: what the label matched and whether the rows are filtered by it. */
  label?: InboxLabelInfo;
  rows: InboxRow[];
}

/** The `label` block of an inbox answer with a label. */
export interface InboxLabelInfo {
  /** What the caller asked for. */
  asked: string;
  /** The account's labels it matched (names). Empty: no such label (see `available`). */
  matched: string[];
  /** false: nothing was filtered, because the label was not found or this connection cannot read labels. */
  applied: boolean;
  /** No match: the account's label names, to ask the owner which one. */
  available?: string[];
  /** Why it was not applied. */
  reason?: "not_found" | "no_labels" | "unsupported";
  /** Chats whose labels were read. */
  checked?: number;
  /** Chats whose labels could not be read in time (left out). */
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
  /** Chats never listed (the chat with the assistant itself). */
  exclude?: readonly string[];
  limit?: number;
  /** List the `other` (broadcast) rows too, after the people. */
  includeOther?: boolean;
  scanTruncated?: boolean;
}

/** The chats of the list that are inside the question at all: in the window, not archived, not muted, a person (or a group when asked). Newest first. */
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

/** Which candidates one call opens, most useful first, at most {@link INBOX_MAX_CHAT_READS}: a chat with no preview, then (in "today") a chat the owner answered. */
export function inboxChatsToRead(candidates: readonly InboxChat[], mode: InboxFor): string[] {
  const noPreview = candidates.filter((c) => typeof c.lastMessageFromMe !== "boolean").map((c) => c.chatId);
  const answered = mode === "today" ? candidates.filter((c) => c.lastMessageFromMe === true).map((c) => c.chatId) : [];
  // "waiting": an unsaved number that wrote last and is not already a plain broadcast: did the owner ever write there?
  const unsaved =
    mode === "waiting"
      ? candidates.filter((c) => c.lastMessageFromMe === false && !isSavedName(c.name) && !isBareAck(c.lastMessageText) && !isBroadcast({ name: c.name ?? null, text: c.lastMessageText ?? null })).map((c) => c.chatId)
      : [];
  // "waiting": a chat whose last message or name reads like a system's is opened to see whether a system writes there.
  const systems = mode === "waiting" ? candidates.filter((c) => c.lastMessageFromMe === false && !isSystemNotice(c.lastMessageText) && (looksAutomated(c.lastMessageText) || AUTOMATED_NAME.test(c.name ?? ""))).map((c) => c.chatId) : [];
  return [...new Set([...noPreview, ...answered, ...systems, ...unsaved])].slice(0, INBOX_MAX_CHAT_READS);
}

/** 1: a saved contact with a question or unread messages. 2: any other saved contact. 3: a number that is not saved. */
const rankOf = (row: InboxRow): number => (!row.saved ? 3 : row.reason === "last_inbound" || row.reason === "media" ? 2 : 1);

/** A last message that is media with no text (the preview is its placeholder, or nothing at all): a photo, a file, a voice note. */
const isMediaOnly = (text: string | null): boolean => text === null || text.trim() === "" || (/^\s*\[[a-z_]+\]\s*$/i.test(text) && !EMPTY_MEDIA.test(text));

/**
 * The answer (pure). `candidates` from {@link inboxCandidates}; `reads` holds what opening a chat told, for the
 * chats that were opened. "today" keeps the chats whose other side wrote inside the today-window, newest first.
 * "waiting" keeps the chats that wait for the owner and counts broadcasts apart (`other`). Over `limit`, the rank
 * decides who is kept (people with a question or unread messages, then other saved contacts, then unsaved numbers);
 * the rows kept are listed newest first. `total = listed + more` always.
 */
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
    // The message the row is about: their own last one when the chat was opened and holds one, else the chat's last.
    const theirs = c.lastMessageFromMe === false ? { at: c.lastMessageAt ?? "", text: c.lastMessageText ?? null } : opened?.their ?? null;
    const about = theirs ?? { at: c.lastMessageAt ?? "", text: c.lastMessageText ?? null };
    const media = mediaKindOf(about.text);
    const preview = media ? MEDIA_WORDS[media] ?? MEDIA_WORDS.media ?? null : oneLine(about.text);
    // A saved contact whose row has no preview and whose chat could not be opened (the read failed, or was over the
    // cap) is never dropped in silence: a message with no preview is media, and the engine put the chat in the window.
    const unreadable = lastFrom === "unknown" && isSavedName(c.name);
    const waiting = lastFrom !== "owner" ? (lastFrom === "them" || unreadable || unread > 0 || c.markedUnread === true) && !isBareAck(about.text) : unread > 0 || c.markedUnread === true;
    let wroteToday: boolean | null;
    if (theirs) wroteToday = ms(theirs.at) >= todaySince;
    else if (ms(c.lastMessageAt) < todaySince) wroteToday = false;
    else if (opened) wroteToday = false; // opened, and nothing of theirs in the window
    else wroteToday = null;
    if (mode === "today" && wroteToday === null) unverified++;
    if (mode === "waiting" ? !waiting : wroteToday !== true) continue;
    const t = local(new Date(about.at), tz);
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : null;
    // A broadcast, a marketing message or a system's notice never waits for the owner: in "waiting" it is counted
    // apart; in "today" it stays listed (it did write today) with waiting_for_owner false, so "and which of them waits"
    // never names an ad.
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
  // The rank decides only WHO is kept when there are more rows than `limit` (a question never cut for noise); the
  // rows kept are then listed newest first, once (cycle 4 Q5: three newest-to-oldest runs, one per rank, read as no order).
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
