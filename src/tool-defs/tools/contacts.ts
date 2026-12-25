import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { compact } from "../surface-mapping";
import { toolErrorResult, type ToolResult } from "../errors";

const ListArgs = z
  .object({
    query: z.string().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    cursor: z.string().optional(),
    // #2150: read one of the account's WhatsApp numbers (numberId or E.164 phone) / one engine, instead of every number.
    engine: z.enum(["gateway", "regular"]).optional().describe("Read one engine TYPE: gateway (server-side pod) or regular (browser extension)."),
    engine_id: z.string().min(1).max(200).optional().describe("Exact engine clientId (from engine status `id`); wins over `engine`."),
    number: z.string().trim().min(1).max(32).optional().describe("Read one of this account's WhatsApp numbers, by its numberId or E.164 phone. 404 NUMBER_NOT_FOUND if it is not this account's; 409 NUMBER_OFFLINE if it has no engine online."),
    fanout_limit: z.number().int().min(1).optional().describe("With no number target, read at most this many of the account's numbers (default 5)."),
  })
  .strict();

const GetProfilePicArgs = z.object({ chat_id: z.string().min(3) }).strict();

// #2735: which of the owner's groups a contact is in. `complete: false` = some group's member list is not known, so
// the answer may miss a group (an agent must then ask the contact instead of trusting it).
const CommonGroupsArgs = z.object({ chat_id: z.string().min(3) }).strict();

const actions = { list: ListArgs, get_profile_picture: GetProfilePicArgs, common_groups: CommonGroupsArgs };

type ContactsInput =
  | ({ action: "list" } & z.infer<typeof ListArgs>)
  | ({ action: "get_profile_picture" } & z.infer<typeof GetProfilePicArgs>)
  | ({ action: "common_groups" } & z.infer<typeof CommonGroupsArgs>);

const contactsTool = {
  name: "contacts" as const,
  description: [
    "Read WhatsApp contacts known to the connected engine.",
    "Available actions:",
    "  - list: list contacts, optionally filtered by query (cursor pagination)",
    "  - get_profile_picture: fetch a contact's profile picture URL",
    "  - common_groups: which of the account's groups a contact (chat_id) is in: {groups:[{id,name}], total, complete}. complete:false = some group's members are not known, so the list may be missing a group: do not rely on it",
    "",
    "Examples:",
    "  - list: 'find contacts named Douglas'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  // Per-action argument schemas (clients that expose one tool per action).
  actionSchemas: actions,
  annotations: { list: { readOnlyHint: true }, get_profile_picture: { readOnlyHint: true }, common_groups: { readOnlyHint: true } },
  parse(input: unknown): ContactsInput {
    const { action, ...args } = z.object({ action: z.string() }).passthrough().parse(input);
    switch (action) {
      case "list": return { action, ...actions.list.parse(args) };
      case "get_profile_picture": return { action, ...actions.get_profile_picture.parse(args) };
      case "common_groups": return { action, ...actions.common_groups.parse(args) };
      default: throw new Error("Unsupported tool action");
    }
  },
  async dispatch(input: ContactsInput, client: BlueticksSurface): Promise<ToolResult> {
    try {
      let data: unknown;
      switch (input.action) {
        case "list": {
          const { action: _action, ...query } = input;
          data = await client.contacts.list(compact(query));
          break;
        }
        case "get_profile_picture":
          data = await client.contacts.getProfilePicture(input.chat_id);
          break;
        case "common_groups":
          data = await client.contacts.commonGroups(input.chat_id);
          break;
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default contactsTool;
