import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { compact, isPlainRecord } from "../surface-mapping";
import { toolErrorResult, type ToolResult } from "../errors";
import { foldFromIntoNumber, writeTarget } from "./chats";

const GroupId = z.string().min(3);

const TargetArgs = {
  from: z.string().trim().min(1).max(64).optional(),
  number: z.string().trim().min(1).max(32).optional(),
  engine: z.enum(["gateway", "regular"]).optional(),
  engine_id: z.string().min(1).max(200).optional(),
};

const GetArgs = z
  .object({
    ...TargetArgs,
    group_id: GroupId,
    include_participants: z.boolean().optional(),
  })
  .strict();
export function normalizeParticipants(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value.split(",").map((p) => p.trim()).filter((p) => p.length > 0);
}

const CreateArgs = z
  .object({ name: z.string().min(1), participants: z.array(z.string().min(3)).min(1), ...TargetArgs })
  .strict();
const UpdateArgs = z
  .object({
    group_id: GroupId,
    name: z.string().min(1).optional(),
    settings: z
      .object({
        announce: z.boolean().optional(),
        restrict: z.boolean().optional(),
        description: z.string().min(1).max(2048).optional(),
      })
      .strict()
      .optional(),
    ...TargetArgs,
  })
  .strict();

const LeaveArgs = z
  .object({
    group_id: GroupId,
    ...TargetArgs,
  })
  .strict();

const GetPictureArgs = z.object({ group_id: GroupId, ...TargetArgs }).strict();
const RemovePictureArgs = z.object({ group_id: GroupId, ...TargetArgs }).strict();
const SetPictureArgs = z
  .object({
    group_id: GroupId,
    picture_url: z.string().url().refine((u) => u.startsWith("https://"), "picture_url must use https://").optional(),
    picture_base64: z.string().min(1).optional(),
    picture_mime_type: z.string().max(127).optional(),
    ...TargetArgs,
  })
  .strict()
  .refine((v) => (v.picture_url !== undefined) !== (v.picture_base64 !== undefined), {
    message: "set_picture needs exactly one of picture_url or picture_base64",
  });

const actions = {
  get: GetArgs,
  create: CreateArgs,
  update: UpdateArgs,
  leave: LeaveArgs,
  get_picture: GetPictureArgs,
  set_picture: SetPictureArgs,
  remove_picture: RemovePictureArgs,
};

type GroupsInput =
  | ({ action: "get" } & z.infer<typeof GetArgs>)
  | ({ action: "create" } & z.infer<typeof CreateArgs>)
  | ({ action: "update" } & z.infer<typeof UpdateArgs>)
  | ({ action: "leave" } & z.infer<typeof LeaveArgs>)
  | ({ action: "get_picture" } & z.infer<typeof GetPictureArgs>)
  | ({ action: "set_picture" } & z.infer<typeof SetPictureArgs>)
  | ({ action: "remove_picture" } & z.infer<typeof RemovePictureArgs>);

export type GroupsDispatchInput =
  | GroupsInput
  | ({ action: "get" | "update" | "leave"; group_id?: string } & Partial<Omit<z.infer<typeof LeaveArgs>, "group_id">>
      & Partial<Omit<z.infer<typeof UpdateArgs>, "group_id">>);

export type GroupsToolClient = {
  groups: BlueticksSurface["groups"];
  chats: Pick<BlueticksSurface["chats"], "listParticipants">;
};

function hasValidGroupId(input: GroupsDispatchInput): input is GroupsInput {
  if (input.action === "get" || input.action === "update" || input.action === "leave") {
    return GroupId.safeParse(input.group_id).success;
  }
  return true;
}

function badRequestResult(message: string, details?: { path: string; code: string }[]): ToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ status: 400, code: "bad_request", message, ...(details ? { details } : {}) }) }],
  };
}

