// Stand-ins for the backend-only modules the vendored tool defs import.
// scripts/sync-tool-defs.mjs rewrites those imports to this file. Each block
// names its backend source; copy the definition across when the backend's changes.

// --- services/actions/actions/voice-note-transcription.ts -------------------
export const PINNED_STT_LANGUAGES = [
  "en-US", "en-GB", "en-NG", "en-IN", "en-ZA", "es-ES", "es-MX", "pt-BR", "pt-PT", "fr-FR",
  "de-DE", "it-IT", "nl-NL", "tr-TR", "id-ID", "hi-IN", "ar-EG", "ar-SA", "ru-RU", "pl-PL",
] as const;
export type PinnedSttLanguage = (typeof PINNED_STT_LANGUAGES)[number];
export type TranscribeLang = "he" | "auto" | PinnedSttLanguage;
export const TRANSCRIBE_LANG_VALUES = ["he", "auto", ...PINNED_STT_LANGUAGES] as const;

// --- services/agent-leads/leads.types.ts ------------------------------------
export const LEAD_STAGES = ["new", "engaged", "qualified", "handed_off", "closed"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const MAX_LEAD_FIELDS = 5;
export const MAX_FIELD_NAME_CHARS = 40;
export const MAX_FIELD_VALUE_CHARS = 200;

// --- services/agent-leads/leads.ts ------------------------------------------
export type QualifyLeadOutcome =
  | { saved: true; lead_id: string; stage: LeadStage; score: "pending" | "unscored" }
  | { saved: false; error: string };

// --- mcp/services/agent-tool-fields.ts --------------------------------------
export interface ToolWebAccess {
  mode: "off" | "allowlist" | "all";
  hosts?: string[];
}

export interface AgentToolArgs {
  web_access?: ToolWebAccess;
  chat_scope?: "list" | "all_except";
  chat_block_list?: string[];
  chat_types?: "all" | "private";
  model?: string | null;
  effort?: string | null;
  knowledge_only?: boolean;
  stay_on_topic?: boolean;
  transcribe_lang?: TranscribeLang | null;
  hide_bot_prefix?: boolean;
  require_quote?: boolean;
  human_silence_hours?: number | null;
  auto_resume_after_minutes?: number | null;
  takeover?: { enabled?: boolean; by_incoming_message?: boolean };
  operator_chat_id?: string | null;
  enabled?: boolean;
}

// --- services/agent-attention/attention.types.ts ----------------------------
export const ATTENTION_KINDS = ["failed_order"] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];
export const MAX_SUMMARY_CHARS = 500;

// --- services/agent-attention/attention.ts ----------------------------------
export type FlagAttentionOutcome =
  | { flagged: true; item_id: string; new: boolean }
  | { flagged: false; error: string };

// --- bt-common/engine/deny-codes.ts -----------------------------------------
export const POLICY_DENY_CODES = [
  "window_closed_needs_template", "template_required", "template_not_approved", "template_params_invalid",
  "recipient_kind_unsupported", "content_kind_unsupported", "media_too_large", "media_type_unsupported",
  "opt_in_missing", "tier_limit_reached", "throughput_limited", "context_unavailable",
  "not_my_sender", "sender_ambiguous",
] as const;

// --- services/agent-capabilities/builder-extras.ts --------------------------
export interface BuilderExtrasArgs {
  calendar_reminders?: {
    enabled?: boolean;
    send_hour?: number;
    follow_up_hour?: number;
    follow_up_minute?: number;
    reminder_text?: string;
    follow_up_text?: string;
    name_language?: "as_saved" | "he";
  } | null;
  media_asset_upload_ids?: Array<{ upload_id: string; name?: string; description?: string }>;
  remove_media_asset_ids?: string[];
  tik?: {
    handle?: string;
    name?: string;
    profession?: string;
    tagline?: string;
    bio?: string;
    services?: string[];
    category?: string;
    color?: string;
    shape?: string;
    accessory?: string;
    starter?: string;
    published?: boolean;
  };
}

