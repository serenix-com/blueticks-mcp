import { MCP_ERROR_CODES } from "./error-codes";

const IDENT = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

const ECHOED_CODES: ReadonlySet<string> = new Set(MCP_ERROR_CODES);

function identOf(data: unknown, key: "reason" | "code"): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const value: unknown = Reflect.get(data, key);
  return typeof value === "string" && IDENT.test(value) ? value.toLowerCase() : undefined;
}

interface ReasonRule {
  pattern: RegExp;
  reason: string;
}

const MESSAGE_RULES: readonly ReasonRule[] = [
  { pattern: /^This resource is restricted to admin users$/, reason: "admin_only" },
  { pattern: /^You do not have access to this (record|automation)$/, reason: "not_owner" },
  { pattern: /^Not authenticated$/, reason: "not_authenticated" },
  { pattern: /^not permitted to modify these rows$/, reason: "board_rows_not_permitted" },
  { pattern: /^a multi write needs a filter$/, reason: "board_multi_write_no_filter" },
  { pattern: /^The calendar tool is only available to an agent\.$/, reason: "calendar_agent_only" },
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
  { pattern: /^Unknown .+ label "/, reason: "board_unknown_label" },
  { pattern: /^A custom \(entity_kind\) board requires a `description`/, reason: "board_description_required" },
  { pattern: /^Message has no media content$/, reason: "message_has_no_media" },
  { pattern: /^WhatsApp engine rejected the label change$/, reason: "engine_rejected_label_change" },
  { pattern: /^WhatsApp engine rejected the request$/, reason: "engine_rejected_request" },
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
  { pattern: /^WhatsApp engine did not respond in time$/, reason: "engine_no_reply" },
  { pattern: /^Media fetch timed out/, reason: "media_fetch_timeout" },
  { pattern: /^Could not confirm whether the earlier attempt of this send went out/, reason: "ambiguous" },
];

const MISSING_SCOPE = /^Missing required scope: ([a-z_]{1,30}:[a-z_]{1,30})$/;

export function reasonForThrown(message: unknown, data: unknown): string {
  for (const own of [identOf(data, "reason"), identOf(data, "code")]) {
    if (own && !ECHOED_CODES.has(own)) return own;
  }
  if (typeof message !== "string") return "unlabeled";
  const scope = MISSING_SCOPE.exec(message);
  if (scope) return `missing_scope:${scope[1]}`;
  for (const rule of MESSAGE_RULES) if (rule.pattern.test(message)) return rule.reason;
  return "unlabeled";
}

export const REASON_STATUSES: ReadonlySet<number> = new Set([403, 409, 422, 502, 504]);

const MAX_CUSTOM_SLUG = 48;

export function slugOfCustomMessage(message: string): string {
  return message.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, MAX_CUSTOM_SLUG).replace(/_+$/, "");
}
