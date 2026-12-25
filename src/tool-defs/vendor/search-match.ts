// BE#591 — shared, Unicode-safe contact/chat search matching. Moved from the
// Baileys pod (stores/search-match.ts); the ONE local matcher of both engines.
// Chat/contact candidates: the resolved name (+ the phone jid for digit
// matching); message candidates: body, caption, filename.
//
// The Baileys read handlers historically matched a search token against ONLY a
// contact/chat's `name` (and, for contacts, `pushName`) via a raw
// `.toLowerCase().includes()`. That missed a teammate two ways:
//   1. No phone-number / jid matching — searching a person's WhatsApp number
//      could never surface them, even though the jid holds those digits.
//   2. No Unicode normalization — a Hebrew name carrying a bidi control mark
//      (LRM/RLM/isolate), niqqud, a non-breaking space, or stray whitespace
//      failed a plain `.includes()` on the "same" query.
// These helpers centralise the fix so contact-store, chat-store and the
// chat-read query path all match consistently.

/** Unicode bidi control marks: LRM, RLM, ALM, LRE/RLE/PDF/LRO/RLO, isolates. */
const BIDI_MARKS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
/** Hebrew points (niqqud) + cantillation (te'amim), and the Hebrew punctuation in that block (maqaf, paseq…). */
const HEBREW_MARKS = /[\u0591-\u05c7]/g;
/**
 * What folding drops after NFKD (first-run DEV-N): combining marks (accents, niqqud, harakat: the diacritics NFKD
 * splits off their letter), format characters (zero-width joiners, bidi), symbols (emoji, ™, arrows, currency) and
 * the emoji helpers (variation selectors, skin tones). "Café 🎉" and "cafe" fold to the same text.
 */
const FOLD_DROP = /[\p{Mn}\p{Me}\p{Cf}\p{S}\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F]/gu;

/**
 * Normalise a name/query for robust substring search (pure): Unicode NFKD (compatibility forms fold too: full-width
 * letters, ligatures), strip diacritics, Hebrew niqqud/cantillation, invisible bidi / zero-width marks, emoji and
 * symbols, collapse every whitespace run (incl. NBSP) to a single space, trim, and casefold (lowercase; ß → ss,
 * final sigma → sigma). Both the query and every name go through it, so an accent, an emoji or a mark on either side
 * never decides a match.
 */
export function normalizeSearchText(input: string | null | undefined): string {
    if (!input) return '';
    return input
        .normalize('NFKD')
        .replace(BIDI_MARKS, '')
        .replace(HEBREW_MARKS, '')
        .replace(FOLD_DROP, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .replace(/\u00df/g, 'ss')
        .replace(/\u03c2/g, '\u03c3');
}

/**
 * The lighter form, for a query that folding empties (an emoji-only query such as a group named only "🏀"): NFC, no
 * invisible marks, whitespace collapsed, lowercase. Emoji are compared as they are.
 */
function normalizeLight(input: string | null | undefined): string {
    if (!input) return '';
    return input
        .normalize('NFC')
        .replace(BIDI_MARKS, '')
        .replace(/[\u200b-\u200d\uFE0E\uFE0F]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

/** Keep only the digits of a string — for phone-number / jid matching. */
function digitsOnly(input: string | null | undefined): string {
    return input ? input.replace(/\D+/g, '') : '';
}

/** A phone-form jid carries a real phone number in its local part; a group,
 *  newsletter or @lid jid carries an OPAQUE numeric id we must not phone-match. */
function isPhoneJid(jid: string): boolean {
    return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@c.us');
}

/** Minimum digit length of a query before it is treated as a phone-number
 *  search. Below this a numeric fragment would match almost every number. */
const MIN_PHONE_QUERY_DIGITS = 4;

/**
 * True when `query` matches any of the given name-ish `fields` (normalized
 * substring) OR — when the query carries enough digits — the phone number in a
 * phone-form `jid`'s local part.
 *
 * An empty query (no text and no digits) matches everything.
 */
export function matchesSearch(
    query: string,
    fields: Array<string | null | undefined>,
    jid?: string | null,
): boolean {
    const nq = normalizeSearchText(query);
    if (nq === '') {
        // Nothing but emoji / symbols in the query: compare them as they are. A blank query matches everything.
        const light = normalizeLight(query);
        if (light === '') return true;
        return fields.some((f) => normalizeLight(f).includes(light));
    }
    for (const f of fields) {
        if (normalizeSearchText(f).includes(nq)) return true;
    }
    const qDigits = digitsOnly(query);
    if (qDigits.length >= MIN_PHONE_QUERY_DIGITS && jid && isPhoneJid(jid)) {
        const jidDigits = digitsOnly(jid.split('@')[0]);
        if (jidDigits) {
            // Also try the query with a leading trunk `0` stripped: a jid stores
            // the full international number (e.g. `972548275828`), while a user
            // often types the NATIONAL form (`0548275828`) whose `0` stands in
            // for the country code — the national digits are then a suffix of the
            // stored number.
            const stripped = qDigits.replace(/^0+/, '');
            if (jidDigits.includes(qDigits)) return true;
            if (stripped.length >= MIN_PHONE_QUERY_DIGITS && jidDigits.includes(stripped)) return true;
        }
    }
    return false;
}
