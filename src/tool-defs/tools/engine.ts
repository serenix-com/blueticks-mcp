import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { engineStatusNoneBody, toolErrorResult, type ToolResult } from "../errors";

const Empty = z.object({}).strict();

const actions = {
  status: Empty,
  logout: Empty,
  reload: Empty,
};

type EngineInput = { action: keyof typeof actions };

/**
 * `engine.status` with an empty engine list: a normal result (status is a probe, not a failure). It only says "none
 * online": an empty list is also a restarting Gateway or an unreachable broker, so the connect hint is added by the
 * MCP service once it has checked which one it is.
 */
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
    "",
    "Examples:",
    "  - status: 'is WhatsApp connected?'",
    "  - logout: 'log my engine out so I can scan a different QR'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  // Per-action argument schemas (clients that expose one tool per action).
  actionSchemas: actions,
  annotations: {
    status: { readOnlyHint: true },
    logout: { destructiveHint: true },
    reload: { destructiveHint: true },
  },
  async dispatch(input: EngineInput, client: Pick<BlueticksSurface, "engines">): Promise<ToolResult> {
    try {
      let data: unknown;
      switch (input.action) {
        case "status":
          data = await client.engines.status();
          // An empty list means no engine is online. Say so instead of handing the model a bare `[]`
          // that reads like a healthy "nothing to report".
          if (Array.isArray(data) && data.length === 0) data = noEngineStatus();
          break;
        case "logout":
          data = await client.engines.logout();
          break;
        case "reload":
          data = await client.engines.reload();
          break;
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default engineTool;
