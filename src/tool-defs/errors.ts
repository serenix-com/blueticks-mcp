/**
 * Error → MCP-tool-response shaping.
 *
 * Originally `instanceof APIError` / `instanceof BluetickError` against
 * the `blueticks` SDK runtime classes — but tools now run in two
 * contexts: the standalone (with the SDK on hand) AND the OAuth-MCP
 * in-process path (no SDK). To keep this file dependency-free, the SDK
 * error classes are duck-typed via shape checks. Both real
 * `BluetickError`s thrown by the SDK and Feathers-style errors thrown
 * by the in-process adapter route through this without needing
 * `blueticks` as a runtime/types dep.
 */

import { z } from "zod";
import { POLICY_DENY_CODES } from "./backend-shims";
import { classifyMcpError, type McpErrorCode } from "./error-codes";
import { REASON_STATUSES, reasonForThrown, slugOfCustomMessage } from "./error-reason";
import { ALWAYS_ON_RESUME, ALWAYS_ON_STOPPED_WHY, type AlwaysOnStoppedCause } from "./vendor/always-on-stopped";

/** The image types an MCP image block may carry (#914): the bytes are sniffed, never the header. Single source. */
export const TOOL_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type ToolImageMime = (typeof TOOL_IMAGE_MIMES)[number];

export type ToolContentBlock = { type: "text"; text: string } | { type: "image"; data: string; mimeType: ToolImageMime };

export interface ToolResult {
  isError?: boolean;
  content: ToolContentBlock[];
}

/** The text of a content block; an image block has none (""), so text-only consumers can join blocks safely. */
export function toolText(block: ToolContentBlock | undefined): string {
  return block?.type === "text" ? block.text : "";
}

interface ApiErrorLike {
  statusCode?: number;
  code?: string;
  message: string;
  requestId?: string | null;
  details?: unknown[];
}

function isApiErrorLike(err: unknown): err is ApiErrorLike {
  if (!err || typeof err !== "object") return false;
  // SDK's APIError sets `requestId`; Feathers/standalone HTTP errors
  // don't. Use it as the discriminator so we only enter this branch
  // for SDK-shaped errors and not for plain HTTP-flavored ones.
  return "requestId" in err && "statusCode" in err;
}

interface BluetickErrorLike {
  statusCode?: number;
  code?: string;
  message: string;
  details?: unknown[];
}

function isBluetickErrorLike(err: unknown): err is BluetickErrorLike {
  if (!err || typeof err !== "object") return false;
  // Has a numeric statusCode + a code string but no requestId — the
  // SDK's BluetickError shape (validation/transport errors that haven't
  // hit the API yet).
  return "statusCode" in err && "code" in err && !("requestId" in err);
}

interface FeathersErrorLike {
  name: string;
  code: number;       // Feathers uses numeric `code` as the HTTP status
  className?: string; // e.g. 'not-found', 'bad-request', 'unprocessable'
  message: string;
  data?: unknown;
  errors?: unknown;
}

function isFeathersErrorLike(err: unknown): err is FeathersErrorLike {
  if (!err || typeof err !== "object") return false;
  // Feathers error shape: numeric `code` (the HTTP status) + `name`.
  // Distinct from the SDK's BluetickError which uses string `code`
  // and `statusCode`. Without this branch, a NotFound thrown inside a
  // /v1 service goes through `toolErrorResult` and gets recoded as
  // `{status: 500, code: 'internal_error'}`, hiding the real 404.
  const e = err as { code?: unknown; name?: unknown };
  return typeof e.code === "number" && typeof e.name === "string";
}

/** Where a user connects WhatsApp (extension or Gateway). */
export const CONNECT_WHATSAPP_URL = "https://app.blueticks.co/connections";

/** #497 — the typed MCP code for "this account has no WhatsApp engine online". */
export const NO_ENGINE_CONNECTED = "no_engine_connected";

/**
 * `no_engine`: nothing is connected. `gateway_reconnecting`: a Gateway session is
 * connected in the DB but its engine is not online yet (pod restart / reconnect).
 */
export type NoEngineReason = "no_engine" | "gateway_reconnecting";

/** The model-facing line of a no-engine result. `no_engine` invites no retry: nothing changes until the user connects. */
export function noEngineMessage(reason: NoEngineReason, connectUrl: string = CONNECT_WHATSAPP_URL): string {
  return reason === "no_engine"
    ? `No WhatsApp is connected to this Blueticks account. Tell the user to connect it at ${connectUrl} ` +
        `(by a code from their phone, or the Chrome extension with web.whatsapp.com open), and wait until they say it is connected.`
    : `The user's WhatsApp Gateway is reconnecting and is not online yet. ` +
        `Retry in a minute; if it keeps failing, tell the user to check it at ${connectUrl}.`;
}

/**
 * First-run (DEV-O): an MCP user (Claude, ChatGPT) with nothing connected gets no other onboarding than this error, and
 * models kept firing the same failing call (prod 12-15: 30 `chats.search` in 35 s; 50 reads fanned out in 45 s). So the
 * no-engine answer carries, as data the model relays: the one link that connects, what it takes, what works meanwhile,
 * and an explicit "do not retry". The OAuth server fills `onboarding` from the account (its own connect page, whether
 * the free trial can be claimed); without it (the standalone server) the generic page is used.
 */