// --- services/agent-send-to-chat/send-to-chat.ts ----------------------------
export const SEND_TO_CHAT_TEXT_MAX = 2000;
export interface SendToChatInput {
  chat_id: string;
  text?: string;
  media_key?: string;
  source_chat_id?: string;
}
export type SendToChatOutcome =
  | { queued: true; id: string; chat_id: string; deduped?: true }
  | { queued: false; error: string };
export interface SendTargetsOutcome {
  targets: string[];
}

// --- services/assistant-gap/categories.ts -----------------------------------
export const ASSISTANT_GAP_CATEGORIES = [
  "media_unsupported", "builder_needed", "tool_unavailable", "integration_missing", "capability_missing",
] as const;
export type AssistantGapCategory = (typeof ASSISTANT_GAP_CATEGORIES)[number];

// --- services/btgpt/personal-agent.limits.ts --------------------------------
export const MAX_DRAFT_TEXT_CHARS = 4096;
export const MAX_MEMORY_CHARS = 8000;

// --- services/shared-memory/{types,read,write}.ts ---------------------------
// Only the assistant and agent sessions read these; no listed tool does.
export const MAX_INSTRUCTIONS_PER_ITEM = 5;
export const MAX_INSTRUCTION_CHARS = 500;
export type ReadOutcome =
  | ({ ok: true; empty: boolean; section?: string } & Record<string, unknown>)
  | { ok: false; error: "unknown_section" | "unavailable" | "disabled" };
export type WriteLessonsOutcome =
  | { ok: true; queued: true; duplicate: boolean; accepted: number; dropped: number }
  | { ok: false; error: "no_valid_lessons" | "rate_limited" };

// --- services/tiks/tik-profile.ts -------------------------------------------
export const TIK_SHAPES = ["round", "squircle", "egg", "gumdrop", "bun"] as const;
export const TIK_ACCESSORIES = [
  "headphones", "sunnies", "polish", "scissors", "partyHat", "polaroid", "swatches",
  "tattooKit", "chefHat", "nightcap", "gradCap", "saladBowl", "sweatband", "sprout",
] as const;
export const TIK_CATEGORIES = ["Create", "Look", "Health", "Home", "Family", "Learn"] as const;

// --- services/webhooks/{constants,event-names}.ts ---------------------------
// The events the public API takes with V1_NUMBERS off.
export const KNOWN_EVENT_TYPES = [
  "message.queued",
  "message.sending",
  "message.delivered",
  "message.failed",
  "message.read",
  "session.connected",
  "session.disconnected",
  "campaign.started",
  "campaign.paused",
  "campaign.resumed",
  "campaign.completed",
  "campaign.aborted",
  "new_message_received_webhook",
  "new_message_received_from_me_webhook",
  "message_reaction_webhook",
  "ack_changed_webhook",
  "participant_joined_via_link_webhook",
  "participant_added_by_admin_webhook",
  "participant_left_group_webhook",
  "participant_kicked_from_group_webhook",
  "group_admin_changed_webhook",
  "group_name_changed_webhook",
  "group_description_changed_webhook",
  "group_message_pinned_webhook",
  "poll_vote_webhook",
  "reply_to_my_message_webhook",
  "message_deleted_revoked_webhook",
  "message_edited_webhook",
] as const;

/** The backend's did-you-mean is not copied; the list of valid names is in the message. */
export function assertKnownEvents(events: ReadonlyArray<string>): void {
  const known: ReadonlySet<string> = new Set(KNOWN_EVENT_TYPES);
  events.forEach((event, i) => {
    if (known.has(event)) return;
    const message = `events[${i}] "${event}" is not a webhook event. For incoming WhatsApp messages use "new_message_received_webhook". Valid: ${KNOWN_EVENT_TYPES.join(", ")}.`;
    throw Object.assign(new Error(message), { name: "BadRequest", code: 400 });
  });
}
