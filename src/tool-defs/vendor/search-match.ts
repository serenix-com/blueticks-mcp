const BIDI_MARKS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
const HEBREW_MARKS = /[\u0591-\u05c7]/g;
const FOLD_DROP = /[\p{Mn}\p{Me}\p{Cf}\p{S}\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F]/gu;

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

function digitsOnly(input: string | null | undefined): string {
    return input ? input.replace(/\D+/g, '') : '';
}

function isPhoneJid(jid: string): boolean {
    return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@c.us');
}

const MIN_PHONE_QUERY_DIGITS = 4;

export function matchesSearch(
    query: string,
    fields: Array<string | null | undefined>,
    jid?: string | null,
): boolean {
    const nq = normalizeSearchText(query);
    if (nq === '') {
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
            const stripped = qDigits.replace(/^0+/, '');
            if (jidDigits.includes(qDigits)) return true;
            if (stripped.length >= MIN_PHONE_QUERY_DIGITS && jidDigits.includes(stripped)) return true;
        }
    }
    return false;
}