export interface NoEngineOnboarding {
  /** The page that connects WhatsApp for THIS account. */
  connectUrl: string;
  /** The always-on (code) way's free trial can be claimed now, and its length. Absent: not known. */
  trial?: { available: boolean; days: number };
}

/** What works with nothing connected: account data in the database (btgpt/whatsapp-connection.ts ACCOUNT_TOOLS). */
export const WORKS_WITHOUT_WHATSAPP =
  "Scheduled messages (list, edit, cancel; a new one is saved and is sent only once WhatsApp is connected), " +
  "campaigns (list, pause, cancel), audiences (contact lists), task boards, agents, and the current time.";

const NO_ENGINE_NEXT_STEP =
  "Nothing was done. Do NOT retry this call, and do not call any other " +
  "chat, contact, group or send tool in this conversation: every one fails the same way until the user connects WhatsApp. " +
  "Tell the user `user_message` in their own language, with `connect_url` as a link on its own line, then stop and wait. " +
  "When they say it is connected, check the connection status once (engine status / get_connection_status), then go on; " +
  "right after a new link their chats can take a few minutes to load. " +
  "Meanwhile you may still use what `works_without_whatsapp` lists.";

function noEngineUserMessage(o: NoEngineOnboarding): string {
  const trial = !o.trial
    ? ""
    : o.trial.available
      ? ` Linking with a code is the always-on way (no computer needed); it starts with a free ${o.trial.days}-day Pro trial.`
      : " Linking with a code is the always-on way (no computer needed); it needs the Pro plan or its free trial.";
  return (
    "Your WhatsApp isn't connected to Blueticks yet, so I can't reach your chats. Connecting takes about a minute: open the link below. " +
    "On a phone, choose to link with a code: WhatsApp gives you a place to type it (Linked devices > Link a device > Link with phone number instead), no QR scan needed. " +
    "On a computer you can also use the free Blueticks Chrome extension with WhatsApp Web open." +
    trial +
    " If you connected it before, it is offline now: open WhatsApp Web in that Chrome, or reconnect at the same link."
  );
}

/** The no-engine body an MCP client (an owner at a keyboard) gets: the code and message as before, plus the onboarding. */
export function noEngineBody(reason: NoEngineReason = "no_engine", onboarding?: NoEngineOnboarding): Record<string, unknown> {
  const o: NoEngineOnboarding = onboarding ?? { connectUrl: CONNECT_WHATSAPP_URL };
  const base = { status: 503, code: NO_ENGINE_CONNECTED, reason, connect_url: o.connectUrl };
  if (reason === "gateway_reconnecting") {
    return {
      ...base,
      message: noEngineMessage("gateway_reconnecting", o.connectUrl),
      retryable: true,
      retry_after_sec: 60,
      next_step: "Retry at most once, after about a minute. If it still fails, tell the user their WhatsApp Gateway is reconnecting and to check it at `connect_url`; do not keep retrying.",
    };
  }
  return {
    ...base,
    message: noEngineMessage("no_engine", o.connectUrl),
    retryable: false,
    user_message: noEngineUserMessage(o),
    takes: "about a minute",
    works_without_whatsapp: WORKS_WITHOUT_WHATSAPP,
    next_step: NO_ENGINE_NEXT_STEP,
  };
}

export function noEngineConnectedResult(reason: NoEngineReason = "no_engine", onboarding?: NoEngineOnboarding): ToolResult {
  return wrap(noEngineBody(reason, onboarding));
}

/**
 * DEV-AN: the owner's always-on connection (the Gateway) was switched off by the licence check because the free week of
 * Pro, or the Pro plan, ended (btgpt/whatsapp-connection.ts `ownerGatewayLicenseBlock`). Connecting or reconnecting
 * cannot bring it back without Pro, so this answer gives the cause and the plan page instead of the connect onboarding.
 * Backward compatible: the same `code` (clients and the failure analytics branch on it); `reason: 'always_on_stopped'`
 * and `cause` say what happened; `connect_url` carries the plan page too, so a client that links `connect_url` links
 * the page that brings it back.
 */
export const ALWAYS_ON_STOPPED_REASON = "always_on_stopped";

export interface AlwaysOnStopped {
  cause: AlwaysOnStoppedCause;
  /** The owner's plan page (where Pro is bought). */
  planUrl: string;
}

const ALWAYS_ON_STOPPED_NEXT_STEP =
  "Nothing was done. Do NOT retry this call, and do not call any other chat, contact, group or send tool in this " +
  "conversation: every one fails the same way until the owner continues with Pro. Connecting WhatsApp again cannot " +
  "help, so never suggest it. Tell the user `user_message` in their own language, with `plan_url` as a link " +
  "on its own line, then stop. Meanwhile you may still use what `works_without_whatsapp` lists.";

/** What works meanwhile, for a licence-blocked owner: a new scheduled message waits for the always-on connection, not for a "connect". */
const WORKS_WHILE_ALWAYS_ON_STOPPED =
  "Scheduled messages (list, edit, cancel; a new one is saved but is not sent while the always-on connection is stopped), " +
  "campaigns (list, pause, cancel), audiences (contact lists), task boards, agents, and the current time.";

