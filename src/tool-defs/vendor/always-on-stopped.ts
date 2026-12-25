/**
 * DEV-AN: the English words for an owner whose always-on WhatsApp connection (the Gateway) was switched off by the
 * licence check because their free week of Pro, or their Pro plan, ended (`sessions.licenseBlocked`, read through
 * btgpt/whatsapp-connection.ts `ownerGatewayLicenseBlock`). A reconnect cannot bring it back while they have no Pro, so
 * nothing addressed to such an owner may say "reconnect". Shared by the owner emails and the /v1 (and MCP) create
 * warning, so the cause is said the same way everywhere. The assistant's own lines (9 languages) are in
 * btgpt/system-lines.ts (`PRO_ENDED_WHY`), with the same wording.
 */
export type AlwaysOnStoppedCause = 'trial_ended' | 'plan_ended';

/** Why it stopped, as one sentence. */
export const ALWAYS_ON_STOPPED_WHY: Readonly<Record<AlwaysOnStoppedCause, string>> = {
  trial_ended: 'Your free week of Pro ended, so the always-on WhatsApp connection stopped.',
  plan_ended: 'Your Pro plan ended, so the always-on WhatsApp connection stopped.',
};

/** A short title for the notice (the cause itself is said by {@link ALWAYS_ON_STOPPED_WHY} right under it). */
export const ALWAYS_ON_STOPPED_TITLE_SHORT = 'The always-on connection stopped';

/** How it comes back. */
export const ALWAYS_ON_RESUME = 'Continue with Pro to bring the always-on connection back.';

export function isAlwaysOnStoppedCause(v: unknown): v is AlwaysOnStoppedCause {
  return v === 'trial_ended' || v === 'plan_ended';
}
