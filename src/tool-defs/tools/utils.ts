import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";

const actions = {
  validate_phone: z.object({ phone_or_chat_id: z.string().min(3) }).strict(),
  link_preview: z.object({ url: z.string().url() }).strict(),
  current_date_time: z.object({}).strict(),
};

export const DEFAULT_USER_TIMEZONE = 'Asia/Jerusalem';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export function withLocalTimes<T>(data: T, tz: string): T {
  const walk = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') return UTC_INSTANT.test(value) && !/cursor/i.test(key) ? buildCurrentDateTime(new Date(value), tz).local_iso : value;
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    return value;
  };
  return walk(data, '') as T;
}

export function buildCurrentDateTime(now: Date, tz: string = DEFAULT_USER_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'long',
  })
    .formatToParts(now)
    .reduce<Record<string, string>>((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});

  const y = Number(parts.year);
  const mo = Number(parts.month);
  const d = Number(parts.day);
  const h = Number(parts.hour);
  const mi = Number(parts.minute);
  const s = Number(parts.second);
  const offsetMinutes = Math.round((Date.UTC(y, mo - 1, d, h, mi, s) - now.getTime()) / 60000);
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const offsetStr = `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;

  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dow = WEEKDAYS.indexOf(parts.weekday ?? '');
  const addDays = (dateStr: string, delta: number): string => {
    const [Y = 1970, M = 1, D = 1] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(Y, M - 1, D));
    dt.setUTCDate(dt.getUTCDate() + delta);
    return dt.toISOString().slice(0, 10);
  };
  const daysSinceSaturday = (((dow - 6) + 7) % 7) || 7;
  const lastWeekendSaturday = addDays(localDate, -daysSinceSaturday);
  const lastWeekendFriday = addDays(lastWeekendSaturday, -1);

  return {
    iso: now.toISOString(),
    unix_ms: now.getTime(),
    local_iso: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offsetStr}`,
    local_date: localDate,
    weekday: parts.weekday ?? '',
    timezone: tz,
    offset_minutes: offsetMinutes,
    derived: {
      last_weekend: {
        friday: lastWeekendFriday,
        saturday: lastWeekendSaturday,
        window_start_local: `${lastWeekendFriday}T00:00:00${offsetStr}`,
        window_end_local: `${addDays(lastWeekendSaturday, 1)}T00:00:00${offsetStr}`,
      },
    },
  };
}

type UtilsInput =
  | { action: "validate_phone"; phone_or_chat_id: string }
  | { action: "link_preview"; url: string }
  | { action: "current_date_time" };

const utilsTool = {
  name: "utils" as const,
  description: [
    "WhatsApp utility helpers that don't fit a primary resource.",
    "Available actions:",
    "  - validate_phone: check whether a phone or chat id is valid and registered on WhatsApp",
    "  - link_preview: generate the preview metadata WhatsApp would show for a URL",
    "  - current_date_time: current date/time. `local_iso`/`local_date` and",
    "      `weekday` are in the USER's timezone (`timezone`, default Asia/Jerusalem)",
    "      — use these for \"today\"/\"this weekend\"/weekday reasoning. `iso` and",
    "      `unix_ms` are UTC for absolute math. Always call this before any tool",
    "      that takes a future timestamp. For \"last weekend\" (Israeli Fri-Sat) use",
    "      `derived.last_weekend` VERBATIM (window_start_local/window_end_local as",
    "      since/until) — never count days yourself.",
    "",
    "Examples:",
    "  - validate_phone: 'is +12025550109 on WhatsApp?'",
    "  - link_preview: 'preview https://blueticks.co for me'",
    "  - current_date_time: 'what time is it for me right now?'",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    validate_phone: { readOnlyHint: true },
    link_preview: { readOnlyHint: true },
    current_date_time: { readOnlyHint: true },
  },
  async dispatch(input: UtilsInput, client: BlueticksSurface): Promise<ToolResult> {
    try {
      let data: unknown;
      switch (input.action) {
        case "validate_phone":
          data = await client.utils.validatePhone({ phone_or_chat_id: input.phone_or_chat_id });
          break;
        case "link_preview":
          data = await client.utils.linkPreview({ url: input.url });
          break;
        case "current_date_time": {
          data = buildCurrentDateTime(new Date());
          break;
        }
      }
      return { content: [{ type: "text", text: JSON.stringify(data ?? {}) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default utilsTool;
