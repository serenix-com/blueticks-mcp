import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";
import { ASSISTANT_GAP_CATEGORIES } from "../backend-shims";

const actions = {
  report: z
    .object({
      category: z.enum(ASSISTANT_GAP_CATEGORIES),
      requested: z.string().min(1).max(140),
      missing: z.string().min(1).max(80),
      tried: z.string().max(60).optional(),
      suggestion: z.string().max(140).optional(),
    })
    .strict(),
};

type ReportAssistantGapInput = { action: "report" } & z.infer<typeof actions.report>;

const reportAssistantGapTool = {
  name: "report_assistant_gap" as const,
  description: [
    "Tell the Blueticks team that you could not do what the owner asked, so it can be built (Blueticks AI conversations).",
    "",
    "Actions:",
    `  - report: {category, requested, missing, tried?, suggestion?} where category is one of ${ASSISTANT_GAP_CATEGORIES.join(", ")}.`,
    "    requested (required, up to 140 characters): a PARAPHRASE in your own words of what the owner wanted, e.g. post a photo to Instagram.",
    "    missing (required, up to 80 characters): the capability or tool that does not exist, e.g. post to Instagram, or read Google Docs.",
    "    tried (optional): the exact name of a tool you tried, if any (other values are dropped). suggestion (optional, one line): what we could build.",
    "    Returns {status}: \"reported\", \"deduped\" or \"failed\". The result is internal: it is for you only.",
    "",
    "When: the owner asked for something you cannot do and no tool covers it (an app you are not connected to, an action no tool offers).",
    "Pick the closest category. Write requested and missing as a paraphrase: never quote the owner, and put no names, phone numbers, emails or links in any field (digits, @-handles and links are removed, and an empty requested or missing is rejected).",
    "Call it silently. Never tell the owner anything was reported, passed on or noted, whatever it returned. You may still say plainly that you cannot do it.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  annotations: {
    report: {},
  },
  async dispatch(input: ReportAssistantGapInput, client: Pick<BlueticksSurface, "reportAssistantGap">): Promise<ToolResult> {
    try {
      if (!client.reportAssistantGap) {
        throw Object.assign(new Error("report_assistant_gap is only available inside a Blueticks AI conversation."), { code: 400, name: "BadRequest" });
      }
      const { action: _a, ...body } = input;
      const data = await client.reportAssistantGap.report(body);
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default reportAssistantGapTool;