function alwaysOnStoppedUserMessage(s: AlwaysOnStopped): string {
  return (
    `${ALWAYS_ON_STOPPED_WHY[s.cause]} I can't reach your chats, and scheduled messages are not sent while it is stopped. ` +
    `${ALWAYS_ON_RESUME} The free Blueticks Chrome extension still works on a computer while WhatsApp Web is open there.`
  );
}

export function alwaysOnStoppedBody(s: AlwaysOnStopped): Record<string, unknown> {
  return {
    status: 503,
    code: NO_ENGINE_CONNECTED,
    reason: ALWAYS_ON_STOPPED_REASON,
    cause: s.cause,
    plan_url: s.planUrl,
    connect_url: s.planUrl,
    message:
      `${ALWAYS_ON_STOPPED_WHY[s.cause]} Connecting again cannot help without Pro. ` +
      `Tell the user to continue with Pro at ${s.planUrl} to bring it back.`,
    retryable: false,
    user_message: alwaysOnStoppedUserMessage(s),
    works_without_whatsapp: WORKS_WHILE_ALWAYS_ON_STOPPED,
    next_step: ALWAYS_ON_STOPPED_NEXT_STEP,
  };
}

export function alwaysOnStoppedResult(s: AlwaysOnStopped): ToolResult {
  return wrap(alwaysOnStoppedBody(s));
}

/**
 * #1882 — the no-engine result an AGENT session gets (a bot answering in a WhatsApp chat, not an MCP client).
 * The MCP wording above ("tell the user to connect it at …") is for an owner at a keyboard; an agent's reader may be
 * any contact, so the bot gets a short `user_message` it can say as is, a separate `owner_action` for the owner, and
 * an explicit `report_gap: false` (no WhatsApp online is a state, not a missing capability). No retry hint.
 */
export interface AgentNoEngineBody {
  status: 503;
  code: typeof NO_ENGINE_CONNECTED;
  reason: NoEngineReason;
  /** Safe to say to anyone in the chat. */
  user_message: string;
  /** For the owner only (the agent's `error` field), never the contact. */
  owner_action: string;
  connect_url: typeof CONNECT_WHATSAPP_URL;
  report_gap: false;
}

const AGENT_NO_ENGINE_USER_MESSAGE = "WhatsApp isn't connected right now, so I can't do this at the moment.";

const AGENT_NO_ENGINE_OWNER_ACTIONS: Record<NoEngineReason, string> = {
  no_engine:
    `Connect WhatsApp: open WhatsApp Web in Chrome with the Blueticks extension, or reconnect your Gateway at ${CONNECT_WHATSAPP_URL}.`,
  gateway_reconnecting:
    `Your WhatsApp Gateway is reconnecting. If it is not back in a few minutes, check it at ${CONNECT_WHATSAPP_URL}.`,
};

export function agentNoEngineBody(reason: NoEngineReason): AgentNoEngineBody {
  return {
    status: 503,
    code: NO_ENGINE_CONNECTED,
    reason,
    user_message: AGENT_NO_ENGINE_USER_MESSAGE,
    owner_action: AGENT_NO_ENGINE_OWNER_ACTIONS[reason],
    connect_url: CONNECT_WHATSAPP_URL,
    report_gap: false,
  };
}

/**
 * #995 — `engine.status` with an empty engine list. The tool itself can only say "none online" (an empty list is also what
 * a restarting Gateway or an unreachable broker produces), so it emits `none_online`; the MCP service then resolves
 * the real cause and swaps in one of the other reasons.
 */
export type EngineStatusNoneReason = NoEngineReason | "none_online" | "presence_unknown";

export interface EngineStatusNoneBody {
  connected: false;
  engines: [];
  reason: EngineStatusNoneReason;
  /** Owner-facing (an MCP client's user at a keyboard), or the neutral line. */
  message?: string;
  /** Safe to say as is: an agent's chat line, or (MCP client, nothing connected) the onboarding to relay. */
  user_message?: string;
  /** Agent sessions only: for the owner, never the contact. */
  owner_action?: string;
  connect_url?: string;
  report_gap?: false;
  /** MCP client, nothing connected (DEV-O): what works meanwhile and what to do next. */
  takes?: string;
  works_without_whatsapp?: string;
  next_step?: string;
}

const ENGINE_STATUS_NONE_ONLINE = "No WhatsApp engine is online for this account right now.";
const ENGINE_STATUS_UNKNOWN =
  "Could not check whether a WhatsApp engine is online right now. Do not tell the user it is disconnected; try again shortly.";

export function engineStatusNoneBody(reason: EngineStatusNoneReason, agent = false, onboarding?: NoEngineOnboarding): EngineStatusNoneBody {
  const base: Pick<EngineStatusNoneBody, "connected" | "engines"> = { connected: false, engines: [] };
  if (reason === "none_online") return { ...base, reason, message: ENGINE_STATUS_NONE_ONLINE };
  if (reason === "presence_unknown") {
    return agent
      ? { ...base, reason, user_message: "I can't check WhatsApp right now, so I can't do this at the moment.", report_gap: false }
      : { ...base, reason, message: ENGINE_STATUS_UNKNOWN };
  }
  if (agent) {
    const a = agentNoEngineBody(reason);
    return { ...base, reason, user_message: a.user_message, owner_action: a.owner_action, connect_url: a.connect_url, report_gap: false };
  }
  const b = noEngineBody(reason, onboarding);
  const str = (k: string): string | undefined => (typeof b[k] === "string" ? (b[k] as string) : undefined);
  if (reason === "gateway_reconnecting") return { ...base, reason, message: str("message"), connect_url: str("connect_url") };
  // A status check is the place to learn how to connect: the same onboarding as the failed call, but it is not an error.
  return {
    ...base,
    reason,
    message: str("message"),
    connect_url: str("connect_url"),
    user_message: str("user_message"),
    takes: str("takes"),
    works_without_whatsapp: str("works_without_whatsapp"),
    next_step: "Tell the user `user_message` in their own language, with `connect_url` as a link on its own line. Do not call chat, contact, group or send tools until they say it is connected; then check this status once.",
  };
}

