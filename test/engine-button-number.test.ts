// engine logout / reload and a button reply send the number / engine selector.
import { describe, it, expect } from "vitest";
import { createClient } from "../src/client";
import { findTool } from "../src/manifest";
import { fakeFetch, type SeenRequest } from "./fake-fetch";

const PHONE = "+12025550160";
const CHAT = "12025550172@c.us";
const KEY = "false_12025550172@c.us_3EB0ABCDEF";

async function call(tool: string, input: Record<string, unknown>): Promise<SeenRequest> {
  const f = fakeFetch([{ method: "POST", path: /^\/v1\//, body: { success: true, data: {} } }]);
  const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
  const t = findTool(tool);
  if (!t) throw new Error(`missing tool ${tool}`);
  await t.dispatch(input, client);
  const req = f.seen[0];
  if (!req) throw new Error("no request sent");
  return req;
}

describe.each(["logout", "reload"])("engine %s", (action) => {
  it.each([
    ["number", { number: PHONE }, { phone: [PHONE] }],
    ["from", { from: PHONE }, { phone: [PHONE] }],
    ["engine_id", { engine_id: "engine-1" }, { engineId: ["engine-1"] }],
    ["engine", { engine: "gateway" }, { engine: ["gateway"] }],
  ])("sends %s", async (_label, selector, query) => {
    const r = await call("engine", { action, ...selector });
    expect(r.path).toBe(`/v1/engines/${action}`);
    expect(r.query).toEqual(query);
  });

  it("adds no target without a selector", async () => {
    expect((await call("engine", { action })).query).toEqual({});
  });
});

describe("button reply", () => {
  const reply = { action: "send_button_reply", chat_id: CHAT, reply_to: KEY, button_id: "1" };

  it.each([
    ["from", { from: PHONE }, { from: PHONE }],
    ["number", { number: PHONE }, { from: PHONE }],
    ["engine_id", { engine_id: "engine-1" }, { engineId: "engine-1" }],
    ["engine", { engine: "gateway" }, { engine: "gateway" }],
  ])("sends %s", async (_label, selector, body) => {
    expect((await call("chats_write", { ...reply, ...selector })).body).toMatchObject(body);
  });

  it("refuses number and from that differ, and sends nothing", async () => {
    const f = fakeFetch([{ method: "POST", path: /^\/v1\//, body: { success: true, data: {} } }]);
    const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
    const t = findTool("chats_write");
    if (!t) throw new Error("missing tool chats_write");
    const result = await t.dispatch({ ...reply, number: PHONE, from: "+12025550161" }, client);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("CONFLICTING_TARGET");
    expect(f.seen).toHaveLength(0);
  });
});
