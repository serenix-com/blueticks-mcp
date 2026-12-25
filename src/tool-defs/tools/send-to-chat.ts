import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";
import { SEND_TO_CHAT_TEXT_MAX } from "../backend-shims";

// #2068. `send.chat_id` is caps-scoped to the chats the agent's send list names, so a call naming any other chat is
// refused at the caps gate (and again by the service, against the live settings).
// #2203: `media_key` + `source_chat_id` forward an image. The names are deliberately NOT ones the caps gate reads as
// targets (agent-caps.ts extractResourceIds): the source is checked by the service against the agent's READ grant.
const actions = {
  targets: z.object({}).strict(),
  send: z.object({
    chat_id: z.string().min(1).max(200),
    text: z.string().min(1).max(SEND_TO_CHAT_TEXT_MAX).optional(),
    media_key: z.string().min(1).max(300).optional(),
    source_chat_id: z.string().min(1).max(200).optional(),
  }).strict(), // text and/or media_key: the service refuses a send with neither.
};

type SendToChatToolInput =
  | { action: "targets" }
  | ({ action: "send" } & z.infer<typeof actions.send>);

/** What the MCP layer hands over: the flat object. */
type SendToChatFlatInput = { action: string; [field: string]: unknown };

function parseInput(input: SendToChatFlatInput): SendToChatToolInput {
  const { action, ...args } = input;
  if (action === "targets") {
    actions.targets.parse(args);
    return { action };
  }
  if (action === "send") return { action, ...actions.send.parse(args) };
  throw Object.assign(new Error("Unsupported send_to_chat action."), { code: 400, name: "BadRequest" });
}

const sendToChatTool = {
  name: "send_to_chat" as const,
  description: [
    "Send a message to one of the chats this agent is set to send to (agent sessions): e.g. an alert to a team group",
    "AND to the owner's private chat from one incoming message. Each call sends one message to one chat.",
    "",
    "Actions:",
    "  - targets: {} returns {targets: [chat_id, ...]}, the only chats you may send to.",
    `  - send: {chat_id, text} sends text (at most ${SEND_TO_CHAT_TEXT_MAX} characters) to chat_id, one of the targets.`,
    "    To forward an image you were sent: {chat_id, media_key, source_chat_id, text?}, where media_key is the image",
    "    message's key and source_chat_id the chat it came in (your own chat or one you may read); text is its caption.",
    "    Returns {queued: true, id, chat_id} (it goes out within about a minute) or {queued: false, error}.",
    "",
    "Write the message in your own words. Sending the same text to the same chat again within 10 minutes is ignored.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    targets: { readOnlyHint: true },
    send: {},
  },
  async dispatch(input: SendToChatFlatInput, client: Pick<BlueticksSurface, "sendToChat">): Promise<ToolResult> {
    try {
      if (!client.sendToChat) {
        throw Object.assign(new Error("send_to_chat is only available to agent sessions."), { code: 400, name: "BadRequest" });
      }
      const parsed = parseInput(input);
      const data = parsed.action === "targets"
        ? await client.sendToChat.targets()
        : await client.sendToChat.send({
          chat_id: parsed.chat_id,
          ...(parsed.text !== undefined ? { text: parsed.text } : {}),
          ...(parsed.media_key !== undefined ? { media_key: parsed.media_key } : {}),
          ...(parsed.source_chat_id !== undefined ? { source_chat_id: parsed.source_chat_id } : {}),
        });
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default sendToChatTool;