export function agentNoEngineResult(reason: NoEngineReason): ToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(agentNoEngineBody(reason)) }] };
}

/** DEV-AN: the agent's no-engine answer for a licence-blocked owner. The contact line is the same neutral one. */
export function agentAlwaysOnStoppedBody(cause: AlwaysOnStoppedCause, planUrl: string): Record<string, unknown> {
  return {
    status: 503,
    code: NO_ENGINE_CONNECTED,
    reason: ALWAYS_ON_STOPPED_REASON,
    cause,
    user_message: AGENT_NO_ENGINE_USER_MESSAGE,
    owner_action: `${ALWAYS_ON_STOPPED_WHY[cause]} ${ALWAYS_ON_RESUME} ${planUrl}`,
    plan_url: planUrl,
    connect_url: planUrl,
    report_gap: false,
  };
}

export function agentAlwaysOnStoppedResult(cause: AlwaysOnStoppedCause, planUrl: string): ToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(agentAlwaysOnStoppedBody(cause, planUrl)) }] };
}

/** DEV-AN: `engine.status` with nothing online for a licence-blocked owner: the cause, not the connect onboarding. */
export function engineStatusAlwaysOnStoppedBody(s: AlwaysOnStopped, agent = false): Record<string, unknown> {
  const base = { connected: false, engines: [], reason: ALWAYS_ON_STOPPED_REASON, cause: s.cause, plan_url: s.planUrl };
  if (agent) {
    const a = agentAlwaysOnStoppedBody(s.cause, s.planUrl);
    return { ...base, user_message: a.user_message, owner_action: a.owner_action, connect_url: s.planUrl, report_gap: false };
  }
  const b = alwaysOnStoppedBody(s);
  return {
    ...base,
    message: b.message,
    connect_url: s.planUrl,
    user_message: b.user_message,
    works_without_whatsapp: b.works_without_whatsapp,
    next_step: "Tell the user `user_message` in their own language, with `plan_url` as a link on its own line. Connecting WhatsApp again cannot help, so never suggest it, and do not call chat, contact, group or send tools.",
  };
}

