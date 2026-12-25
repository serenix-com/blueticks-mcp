/**
 * #514 — a safe `reason` for the failures that used to land in an unnamed bucket
 * (forbidden 403, conflict 409, unprocessable 422, bad_gateway 502, gateway timeout 504).
 *
 * A reason is a slug the CODE owns, never client text. Three sources, in order:
 *   1. the error's own `data.reason` / `data.code` when it is a short identifier (set by our throw
 *      sites: `slot_taken`, `menu_not_found`, `ambiguous`, an engine contract code, ...);
 *   2. a closed table that matches a known STATIC message (anchored, or a fixed prefix whose
 *      remainder is dynamic) and yields the table's own slug, so interpolated values never reach it;
 *   3. `unlabeled`, which keeps an unmatched failure countable so the table can be extended.
 * Observability only: the error, its status and its message are untouched.
 */

import { MCP_ERROR_CODES } from "./error-codes";

const IDENT = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/**
 * The closed MCP error codes, as reason candidates to REJECT: a `data.code` that is itself the
 * top-level code (e.g. an engine 504 whose `data.code` is `engine_timeout`) is not a sub-cause —
 * it only echoes `errorCode`. Skipping it lets the message-rule table yield the real sub-cause
 * (`engine_no_reply`, `media_fetch_timeout`, …) instead (#1167 RCA-2a residual).
 */
const ECHOED_CODES: ReadonlySet<string> = new Set(MCP_ERROR_CODES);

/** A `data` field that is a short identifier, lower-cased; anything else is dropped. */
function identOf(data: unknown, key: "reason" | "code"): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const value: unknown = Reflect.get(data, key);
  return typeof value === "string" && IDENT.test(value) ? value.toLowerCase() : undefined;
}

interface ReasonRule {
  pattern: RegExp;
  reason: string;
}