const groupsTool = {
  name: "groups" as const,
  description: [
    "Create and manage WhatsApp groups via the connected engine.",
    "Available actions:",
    "  - get: retrieve a group by group_id (e.g. 972...-12025550187@g.us)",
    "  - create: create a new group with a name and a list of participant phone numbers (`participants` is required: an array of numbers, or one number as a string). Every number needs a leading + and the country code (e.g. +12025550109); bare digits and numbers with a leading 0 are rejected.",
    "  - update: rename a group, change its description (settings.description), or its admin/messaging settings",
    "  - get_picture: the group's current picture as a short-lived WhatsApp image url (`url` is null when the group has none)",
    "  - set_picture: set the group picture from `picture_url` (https) or `picture_base64` (bare base64 with optional `picture_mime_type`, or a data: URL). Only group admins can when the group is admins-only-edit; otherwise 403 not_authorized.",
    "  - remove_picture: remove the group picture. Baileys (gateway) engine only; the Chrome extension cannot remove a picture (501 unsupported_command). Same admin rule as set_picture.",
    "  - leave: cancel the authenticated user's membership. NOTE: WhatsApp has no \"destroy group\" — the group continues for any remaining members; only your membership ends.",
    "",
    "Notes:",
    "  - A newly-created group may be open to all members (announce=false, restrict=false). To make posting and editing admins-only, follow create with `update settings={announce:true, restrict:true}`.",
    "  - On an account with several WhatsApp numbers, every action takes `number` (or `from`), or `engine_id` to say which one acts (`engine` alone names no number when two have that type).",
    "  - participant_count includes the creator/owner. Inviting your own phone number deduplicates into the owner slot rather than adding a separate participant.",
    "  - `create` always returns participants[] inline so you can confirm membership immediately.",
    "",
    "Examples:",
    "  - get: 'fetch group 972...-12025550187@g.us'",
    "  - create: 'create a group called Crew with +12025550109 and +12025550161'",
    "  - update: 'rename group g@g.us to Sales Team'",
    "  - leave: 'leave group g@g.us'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    get: { readOnlyHint: true },
    create: {},
    update: {},
    leave: { destructiveHint: true },
    get_picture: { readOnlyHint: true },
    set_picture: {},
    remove_picture: { destructiveHint: true },
  },
  parse(input: unknown): GroupsInput {
    const { action, ...args } = z.object({ action: z.string() }).passthrough().parse(input);
    switch (action) {
      case "get": return { action, ...actions.get.parse(args) };
      case "create": return { action, ...actions.create.parse({ ...args, participants: normalizeParticipants(args.participants) }) };
      case "update": return { action, ...actions.update.parse(args) };
      case "leave": return { action, ...actions.leave.parse(args) };
      case "get_picture": return { action, ...actions.get_picture.parse(args) };
      case "set_picture": return { action, ...actions.set_picture.parse(args) };
      case "remove_picture": return { action, ...actions.remove_picture.parse(args) };
      default: throw new Error("Unsupported tool action");
    }
  },
  async dispatch(rawInput: GroupsDispatchInput, client: GroupsToolClient): Promise<ToolResult> {
    try {
      if (!hasValidGroupId(rawInput)) {
        return badRequestResult(`groups.${rawInput.action} needs a group_id (the group's @g.us id).`);
      }
      const input = rawInput;
      const clash = foldFromIntoNumber(input);
      if (clash) return clash;
      let data: unknown;
      switch (input.action) {
        case "get":
          if (input.include_participants) {
            const [group, participants] = await Promise.all([
              client.groups.get(input.group_id, ...writeTarget(input)),
              client.chats.listParticipants(input.group_id, ...writeTarget(input)),
            ]);
            data = { ...(isPlainRecord(group) ? group : {}), participants };
          } else {
            data = await client.groups.get(input.group_id, ...writeTarget(input));
          }
          break;
        case "create": {
          const createArgs = actions.create.safeParse({
            name: input.name,
            participants: normalizeParticipants(input.participants),
          });
          if (!createArgs.success) {
            return badRequestResult(
              "groups.create needs a name and `participants`: a non-empty list of phone numbers (each at least 3 characters).",
              createArgs.error.issues.map((i) => ({ path: i.path.join("."), code: i.code })),
            );
          }
          data = await client.groups.create(createArgs.data, ...writeTarget(input));
          break;
        }
        case "update":
          data = await client.groups.update(
            input.group_id,
            compact({ name: input.name, settings: input.settings }),
            ...writeTarget(input),
          );
          break;
        case "leave":
          data = await client.groups.leave(
            input.group_id,
            compact({ engine: input.engine, engine_id: input.engine_id, number: input.number }),
          );
          break;
        case "get_picture":
          data = await client.groups.getPicture(input.group_id, ...writeTarget(input));
          break;
        case "set_picture": {
          const src = SetPictureArgs.safeParse({
            group_id: input.group_id,
            picture_url: input.picture_url,
            picture_base64: input.picture_base64,
            picture_mime_type: input.picture_mime_type,
          });
          if (!src.success) {
            return {
              isError: true,
              content: [{
                type: "text",
                text: JSON.stringify({
                  status: 400,
                  code: "bad_request",
                  message: "groups.set_picture needs exactly one of `picture_url` (https) or `picture_base64`.",
                }),
              }],
            };
          }
          const { picture_url, picture_base64, picture_mime_type } = src.data;
          if (picture_url) {
            data = await client.groups.setPicture(input.group_id, { url: picture_url }, ...writeTarget(input));
          } else {
            const b64 = picture_base64 as string;
            const isDataUrl = b64.startsWith("data:");
            const mime = picture_mime_type ?? (isDataUrl ? undefined : "image/jpeg");
            data = await client.groups.setPicture(
              input.group_id,
              compact({ fileDataUrl: isDataUrl ? b64 : `data:${mime};base64,${b64}`, fileMimeType: picture_mime_type }),
              ...writeTarget(input),
            );
          }
          break;
        }
        case "remove_picture":
          data = await client.groups.removePicture(input.group_id, ...writeTarget(input));
          break;
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default groupsTool;
