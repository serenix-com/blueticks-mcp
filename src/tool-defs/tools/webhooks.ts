import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { compact } from "../surface-mapping";
import { toolErrorResult, type ToolResult } from "../errors";
import { KNOWN_EVENT_TYPES } from "../backend-shims";
import { assertKnownEvents } from "../backend-shims";

const WebhookId = z.string().min(1);
// The backend's list (src/services/webhooks/constants.ts). `message.sent` is not a public event: the backend
// collapses internal `sent` into `message.sending`.
// Registration accepts any string; dispatch checks it against the enum so a wrong name gets a
// did-you-mean ("message.received" -> "new_message_received_webhook") instead of a zod dump.
const Event = z.string().min(1);

const ListArgs = z
  .object({ limit: z.number().int().min(1).max(200).optional(), cursor: z.string().optional() })
  .strict();
const ChatIds = z.array(z.string().min(3).max(128)).max(100);
// Names/values are validated (allowlist, injection) by the backend with an actionable message.
const Headers = z.record(z.string(), z.string());
const CreateArgs = z
  .object({
    url: z.string().url(),
    events: z.array(Event).min(1),
    description: z.string().max(120).optional(),
    chat_ids: ChatIds.optional(),
    include_status_and_channels: z.boolean().optional(),
    headers: Headers.optional(),
    test: z.boolean().optional(),
  })
  .strict();
const TestArgs = z.object({ webhook_id: WebhookId, event: Event.optional() }).strict();
const GetArgs = z.object({ webhook_id: WebhookId }).strict();
const UpdateArgs = z
  .object({
    webhook_id: WebhookId,
    url: z.string().url().optional(),
    events: z.array(Event).optional(),
    description: z.string().max(120).nullable().optional(),
    status: z.enum(["enabled", "disabled"]).optional(),
    chat_ids: ChatIds.optional(),
    include_status_and_channels: z.boolean().optional(),
    headers: Headers.nullable().optional(),
  })
  .strict();
const DeleteArgs = z.object({ webhook_id: WebhookId }).strict();

const actions = {
  list: ListArgs,
  create: CreateArgs,
  get: GetArgs,
  update: UpdateArgs,
  delete: DeleteArgs,
  test: TestArgs,
};

type WebhooksInput =
  | ({ action: "list" } & z.infer<typeof ListArgs>)
  | ({ action: "create" } & z.infer<typeof CreateArgs>)
  | ({ action: "get" } & z.infer<typeof GetArgs>)
  | ({ action: "update" } & z.infer<typeof UpdateArgs>)
  | ({ action: "delete" } & z.infer<typeof DeleteArgs>)
  | ({ action: "test" } & z.infer<typeof TestArgs>);

const webhooksTool = {
  name: "webhooks" as const,
  description: [
    "Register URLs to receive HTTPS POSTs on Blueticks events.",
    "Available actions:",
    "  - list: list webhooks",
    "  - create: register a new webhook (URL + events)",
    "  - get / update / delete: standard CRUD",
    "  - test: send one signed sample event to the webhook's url and report status, latency and a fix hint (no response body is returned)",
    `Events: ${KNOWN_EVENT_TYPES.join(", ")}.`,
    "  The *_webhook events fire on WhatsApp chat activity (a message received, a reaction, an ack, a group change,",
    "  a poll vote, an edit or deletion); the dotted ones on messages Blueticks sends, sessions and campaigns.",
    "",
    "Filters: chat_ids = only events from those chats (omit or [] = all; use ids like 15551234567@c.us or ...@g.us); include_status_and_channels:false = skip WhatsApp Status (status@broadcast) and Channel (@newsletter) traffic. A person's chat matches whether WhatsApp reports it by phone (@c.us) or as @lid; chat_ids are stored as @c.us. Both apply to chat events only; session and campaign events always pass.",
    "headers: extra headers sent on every delivery, e.g. {\"Authorization\":\"Bearer <token>\"}. Only Authorization or X-* names; the values are stored encrypted and never shown again (get/list return header_names only); signing and Blueticks headers cannot be overridden. update replaces the whole set; null removes it.",
    "Create returns signingSecret ONCE; store it. Signature headers: Blueticks-Webhook-Timestamp, Blueticks-Webhook-Signature = v1=HMAC-SHA256(secret, `${timestamp}.${rawBody}`), X-Blueticks-Signature = sha256=HMAC(secret, rawBody). Pass test:true on create to fire a test right away.",
    "Envelope: {id, type, created_at, idempotency_key?, data}. For new_message_received_webhook, data has chatId, author._serialized (the sender; there is no `from`), to, fromMe, body, type, hasMedia, timestamp (unix seconds), id._serialized. A chatId ending @broadcast is a status update and @newsletter a channel post.",
    "",
    "Examples:",
    "  - create: 'register https://my.app/hook for message.delivered events'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  annotations: {
    list: { readOnlyHint: true },
    get: { readOnlyHint: true },
    create: {},
    update: {},
    delete: { destructiveHint: true },
    test: {},
  },
  async dispatch(input: WebhooksInput, client: Pick<BlueticksSurface, "webhooks">): Promise<ToolResult> {
    try {
      let data: unknown;
      switch (input.action) {
        case "list":
          data = await client.webhooks.list(
            compact({ limit: input.limit, cursor: input.cursor }),
          );
          break;
        case "create": {
          assertKnownEvents(input.events);
          const created = await client.webhooks.create(
            {
              url: input.url,
              events: input.events,
              ...compact({
                description: input.description,
                chat_ids: input.chat_ids,
                include_status_and_channels: input.include_status_and_channels,
                headers: input.headers,
              }),
            },
          );
          data = created;
          // The personal assistant's surface answers with a card the owner approves (applied:false): nothing exists yet,
          // so there is no secret to store and nothing to test.
          if (typeof created === "object" && created !== null && "applied" in created && created.applied === false) break;
          if (input.test && typeof created === "object" && created !== null) {
            const idParse = z.object({ id: z.string() }).safeParse(created);
            let test_result: unknown;
            try {
              test_result = idParse.success ? await client.webhooks.test(idParse.data.id) : null;
            } catch (e) {
              // The secret is shown once: a failed test must never swallow the created webhook.
              test_result = { ok: false, status: null, hint: e instanceof Error ? e.message : "test failed" };
            }
            data = {
              ...created,
              signing: {
                headers: ["Blueticks-Webhook-Signature", "Blueticks-Webhook-Timestamp", "X-Blueticks-Signature"],
                scheme: "v1=HMAC-SHA256(secret, `${timestamp}.${rawBody}`)",
              },
              test_result,
              next: "Store signingSecret now; it is not shown again. Re-run with action:test to re-check.",
            };
          } else if (typeof created === "object" && created !== null) {
            data = { ...created, next: "Store signingSecret now; it is not shown again. Verify with action:test." };
          }
          break;
        }
        case "get":
          data = await client.webhooks.get(input.webhook_id);
          break;
        case "update":
          if (input.events) assertKnownEvents(input.events);
          data = await client.webhooks.update(
            input.webhook_id,
            compact({
              url: input.url,
              events: input.events,
              status: input.status,
              description: input.description,
              chat_ids: input.chat_ids,
              include_status_and_channels: input.include_status_and_channels,
              headers: input.headers,
            }),
          );
          break;
        case "test":
          if (input.event) assertKnownEvents([input.event]);
          data = await client.webhooks.test(input.webhook_id, input.event);
          break;
        case "delete":
          data = await client.webhooks.delete(input.webhook_id);
          break;
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default webhooksTool;
