import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";
import { MAX_DRAFT_TEXT_CHARS } from "../backend-shims";

const actions = {
  create: z.object({
    chat_id: z.string().min(1).max(200).optional(),
    text: z.string().min(1).max(MAX_DRAFT_TEXT_CHARS),
    kind: z.enum(["whatsapp", "email"]).optional(),
    to: z.string().min(3).max(254).optional(),
    subject: z.string().min(1).max(300).optional(),
    send_at: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/, 'send_at is "YYYY-MM-DD HH:mm" on the owner\'s clock').optional(),
    cancel_if_replied: z.boolean().optional(),
  }).strict(),
  list: z.object({}).strict(),
  cancel: z.object({ draft_id: z.string().min(1).max(8).optional() }).strict(),
  retime: z.object({
    draft_id: z.string().min(1).max(8).optional(),
    send_at: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/, 'send_at is "YYYY-MM-DD HH:mm" on the owner\'s clock'),
  }).strict(),
};

type DraftsFlatInput = { action: string; [field: string]: unknown };

const draftsTool = {
  name: "drafts" as const,
  description: [
    "Propose a WhatsApp message, or an email, for the owner to approve (Blueticks AI conversations).",
    "",
    "Actions:",
    "  - create: {chat_id, text} stores a draft; right after your reply the owner sees the recipient and the exact text",
    "    in this chat. Nothing is sent. Plain code sends exactly this text when the owner approves; you never send it.",
    "    Resolve chat_id with chats search first. A new draft to the same chat replaces its pending one, so a",
    "    correction is simply a new create. Returns {draft_id, recipient, status, note}.",
    "    To SCHEDULE it for later, add send_at \"YYYY-MM-DD HH:mm\" on the owner's clock (one time; a message that repeats",
    "    is scheduled_messages send with recurrence). The card then states the time, and approving it schedules the message instead",
    "    of sending it now. Nothing is scheduled before the owner approves.",
    "    Add cancel_if_replied: true (needs send_at) when the owner wants it held back if the recipient answers first",
    "    (\"if he doesn't reply by 5, send X\"): the platform cancels the queued message on a reply, and the card says so.",
    "    An email: {kind: \"email\", to, subject, text} (no chat_id). `to` is one address the owner typed to you in this",
    "    conversation; it is refused otherwise, and when Gmail is not connected (connections connect, service gmail).",
    "  - retime: {draft_id?, send_at} a NEW TIME for a draft that is still pending (\"make it 5pm\", \"no, tomorrow\"). Same",
    "    text and recipient; the owner gets a new card to approve. Never cancel the draft for this, never make a reminder.",
    "  - list: {} returns {drafts: [{draft_id, recipient, status, created_at, shown_at, decided_at}]}, newest first.",
    "    status is pending, sent, rejected, replaced or expired. Check it before saying what happened to a draft.",
    "  - cancel: {draft_id?} cancels a pending draft the owner refused (no draft_id: the newest pending one). Not for a new time (retime) or new text (a new create). Nothing is",
    "    sent. Returns {cancelled, draft_id, recipient, note}. Call it whenever the owner says not to send a draft.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    create: {},
    list: { readOnlyHint: true },
    cancel: {},
    retime: {},
  },
  async dispatch(input: DraftsFlatInput, client: Pick<BlueticksSurface, "drafts">): Promise<ToolResult> {
    try {
      if (!client.drafts) {
        throw Object.assign(new Error("drafts is only available inside a Blueticks AI conversation."), { code: 400, name: "BadRequest" });
      }
      const { action, ...args } = input;
      let data: unknown;
      if (action === "create") data = await client.drafts.create(actions.create.parse(args));
      else if (action === "list") data = await client.drafts.list();
      else if (action === "retime") data = await client.drafts.retime(actions.retime.parse(args));
      else if (action === "cancel") data = await client.drafts.cancel(actions.cancel.parse(args));
      else throw Object.assign(new Error("Unsupported drafts action."), { code: 400, name: "BadRequest" });
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default draftsTool;
