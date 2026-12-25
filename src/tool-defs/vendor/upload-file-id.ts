/**
 * The shape of an upload's public id (#1440): the ONE definition. `newFileId` (upload-store.ts) draws from
 * this alphabet at this length; the read proxy, the MCP send schemas and the log redaction all match it.
 * A leaf module (no imports) so the tool definitions can use it without pulling in the storage client.
 */
export const FILE_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const FILE_ID_LENGTH = 24;

const SEGMENT = `[${FILE_ID_ALPHABET}]{${FILE_ID_LENGTH}}`;

/** A whole string that is a file id. */
export const UPLOAD_FILE_ID_PATTERN = new RegExp(`^${SEGMENT}$`);
/** A file id at the start of a longer string (for lookaheads while redacting text). */
export const UPLOAD_FILE_ID_PREFIX_SOURCE = SEGMENT;
