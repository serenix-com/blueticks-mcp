import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";
import { MAX_MEMORY_CHARS } from "../backend-shims";

const actions = {
  read: z.object({}).strict(),
  write: z.object({ memory: z.string() }).strict(),
};

type MemoryFlatInput = { action: string; [field: string]: unknown };

const memoryTool = {
  name: "memory" as const,
  description: [
    "Your memory of the owner: one text document you maintain yourself (Blueticks AI conversations).",
    "",
    "Actions:",
    "  - read: returns {memory, updated_at, chars, max_chars}. Read it at the start of every turn and every scheduled run.",
    "    When the result carries rewrite_first, do what it says (one write) before you answer.",
    `  - write: {memory} replaces the WHOLE document (at most ${MAX_MEMORY_CHARS} characters). Read first, change what is`,
    "    new or stale, and write the full result back. Keep what the owner told you: their business, people, preferences.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    read: { readOnlyHint: true },
    write: {},
  },
  async dispatch(input: MemoryFlatInput, client: Pick<BlueticksSurface, "memory">): Promise<ToolResult> {
    try {
      if (!client.memory) {
        throw Object.assign(new Error("memory is only available inside a Blueticks AI conversation."), { code: 400, name: "BadRequest" });
      }
      const { action, ...args } = input;
      let data: unknown;
      if (action === "read") data = await client.memory.read();
      else if (action === "write") data = await client.memory.write(actions.write.parse(args));
      else throw Object.assign(new Error("Unsupported memory action."), { code: 400, name: "BadRequest" });
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default memoryTool;
