import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";

const actions = {
  list: z.object({}).strict(),
  stop: z.object({ schedule_id: z.string().min(1).max(64) }).strict(),
  remind: z
    .object({
      text: z.string().min(1).max(500),
      in_minutes: z.number().int().min(1).optional(),
      at: z.string().max(20).optional(),
      freq: z.enum(["daily", "weekly", "monthly"]).optional(),
      time: z.string().max(5).optional(),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      monthday: z.number().int().min(1).max(31).optional(),
      timezone: z.string().max(64).optional(),
    })
    .strict(),
  set_timezone: z.object({ timezone: z.string().min(1).max(64) }).strict(),
  change: z
    .object({
      schedule_id: z.string().min(1).max(64),
      time: z.string().max(5).optional(),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      monthday: z.number().int().min(1).max(31).optional(),
      text: z.string().min(1).max(500).optional(),
    })
    .strict(),
  add_brief: z
    .object({
      brief: z.enum(["morning_brief", "week_ahead"]),
      time: z.string().max(5).optional(),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    })
    .strict(),
};

/** THE flat input of the tool as an MCP server registers it (shared-tool-handlers): `action` plus every action's fields, all optional. */
export const schedulesInputSchema = z
  .object({
    action: z.enum(["list", "stop", "remind", "set_timezone", "change", "add_brief"]),
    ...actions.stop.partial().shape,
    ...actions.remind.partial().shape,
    ...actions.add_brief.partial().shape,
  })
  .strict();

type SchedulesFlatInput = { action: string; [field: string]: unknown };

const schedulesTool = {
  name: "schedules" as const,
  description: [
    "The owner's reminders and your own scheduled runs in this personal assistant conversation (for example the morning brief).",
    "",
    "Actions:",
    "  - list: {} returns {schedules: [{schedule_id, kind: \"reminder\"|\"run\", label, text?, once?, enabled, runs, timezone, next_run_local, next_run_weekday}]}.",
    "    runs, next_run_local and next_run_weekday are in the owner's timezone; text is a reminder's text.",
    "  - remind: a reminder posted to the owner at its time: in their WhatsApp chat with you, or (before they have one) in this conversation on the site and app. Every time is the owner's local time.",
    "    One time: {text, in_minutes: N} (\"in 20 minutes\") or {text, at: \"YYYY-MM-DD HH:mm\"}. Repeating: {text, freq: \"daily\"|\"weekly\"|\"monthly\",",
    "    time: \"HH:mm\", weekdays?: [0=Sunday..6=Saturday] (with daily or weekly: only those days), monthday?: 1-31 (monthly)}.",
    "    timezone (IANA) only when an error asked for it. text is the reminder as the owner will read it, in their language.",
    "    Returns {schedule_id, kind: \"reminder\", text, once, runs, timezone, next_run_local, next_run_weekday, arrives: \"whatsapp\"|\"this_chat\"}: confirm with these values.",
    "    next_run_local is the owner's local clock; when it is null their timezone is not known and in_minutes is returned instead.",
    "    An error means nothing was set: relay what it says.",
    "  - set_timezone: {timezone} (IANA, e.g. \"Europe/Berlin\") keeps the timezone of the city the owner said they are in.",
    "    Returns {timezone, local_time, weekday}: their clock from now on.",
    "  - stop: {schedule_id}. A reminder is stopped and removed now: returns {stopped: true, schedule_id}. A regular run (kind \"run\",",
    "    e.g. the morning brief) is NOT stopped: returns {applied: false, proposal} like change, and it stops only when the owner approves.",
    "  - change: {schedule_id, time?: \"HH:mm\", weekdays?: [0=Sunday..6=Saturday], monthday?: 1-31, text?} PROPOSES a change to a schedule",
    "    that repeats (a regular run's hour or days; a repeating reminder's hour, days, day of month or text). Give only what changes.",
    "    Nothing is changed by this call. Returns {applied: false, proposal: {proposalId, target, changes: [{field, from, to}], expiresAt}, note}:",
    "    the owner is shown the change (now and after) under your reply and approves it with \"yes N\" (N = proposalId). Until then it is",
    "    not changed: never say it was. A one-time reminder cannot be changed: stop it and set a new one.",
    "  - add_brief: {brief: \"morning_brief\"|\"week_ahead\", time?: \"HH:mm\", weekdays?: [0=Sunday..6=Saturday]} PROPOSES a regular brief",
    "    the owner ASKED for (the morning brief: workdays at 08:00; the week ahead: Sunday at 18:00, unless they asked for another time",
    "    or days). The days the owner said win: \"every day\" / \"every morning\" = all seven [0,1,2,3,4,5,6], \"weekdays\" = [1,2,3,4,5];",
    "    leave weekdays out only when they named none. Only when they asked for it: never offer to set one up on your own. Nothing is created by this call. Returns",
    "    {applied: false, proposal, note, days_from: \"owner\"|\"usual\", runs} like change: it is created only when the owner approves (\"yes N\"). An error means nothing",
    "    was proposed (they already have it, or their timezone is not known): relay or act on what it says.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    list: { readOnlyHint: true },
    remind: { readOnlyHint: false },
    set_timezone: { readOnlyHint: false },
    stop: { destructiveHint: true },
    change: { readOnlyHint: false },
    add_brief: { readOnlyHint: false },
  },
  async dispatch(input: SchedulesFlatInput, client: Pick<BlueticksSurface, "schedules">): Promise<ToolResult> {
    try {
      if (!client.schedules) {
        throw Object.assign(new Error("schedules is only available in your personal assistant conversation."), { code: 400, name: "BadRequest" });
      }
      const { action, ...args } = input;
      let data: unknown;
      if (action === "list") data = await client.schedules.list();
      else if (action === "stop") data = await client.schedules.stop(actions.stop.parse(args));
      else if (action === "remind") data = await client.schedules.remind(actions.remind.parse(args));
      else if (action === "set_timezone") data = await client.schedules.setTimezone(actions.set_timezone.parse(args));
      else if (action === "change") data = await client.schedules.change(actions.change.parse(args));
      else if (action === "add_brief") data = await client.schedules.addBrief(actions.add_brief.parse(args));
      else throw Object.assign(new Error("Unsupported schedules action."), { code: 400, name: "BadRequest" });
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default schedulesTool;