/** Static messages of the throw sites an MCP tool can reach. A dynamic tail is never captured. */
const MESSAGE_RULES: readonly ReasonRule[] = [
  // 403
  { pattern: /^This resource is restricted to admin users$/, reason: "admin_only" },
  { pattern: /^You do not have access to this (record|automation)$/, reason: "not_owner" },
  { pattern: /^Not authenticated$/, reason: "not_authenticated" },
  { pattern: /^not permitted to modify these rows$/, reason: "board_rows_not_permitted" },
  { pattern: /^a multi write needs a filter$/, reason: "board_multi_write_no_filter" },
  { pattern: /^The calendar tool is only available to an agent\.$/, reason: "calendar_agent_only" },
  // 409
  { pattern: /^Audience is in use by an active campaign$/, reason: "audience_in_use" },
  { pattern: /^Requested engine is not online$/, reason: "requested_engine_offline" },
  { pattern: /^Engine command already in flight for this lockId\.$/, reason: "engine_cmd_in_flight" },
  { pattern: /^An earlier attempt of this send is still in flight/, reason: "send_in_flight" },
  { pattern: /^An identical message to this chat may still be going out/, reason: "send_in_flight" },
  { pattern: /^Idempotency-Key already used for a different (request|chat)\./, reason: "idempotency_key_reused" },
  { pattern: /^Cannot transition from /, reason: "campaign_bad_transition" },
  { pattern: /^Cannot delete a message in status /, reason: "message_not_deletable" },
  { pattern: /^Message was dispatched before it could be edited$/, reason: "message_already_dispatched" },
  { pattern: /^User message .* is not pending /, reason: "message_not_pending" },
  { pattern: /^A server with this name is already connected to the agent\.$/, reason: "agent_server_name_taken" },
  { pattern: /^Too many servers with this name\.$/, reason: "agent_server_name_limit" },
  { pattern: /^Gateway storage is already used by /, reason: "gateway_storage_in_use" },
  { pattern: /^Button replies are only supported on gateway/, reason: "button_reply_engine_unsupported" },
  { pattern: /^The menu being answered is no longer available/, reason: "menu_not_found" },
  { pattern: /^This action requires a WhatsApp Business account/, reason: "wa_business_required" },
  { pattern: /^Assistant-enabled workspaces cannot be |^Workspace became assistant-enabled/, reason: "assistant_workspace_protected" },
  // 422
  { pattern: /^Unknown .+ label "/, reason: "board_unknown_label" },
  { pattern: /^A custom \(entity_kind\) board requires a `description`/, reason: "board_description_required" },
  { pattern: /^Message has no media content$/, reason: "message_has_no_media" },
  { pattern: /^WhatsApp engine rejected the label change$/, reason: "engine_rejected_label_change" },
  { pattern: /^WhatsApp engine rejected the request$/, reason: "engine_rejected_request" },
  // 400 (#1417): hand-thrown BadRequests that carry no zod issue list. `user_*` = the caller's input;
  // `system_*` = our own side (engine sync, media staging, provisioning), so the two can be split in analytics.
  { pattern: /^identity_prompt is required/, reason: "user_agent_prompt_required" },
  { pattern: /^Add the agent instructions/, reason: "user_agent_prompt_required" },
  { pattern: /^agent_id is required to update an agent/, reason: "user_agent_id_required" },
  { pattern: /^(agentId|scheduleId|jobId|clientId|chatId|entryId) is required\.$/, reason: "user_id_required" },
  { pattern: /^Give the agent a name\.$/, reason: "user_agent_name_required" },
  { pattern: /^Choose which chats this agent answers/, reason: "user_agent_no_trigger" },
  { pattern: /^The .+ is too long \(|^An entry of .+ is too long|^.+ has too many entries \(|^At most \d+ lead fields\.$|^A lead field name is too long|^The lead definition is too long|^voiceWhen is too long/, reason: "user_agent_field_too_long" },
  { pattern: /^A staff chat must be one of your WhatsApp chats|^Staff chats must be chats you already have|^An agent can have at most \d+ staff chats\./, reason: "user_agent_staff_chat_invalid" },
  { pattern: /^Your WhatsApp chat list is not ready yet/, reason: "system_chat_list_not_ready" },
  { pattern: /^We couldn't read your WhatsApp chat list/, reason: "system_chat_list_unreadable" },
  { pattern: /^No bridge is provisioned for your account yet\.$/, reason: "system_no_bridge_provisioned" },
  { pattern: /^The bridge\/scheduler is not configured/, reason: "system_bridge_not_configured" },
  { pattern: /^Creating a new WhatsApp group is not supported/, reason: "user_agent_group_create_unsupported" },
  { pattern: /^takeover[ .]/, reason: "user_agent_takeover_invalid" },
  { pattern: /^operator[ .]|^Send either operatorChatId|^operatorChatId[: ]/, reason: "user_agent_operator_invalid" },
  { pattern: /^quietHours/, reason: "user_agent_quiet_hours_invalid" },
  { pattern: /^Unknown voice/, reason: "user_agent_unknown_voice" },
  { pattern: /^Sending to new numbers is not enabled/, reason: "user_outbound_not_enabled" },
  { pattern: /^The agent is stopped /, reason: "user_agent_stopped" },
  { pattern: /^Schedule not found\.$/, reason: "user_schedule_not_found" },
  { pattern: /^media_url (is not a valid URL|must use https:\/\/|points to a blocked host)$/, reason: "user_media_url_invalid" },
  // `<label> proxy failed: <tail>`: the tail says whose fault it is. The caller's URL / size / encoding are user_*;
  // anything else (our own proxy / storage / network) is system_*. Order matters: specific tails first.
  { pattern: /^.+ proxy failed: media_url (is not a valid URL|must use https:\/\/|points to a blocked host|exceeded \d+ redirects|redirect is not a valid URL)$/, reason: "user_media_url_invalid" },
  { pattern: /^.+ proxy failed: media_url body exceeds /, reason: "user_media_url_too_big" },
  { pattern: /^.+ proxy failed: media bytes exceeds /, reason: "user_media_too_big" },
  { pattern: /^.+ proxy failed: media_url fetch failed(: HTTP | after \d+ attempts)/, reason: "user_media_url_unreachable" },
  { pattern: /^.+ proxy failed: inline media /, reason: "user_media_inline_invalid" },
  { pattern: /^.+ proxy failed: url or data_base64 is required$/, reason: "user_media_source_required" },
  { pattern: /^.+ proxy failed: /, reason: "system_media_proxy_failed" },
  { pattern: /^.+ fetch-back failed: HTTP /, reason: "system_media_fetch_back_failed" },
  { pattern: /^media requires `mediaFileId`/, reason: "user_media_source_required" },
  { pattern: /^`mediaFileId` cannot be (combined with `recurrence`|set when editing)/, reason: "user_media_file_misuse" },
  { pattern: /^Cannot (cancel|edit) a message in status /, reason: "user_message_bad_status" },
  { pattern: /^Invalid sendAt$|^invalid IANA timezone: |^invalid recurrence$/, reason: "user_schedule_time_invalid" },
  { pattern: /^provide exactly one of `buttonId` or `rowId`$/, reason: "user_button_reply_invalid" },
  { pattern: /^maxAttempts must be an integer between /, reason: "user_max_attempts_invalid" },
  { pattern: /^Provide the complete waMessageKey /, reason: "user_message_key_incomplete" },
  { pattern: /^numberId and phone name different Numbers$/, reason: "user_conflicting_target" },
  { pattern: /^number is required: this account has several WhatsApp numbers$/, reason: "user_number_required" },
  { pattern: /^engine must be "gateway" or "regular"$/, reason: "user_engine_invalid" },
  { pattern: /^Unsupported (knowledge file type|file type for the agent's instructions): |^images can't be knowledge files|^An image can't be the agent's instructions/, reason: "user_agent_file_type" },
  { pattern: /^File exceeds the |^The file is empty\.$|^The uploaded file is empty\.$/, reason: "user_agent_file_size" },
  // 502
  { pattern: /^WhatsApp engine returned a non-object response$/, reason: "engine_bad_response" },
  { pattern: /^WhatsApp engine response missing canonical /, reason: "engine_bad_response" },
  { pattern: /^WhatsApp engine response failed schema validation /, reason: "engine_bad_response" },
  { pattern: /^WhatsApp engine request failed: /, reason: "engine_request_failed" },
  { pattern: /^WhatsApp engine temporarily unavailable after repeated failures$/, reason: "engine_circuit_open" },
  { pattern: /^WhatsApp engine reported this command as already in flight/, reason: "engine_cmd_deduplicated" },
  { pattern: /^apiKeyAuth did not populate the account fields$/, reason: "api_key_auth_unpopulated" },
  { pattern: /^Missing account\.userId on request$/, reason: "account_user_missing" },
  { pattern: /^account\.userId missing; /, reason: "account_user_missing" },
  { pattern: /^(The calendar|AI-conversation|Suno) tools? (is|are) not available in this context\.$/, reason: "tool_unavailable_in_context" },
  // 504
  { pattern: /^WhatsApp engine did not respond in time$/, reason: "engine_no_reply" },
  { pattern: /^Media fetch timed out/, reason: "media_fetch_timeout" },
  { pattern: /^Could not confirm whether the earlier attempt of this send went out/, reason: "ambiguous" },
];

/** `Missing required scope: messages:read` -> `missing_scope:messages:read` (the scope name is ours). */
const MISSING_SCOPE = /^Missing required scope: ([a-z_]{1,30}:[a-z_]{1,30})$/;

/** The reason for an error thrown with a status the analytics could not split. Never throws. */
export function reasonForThrown(message: unknown, data: unknown): string {
  // Prefer a schema-owned sub-cause from data.reason/data.code, but skip one that merely echoes
  // the closed error code (e.g. `engine_timeout`) — it adds nothing over errorCode and hides the
  // specific message-rule reason that follows.
  for (const own of [identOf(data, "reason"), identOf(data, "code")]) {
    if (own && !ECHOED_CODES.has(own)) return own;
  }
  if (typeof message !== "string") return "unlabeled";
  const scope = MISSING_SCOPE.exec(message);
  if (scope) return `missing_scope:${scope[1]}`;
  for (const rule of MESSAGE_RULES) if (rule.pattern.test(message)) return rule.reason;
  return "unlabeled";
}

/** Statuses whose failures are named centrally; other statuses keep their own reason logic. */
export const REASON_STATUSES: ReadonlySet<number> = new Set([403, 409, 422, 502, 504]);

/** Longest schema-owned `custom` message slugged into a bad_request reason. */
const MAX_CUSTOM_SLUG = 48;

/** `Phone must be E.164` -> `phone_must_be_e_164`. Only used on a zod `custom` message, which is our schema text. */
export function slugOfCustomMessage(message: string): string {
  return message.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, MAX_CUSTOM_SLUG).replace(/_+$/, "");
}
