export const FILE_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const FILE_ID_LENGTH = 24;

const SEGMENT = `[${FILE_ID_ALPHABET}]{${FILE_ID_LENGTH}}`;

export const UPLOAD_FILE_ID_PATTERN = new RegExp(`^${SEGMENT}$`);
export const UPLOAD_FILE_ID_PREFIX_SOURCE = SEGMENT;
