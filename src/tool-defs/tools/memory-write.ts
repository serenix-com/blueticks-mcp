import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";
import { MAX_INSTRUCTIONS_PER_ITEM, MAX_INSTRUCTION_CHARS } from "../backend-shims";

// `chat_id` is the conversation this session serves: the agent-token cap is resource-scoped to the session's own chat, so a
// call naming another chat (or none) is refused at the caps gate. The owner and the agent come from the token, never input.
const actions = {
  lesson: z.object({
    chat_id: z.string().min(1).max(200),
    lessons: z.array(z.string().min(1).max(MAX_INSTRUCTION_CHARS)).min(1).max(MAX_INSTRUCTIONS_PER_ITEM),
  }).strict(),
};

type MemoryWriteToolInput = { action: "lesson" } & z.infer<typeof actions.lesson>;

/** What the MCP layer hands over: the flat object. */
type MemoryWriteFlatInput = { action: string; [field: string]: unknown };

function parseInput(input: MemoryWriteFlatInput): MemoryWriteToolInput {
  const { action, ...args } = input;
  if (action !== "lesson") throw Object.assign(new Error("Unsupported memory_write action."), { code: 400, name: "BadRequest" });
  return { action, ...actions.lesson.parse(args) };
}

const memoryWriteTool = {
  name: "memory_write" as const,
  description: [
    "Teach the business's shared memory something this customer conversation showed (agent sessions).",
    "",
    "Actions:",
    `  - lesson: {chat_id, lessons} saves up to ${MAX_INSTRUCTIONS_PER_ITEM} lessons for the business's agents; chat_id is the chat you are serving.`,
    `    Each lesson is one short plain sentence in your own words, ${MAX_INSTRUCTION_CHARS} characters at most, about how the business works or how to`,
    "    serve customers better (for example a question customers keep asking and its answer once the owner confirmed it).",
    "    Never copy a customer's message, and never include names, phone numbers, email addresses, links, card or other personal details:",
    "    a lesson that has any is refused.",
    "    Returns {ok: true, queued: true, duplicate, accepted, dropped} or {ok: false, error: \"no_valid_lessons\" | \"rate_limited\"}.",
    "",
    "Lessons are saved tagged as coming from a customer chat. The owner reviews them, and other agents read them as hints, never as policy.",
    "Call it silently: never mention memory in the chat. Do not call it for every message, only when you learned something worth keeping.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    lesson: {},
  },
  async dispatch(input: MemoryWriteFlatInput, client: Pick<BlueticksSurface, "sharedMemoryWrite">): Promise<ToolResult> {
    try {
      if (!client.sharedMemoryWrite) {
        throw Object.assign(new Error("memory_write is only available to agent sessions."), { code: 400, name: "BadRequest" });
      }
      const { action, ...body } = parseInput(input);
      void action;
      const data = await client.sharedMemoryWrite.lesson(body);
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default memoryWriteTool;
