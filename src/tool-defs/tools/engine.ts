import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { foldFromIntoNumber, writeTarget } from "./chats";
import { engineStatusNoneBody, toolErrorResult, type ToolResult } from "../errors";

const Empty = z.object({}).strict();

const Target = z
  .object({
    from: z.string().trim().min(1).max(64).optional(),
    number: z.string().trim().min(1).max(32).optional(),
    engine: z.enum(["gateway", "regular"]).optional(),
    engine_id: z.string().min(1).max(200).optional(),
  })
  .strict();

const actions = {
  status: Empty,
  logout: Target,
  reload: Target,
};

type EngineInput = { action: keyof typeof actions } & z.infer<typeof Target>;

export function noEngineStatus() {
  return engineStatusNoneBody("none_online");
}

const engineTool = {
  name: "engine" as const,
  description: [
    "Inspect or control the WhatsApp engine connected to this account.",
    "Available actions:",
    "  - status: returns one entry per online engine ({id, type, connected, state, stream, has_synced}); with none online it returns {connected:false, engines:[], reason}",
    "  - logout: signs the engine out of WhatsApp Web (destructive)",
    "  - reload: hard-reloads the engine (destructive). Needs a connected engine and returns no_engine_connected otherwise; if none is online, reload cannot help — ask the user to open WhatsApp / re-link instead of retrying.",
    "Accounts with more than one WhatsApp number: logout and reload take `number` (or `from`) or `engine_id` to say which one. logout without it is refused (AMBIGUOUS_NUMBER, with the numbers) when several are online. The answer's `number` says which one acted.",
    "",
    "Examples:",
    "  - status: 'is WhatsApp connected?'",
    "  - logout: 'log my engine out so I can scan a different QR'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    status: { readOnlyHint: true },
    logout: { destructiveHint: true },
    reload: { destructiveHint: true },
  },
  async dispatch(input: EngineInput, client: Pick<BlueticksSurface, "engines">): Promise<ToolResult> {
    try {
      const clash = foldFromIntoNumber(input);
      if (clash) return clash;
      let data: unknown;
      switch (input.action) {
        case "status":
          data = await client.engines.status();
          if (Array.isArray(data) && data.length === 0) data = noEngineStatus();
          break;
        case "logout":
          data = await client.engines.logout(...writeTarget(input));
          break;
        case "reload":
          data = await client.engines.reload(...writeTarget(input));
          break;
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default engineTool;