/** `data.code` of a Feathers-shaped error: the engine / dispatch code callEngineTool attaches. */
function dataCodeOf(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const data = (err as { data?: unknown }).data;
  if (!data || typeof data !== "object") return undefined;
  const code = (data as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/**
 * callEngineTool's presence gate: zero engines online, nothing was published
 * (`Unavailable` with `data.code: 'no_engine_online'`). The /v1 REST envelope does
 * not expose `data.code`, so only the in-process (Feathers) shape carries it.
 */
function isNoEngineOnline(err: unknown): boolean {
  return dataCodeOf(err) === "no_engine_online";
}

/**
 * DEV-BD: engine-dispatch stamps `data.engineLinkDown` on a `no_engine_online` refusal when engines WERE online but
 * each said its WhatsApp is down (logged out / stream disconnected), so the #2329 router dispatched nothing. That is
 * an engine-not-ready state, not "no engine": answer it as such. Undefined for a truly absent engine.
 */
function engineLinkDownReason(err: unknown): EngineNotReadyReason | undefined {
  if (!isNoEngineOnline(err)) return undefined;
  const data = (err as { data?: unknown }).data;
  const v: unknown = data && typeof data === "object" ? (data as { engineLinkDown?: unknown }).engineLinkDown : undefined;
  if (v === undefined || v === null) return undefined;
  return v === "logged_out" ? "unpaired" : v === "disconnected" ? "disconnected" : "unknown";
}

/** An engine IS online but its WhatsApp is not ready: unpaired / QR showing / still syncing. */
export const ENGINE_NOT_READY = "engine_not_ready";

/** The engine is online but did not answer in time (engine-dispatch GatewayTimeout, incl. `ambiguous`). */
export const ENGINE_TIMEOUT = "engine_timeout";

/** The retry hint for a transient engine state (sync in progress, a slow engine). */
export const ENGINE_RETRY_AFTER_SEC = 60;

export type EngineNotReadyReason = "unpaired" | "syncing" | "disconnected" | "unknown";

/** WhatsApp Web `AppState.state` values that mean "no linked device" (QR showing or expired). */
const UNPAIRED_STATES: ReadonlySet<string> = new Set(["UNPAIRED", "UNPAIRED_IDLE"]);
/** Values that mean "linking / opening / connected, sync not done". */
const SYNCING_STATES: ReadonlySet<string> = new Set(["OPENING", "PAIRING", "CONNECTED"]);

/**
 * Which not-ready state the engine reported, from its message text (the code alone is
 * one `not_connected` for all of them):
 *   extension / Chrome Gateway — wa-sync-guard.ts embeds `(state=<AppState.state>, …)`;
 *   Baileys pod — the read gate says "initial WhatsApp sync not finished".
 * Anything else (e.g. the pod's "Socket not ready") is `unknown`.
 */
export function classifyEngineNotReady(message: string): EngineNotReadyReason {
  const state = /\bstate=([A-Z_]+)/.exec(message)?.[1];
  if (state !== undefined && UNPAIRED_STATES.has(state)) return "unpaired";
  if (state !== undefined && SYNCING_STATES.has(state)) return "syncing";
  if (/initial WhatsApp sync not finished/i.test(message)) return "syncing";
  return "unknown";
}

const ENGINE_NOT_READY_MESSAGES: Record<EngineNotReadyReason, string> = {
  unpaired:
    `WhatsApp is not linked to this Blueticks account right now (it is waiting for a QR scan), so this could not be done. ` +
    `Tell the user to link WhatsApp at ${CONNECT_WHATSAPP_URL} and then try again.`,
  syncing:
    `WhatsApp is connected but still syncing, so this could not be done yet. ` +
    `Retry in about ${ENGINE_RETRY_AFTER_SEC} seconds.`,
  disconnected:
    `The Blueticks engine is online but its WhatsApp lost its connection (usually the phone or the computer is offline), ` +
    `so this could not be done. Retry in about ${ENGINE_RETRY_AFTER_SEC} seconds; if it keeps failing, tell the user to ` +
    `check that their phone is online and WhatsApp Web is open and connected (${CONNECT_WHATSAPP_URL}).`,
  unknown:
    `WhatsApp is connected to Blueticks but not ready right now. Retry in about ${ENGINE_RETRY_AFTER_SEC} seconds; ` +
    `if it keeps failing, tell the user to check their connection at ${CONNECT_WHATSAPP_URL}.`,
};

export function engineNotReadyResult(reason: EngineNotReadyReason, detail?: string): ToolResult {
  return wrap({
    status: 503,
    code: ENGINE_NOT_READY,
    reason,
    message: ENGINE_NOT_READY_MESSAGES[reason],
    ...(reason !== "syncing" ? { connect_url: CONNECT_WHATSAPP_URL } : {}),
    ...(reason !== "unpaired" ? { retry_after_sec: ENGINE_RETRY_AFTER_SEC } : {}),
    ...(detail ? { detail } : {}),
  });
}

/** `not_connected` (contract taxonomy) or the pre-contract `NO_WHATSAPP_CONNECTION`. */
function isEngineNotReady(err: unknown): boolean {
  const code = dataCodeOf(err);
  return code === "not_connected" || code === "NO_WHATSAPP_CONNECTION";
}

/** engine-dispatch's GatewayTimeout: FeathersError(message, 'gateway-timeout', 504, 'GatewayTimeout'). */
function isEngineTimeout(err: unknown): boolean {
  if (!isFeathersErrorLike(err) || err.code !== 504) return false;
  return err.name === "gateway-timeout" || err.className === "GatewayTimeout";
}

/**
 * Could the timed-out command have run anyway? engine-dispatch stamps `data.readOnly` from its
 * READ_ONLY_COMMANDS list. Only a timeout it marks read-only is safe to retry: the engine's
 * `ambiguous` (send outcome unknown) and a timeout with no command info both count as maybe-run.
 */
function timeoutMayHaveExecuted(err: unknown): boolean {
  const data = (err as { data?: unknown }).data;
  if (!data || typeof data !== "object") return true;
  const d = data as { code?: unknown; readOnly?: unknown };
  return d.code === "ambiguous" || d.readOnly !== true;
}

export function engineTimeoutResult(detail?: string, mayHaveExecuted = true, reason = "engine_no_reply"): ToolResult {
  if (mayHaveExecuted) {
    return wrap({
      status: 504,
      code: ENGINE_TIMEOUT,
      reason,
      message:
        `Do NOT resend until you've confirmed it did not go through (check the chat or the scheduled-message status): ` +
        `the user's WhatsApp did not answer in time, so this may have been done anyway.`,
      may_have_executed: true,
      ...(detail ? { detail } : {}),
    });
  }
  return wrap({
    status: 504,
    code: ENGINE_TIMEOUT,
    reason,
    message: `The user's WhatsApp did not answer in time. Retry in about ${ENGINE_RETRY_AFTER_SEC} seconds.`,
    retry_after_sec: ENGINE_RETRY_AFTER_SEC,
    ...(detail ? { detail } : {}),
  });
}

/** #590 — an earlier attempt of this same send may still be going out; nothing was sent now. */
export const SEND_IN_FLIGHT = "send_in_flight";

/** The direct-send lease (lib/direct-send-idempotency.ts DIRECT_SEND_LEASE_MS), for a 409 without a hint. */
const SEND_IN_FLIGHT_FALLBACK_SEC = 240;

/**
 * The direct send's in-flight 409: `send_in_flight` (an identical un-keyed retry) or
 * `idempotency_in_flight` (same Idempotency-Key), with `data.retryAfterSec`.
 */
function sendInFlightRetryAfter(err: unknown): number | undefined {
  if (!isFeathersErrorLike(err) || err.code !== 409) return undefined;
  const code = dataCodeOf(err);
  if (code !== SEND_IN_FLIGHT && code !== "idempotency_in_flight") return undefined;
  const hint = (err.data as { retryAfterSec?: unknown }).retryAfterSec;
  return typeof hint === "number" && hint > 0 ? hint : SEND_IN_FLIGHT_FALLBACK_SEC;
}

export function sendInFlightResult(retryAfterSec: number): ToolResult {
  return wrap({
    status: 409,
    code: SEND_IN_FLIGHT,
    reason: SEND_IN_FLIGHT,
    message:
      `Nothing was sent now: an earlier attempt of this same message may still be going out. ` +
      `Wait ${retryAfterSec} seconds, then repeat the same call unchanged; it will confirm the earlier send or send it once. ` +
      `Do NOT change the text to get around this.`,
    retry_after_sec: retryAfterSec,
    sent: false,
  });
}

/** #2157 — the engine could not fetch a send's media in time; nothing was sent. */
export const MEDIA_UNREACHABLE = "media_unreachable";

function isMediaUnreachable(err: unknown): boolean {
  return isFeathersErrorLike(err) && err.code === 502 && dataCodeOf(err) === MEDIA_UNREACHABLE;
}

export function mediaUnreachableResult(): ToolResult {
  return wrap({
    status: 502,
    code: MEDIA_UNREACHABLE,
    reason: MEDIA_UNREACHABLE,
    message:
      `Nothing was sent: the WhatsApp engine could not fetch the message's media in time. ` +
      `Retry the same call. If the user gave a media URL, check that it is reachable.`,
    sent: false,
  });
}

/**
 * The `code` / `status` / `reason` of an error ToolResult, for analytics (#496). Reads both
 * the toolErrorResult shape (`code`) and the scope / agent-caps refusals (`error`).
 * `{}` for a success or a body that isn't a JSON object.
 */
/** Most zod issues one failed call records. */
const MAX_VALIDATION_ISSUES = 5;
/** Longest `custom` message kept (our own static text; the cap is a guard, not a filter). */
const MAX_CUSTOM_MESSAGE = 200;

/** One zod issue of a bad_request, as the analytics record it (`message` only for `custom`). */
export interface ValidationIssue {
  path: string;
  code: string;
  message?: string;
}

/**
 * The zod issues behind a bad_request (#496), so an AI client's refusal says WHICH field failed and
 * WHY. Paths keep only schema-owned segments: an identifier-shaped or numeric segment is kept, any
 * other client-supplied key becomes `(field)`. The message is kept only for a `custom` issue, because
 * that text is written in our schema; zod's other messages can echo a client value ("received 'x'"),
 * so they are never recorded. Capped at {@link MAX_VALIDATION_ISSUES}.
 */
export function validationIssuesOf(details: unknown): ValidationIssue[] {
  if (!Array.isArray(details)) return [];
  const list: readonly unknown[] = details;
  const out: ValidationIssue[] = [];
  for (const d of list) {
    if (out.length >= MAX_VALIDATION_ISSUES) break;
    if (typeof d !== "object" || d === null) continue;
    const code: unknown = Reflect.get(d, "code");
    if (typeof code !== "string" || !ZOD_CODE.test(code)) continue;
    const rawPath: unknown = Reflect.get(d, "path");
    const segments = typeof rawPath === "string" && rawPath !== "" ? rawPath.split(".") : [];
    const path = segments.length === 0
      ? "(root)"
      : segments.map((seg) => (FIELD_NAME.test(seg) || /^\d{1,3}$/.test(seg) ? seg : "(field)")).join(".");
    const message: unknown = Reflect.get(d, "message");
    out.push(
      code === "custom" && typeof message === "string"
        ? { path, code, message: message.slice(0, MAX_CUSTOM_MESSAGE) }
        : { path, code },
    );
  }
  return out;
}

export function readToolError(result: ToolResult): { code?: McpErrorCode; status?: number; reason?: string; unrecognizedKeys?: string[]; validationIssues?: ValidationIssue[] } {
  if (!result.isError) return {};
  let body: unknown;
  try {
    body = JSON.parse(toolText(result.content[0]));
  } catch {
    // A failure whose body is not JSON still counts: `unparsed_error`, never a null code.
    return { code: "unparsed_error" };
  }
  if (!body || typeof body !== "object") return { code: "unparsed_error" };
  const b = body as { code?: unknown; error?: unknown; status?: unknown; reason?: unknown; details?: unknown; message?: unknown };
  const raw = typeof b.code === "string" ? b.code : typeof b.error === "string" ? b.error : undefined;
  const status = typeof b.status === "number" ? b.status : undefined;
  const code = classifyMcpError(raw, status);
  // #1417: a hand-thrown 400 (no issue list) is named from its static message, for the event/log only. The
  // response body is untouched; a message the table does not know stays `no_details`.
  const reason = typeof b.reason === "string" ? b.reason : code === "bad_request" ? namedBadRequestReason(b.details, b.message) : undefined;
  const unrecognizedKeys = code === "bad_request" ? unrecognizedKeyNames(b.details) : [];
  const validationIssues = code === "bad_request" ? validationIssuesOf(b.details) : [];
  return {
    code,
    ...(status !== undefined ? { status } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(unrecognizedKeys.length > 0 ? { unrecognizedKeys } : {}),
    ...(validationIssues.length > 0 ? { validationIssues } : {}),
  };
}

/** Most key names one failed call records. */
const MAX_UNRECOGNIZED_KEYS = 10;

/**
 * The NAMES of the keys a schema refused (zod `unrecognized_keys`), so a drifting client shows up
 * as "sends `media_caption`" rather than "(root):unrecognized_keys". Names only, never values. A
 * key name is client text, so only identifier-shaped names are kept (the same FIELD_NAME gate as
 * badRequestReason); anything else is dropped, not masked. Deduped, sorted, capped.
 */
export function unrecognizedKeyNames(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  const list: readonly unknown[] = details;
  const names = new Set<string>();
  for (const d of list) {
    if (typeof d !== "object" || d === null) continue;
    const code: unknown = Reflect.get(d, "code");
    const keys: unknown = Reflect.get(d, "keys");
    if (code !== "unrecognized_keys" || !Array.isArray(keys)) continue;
    const keyList: readonly unknown[] = keys;
    for (const k of keyList) if (typeof k === "string" && FIELD_NAME.test(k)) names.add(k);
  }
  return [...names].sort().slice(0, MAX_UNRECOGNIZED_KEYS);
}

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const ZOD_CODE = /^[a-z_]{1,40}$/;

function namedBadRequestReason(details: unknown, message: unknown): string {
  const reason = badRequestReason(details);
  if (reason !== "no_details") return reason;
  const named = reasonForThrown(message, undefined);
  return named === "unlabeled" ? reason : named;
}

/**
 * Which check refused a bad_request, so the analytics can split them. It never carries a value, so
 * it is built only from things the schema owns: a validation issue is its TOP-LEVEL field and zod
 * code (`sendAt:invalid_date`, `items.…:invalid_type`). Deeper segments are dropped because a
 * z.record key is client text. Any other refusal is `unclassified`: messages interpolate client
 * values in ways no mask can catch, so they are never recorded. A throw site that wants its own
 * bucket sets a static `reason` on the result body.
 */
export function badRequestReason(details: unknown): string {
  // No issue list at all: a hand-thrown BadRequest (message only). Named so it stops hiding in `unclassified`.
  if (!Array.isArray(details) || details.length === 0) return "no_details";
  const first = details[0] as { path?: unknown; code?: unknown; message?: unknown } | undefined;
  if (!first || typeof first.code !== "string" || !ZOD_CODE.test(first.code)) return "malformed_issue";
  const segments = typeof first.path === "string" && first.path !== "" ? first.path.split(".") : [];
  const head = segments[0];
  const top = head === undefined ? "(root)" : FIELD_NAME.test(head) ? head : "(field)";
  const base = `${top}${segments.length > 1 ? ".…" : ""}:${first.code}`;
  // A `custom` refinement is named by its own schema-owned message (the same text validationIssuesOf records).
  if (first.code === "custom" && typeof first.message === "string") {
    const slug = slugOfCustomMessage(first.message);
    if (slug) return `${base}:${slug}`;
  }
  return base;
}

const POLICY_DENY_CODE_SET: ReadonlySet<string> = new Set(POLICY_DENY_CODES);

/** #1101 S3: the engine refused by policy (e.g. the Cloud API 24h window closed); nothing was sent. */
function policyDenyCodeOf(err: unknown): string | undefined {
  const code = dataCodeOf(err);
  return code !== undefined && POLICY_DENY_CODE_SET.has(code) && isFeathersErrorLike(err) ? code : undefined;
}

const AmbiguousCandidates = z.array(z.object({ numberId: z.string(), phoneNumber: z.string() })).min(1);

/**
 * #1967: several of the account's WhatsApp numbers hold the object. The v1 message names the REST params
 * (numberId / phone); the MCP tools take one `number` (a numberId or a phone), so say that and list the numbers.
 */
function ambiguousNumberBody(err: unknown): Record<string, unknown> | undefined {
  if (dataCodeOf(err) !== "AMBIGUOUS_NUMBER" || !isFeathersErrorLike(err)) return undefined;
  const raw: unknown = err.data && typeof err.data === "object" ? Reflect.get(err.data, "candidates") : undefined;
  const parsed = AmbiguousCandidates.safeParse(raw);
  if (!parsed.success) return undefined;
  return {
    status: err.code,
    code: "conflict",
    reason: "ambiguous_number",
    message: "Several WhatsApp numbers have this. Retry with `number` set to the numberId or phoneNumber of one of the candidates.",
    candidates: parsed.data,
  };
}

const EngineNotOnlineRequested = z.union([
  z.string(),
  z.object({ engine: z.string().optional(), engineId: z.string().optional(), numberId: z.string().optional() }),
]);
const OnlineEngines = z.array(z.object({ id: z.string(), type: z.string(), numberId: z.string().optional() }));

/**
 * #1103: a 409 ENGINE_NOT_ONLINE (the call named a number / engine / engine_id with no engine online for it) used to
 * reach the model as only "Requested engine is not online": the generic Feathers branch drops `data`, so the
 * `requested` target and the `onlineEngines` the v1 error carries were lost (14d prod: 1,383, 102 owners). Keep them
 * (ids and types only, no content) and say how to retry. The code / status / reason stay as before for telemetry.
 */
function engineNotOnlineBody(err: unknown): Record<string, unknown> | undefined {
  if (dataCodeOf(err) !== "ENGINE_NOT_ONLINE" || !isFeathersErrorLike(err)) return undefined;
  const data = err.data && typeof err.data === "object" ? err.data : {};
  const requested = EngineNotOnlineRequested.safeParse(Reflect.get(data, "requested"));
  const online = OnlineEngines.safeParse(Reflect.get(data, "onlineEngines"));
  const numberNamed = requested.success && typeof requested.data === "object" && requested.data.numberId !== undefined && requested.data.engineId === undefined;
  const what = numberNamed ? "That WhatsApp number has no engine online right now." : "The requested engine is not online.";
  // An empty list can also mean the presence lookup failed (engine-target.ts), so never conclude "all offline" from it.
  const pinOne = online.success && online.data.length > 0 ? ", or pin one of online_engines (its `id` as engine_id)" : "";
  const retry = ` Retry without \`number\`, \`engine\` and \`engine_id\` to use whichever connection is online${pinOne}.` +
    " If that also fails, tell the user to check the WhatsApp connection.";
  return {
    status: err.code,
    code: "conflict",
    reason: "engine_not_online",
    message: what + retry,
    ...(requested.success ? { requested: requested.data } : {}),
    ...(online.success ? { online_engines: online.data } : {}),
  };
}

export function toolErrorResult(err: unknown): ToolResult {
  const ambiguous = ambiguousNumberBody(err);
  if (ambiguous !== undefined) return wrap(ambiguous);
  const engineNotOnline = engineNotOnlineBody(err);
  if (engineNotOnline !== undefined) return wrap(engineNotOnline);
  const policyCode = policyDenyCodeOf(err);
  if (policyCode !== undefined && isFeathersErrorLike(err)) {
    return wrap({ status: err.code, code: policyCode, message: err.message, sent: false });
  }
  const linkDown = engineLinkDownReason(err);
  if (linkDown !== undefined) {
    const message = (err as { message?: unknown }).message;
    return engineNotReadyResult(linkDown, typeof message === "string" && message ? message : undefined);
  }
  if (isNoEngineOnline(err)) return noEngineConnectedResult();
  if (isEngineNotReady(err)) {
    const message = (err as { message?: unknown }).message;
    const text = typeof message === "string" ? message : "";
    return engineNotReadyResult(classifyEngineNotReady(text), text || undefined);
  }
  if (isEngineTimeout(err)) {
    const message = (err as { message?: unknown }).message;
    return engineTimeoutResult(
      typeof message === "string" && message ? message : undefined,
      timeoutMayHaveExecuted(err),
      reasonForThrown(message, isFeathersErrorLike(err) ? err.data : undefined),
    );
  }
  const inFlightRetryAfter = sendInFlightRetryAfter(err);
  if (inFlightRetryAfter !== undefined) return sendInFlightResult(inFlightRetryAfter);
  if (isMediaUnreachable(err)) return mediaUnreachableResult();
  if (isApiErrorLike(err)) {
    return wrap(withDetails({
      status: err.statusCode ?? 500,
      code: err.code ?? "api_error",
      message: err.message,
      request_id: err.requestId ?? null,
      ...reasonFields(err.statusCode, err.message, undefined),
    }, err));
  }
  if (isBluetickErrorLike(err)) {
    return wrap(withDetails({
      status: err.statusCode ?? 500,
      code: err.code ?? "client_error",
      message: err.message,
      ...reasonFields(err.statusCode, err.message, undefined),
    }, err));
  }
  if (isFeathersErrorLike(err)) {
    // Map either `className` (kebab-case in stock Feathers errors) or
    // `name` (PascalCase like 'NotFound', 'GatewayTimeout') down to a
    // single snake_case public `code`. Some custom subclasses pass the
    // args flipped (kebab in `name`, Pascal in `className`) — handle
    // both. Status comes straight from `code`.
    const raw = err.className ?? err.name;
    const code = raw
      .replace(/-/g, "_")                               // kebab → snake
      .replace(/([a-z\d])([A-Z])/g, "$1_$2")            // PascalCase → snake_Case
      .toLowerCase();
    // A /v1 zod BadRequest carries its issues in `data.details` (Feathers' data arg), not `details`.
    const dataDetails = (err.data as { details?: unknown } | undefined)?.details;
    return wrap(withDetails({
      status: err.code,
      code,
      message: err.message,
      ...reasonFields(err.code, err.message, err.data),
    }, { details: (err as { details?: unknown[] }).details ?? (Array.isArray(dataDetails) ? dataDetails : undefined) }));
  }
  if (err instanceof Error) {
    // eslint-disable-next-line no-console
    console.error("[mcp] unexpected error:", err);
    return wrap({ status: 500, code: "internal_error", message: err.message });
  }
  return wrap({ status: 500, code: "internal_error", message: String(err) });
}

/** `{ reason }` for the statuses that used to be unnamed (#514); nothing for the rest. */
function reasonFields(status: number | undefined, message: string, data: unknown): { reason?: string } {
  return status !== undefined && REASON_STATUSES.has(status) ? { reason: reasonForThrown(message, data) } : {};
}

function withDetails(body: Record<string, unknown>, err: { details?: unknown[] }): Record<string, unknown> {
  if (Array.isArray(err.details) && err.details.length > 0) {
    return { ...body, details: err.details };
  }
  return body;
}

function wrap(body: Record<string, unknown>): ToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}
