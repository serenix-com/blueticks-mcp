export type AlwaysOnStoppedCause = 'trial_ended' | 'plan_ended';

export const ALWAYS_ON_STOPPED_WHY: Readonly<Record<AlwaysOnStoppedCause, string>> = {
  trial_ended: 'Your free week of Pro ended, so the always-on WhatsApp connection stopped.',
  plan_ended: 'Your Pro plan ended, so the always-on WhatsApp connection stopped.',
};

export const ALWAYS_ON_STOPPED_TITLE_SHORT = 'The always-on connection stopped';

export const ALWAYS_ON_RESUME = 'Continue with Pro to bring the always-on connection back.';

export function isAlwaysOnStoppedCause(v: unknown): v is AlwaysOnStoppedCause {
  return v === 'trial_ended' || v === 'plan_ended';
}
