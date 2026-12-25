// A 409 AMBIGUOUS_NUMBER from /v1 lists the numbers that hold the object. The caller must see them to retry.
import { describe, it, expect } from "vitest";
import { createClient } from "../src/client";
import { findTool } from "../src/manifest";
import { fakeFetch } from "./fake-fetch";

const CANDIDATES = [
  { numberId: "aaaaaaaaaaaaaaaaaaaaaaaa", phoneNumber: "+12025550160" },
  { numberId: "bbbbbbbbbbbbbbbbbbbbbbbb", phoneNumber: "+12025550172" },
];
const GROUP = "120363000000000001@g.us";

async function call(tool: string, input: Record<string, unknown>, error: Record<string, unknown>): Promise<Record<string, unknown>> {
  const routes = ["GET", "POST", "PATCH", "DELETE"].map((method) => ({
    method,
    path: /^\/v1\//,
    status: 409,
    body: { success: false, error },
  }));
  const f = fakeFetch(routes);
  const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
  const t = findTool(tool);
  if (!t) throw new Error(`missing tool ${tool}`);
  const result = await t.dispatch(input, client);
  expect(result.isError).toBe(true);
  const first = result.content[0];
  if (!first || first.type !== "text") throw new Error("no text result");
  return JSON.parse(first.text) as Record<string, unknown>;
}

const ambiguous = {
  code: "AMBIGUOUS_NUMBER",
  message: "Several of your WhatsApp numbers have this.",
  status: 409,
  requestId: "req_1",
  candidates: CANDIDATES,
};

describe("409 AMBIGUOUS_NUMBER", () => {
  it.each([
    ["groups", { action: "get", group_id: GROUP }],
    ["groups", { action: "update", group_id: GROUP, name: "Crew" }],
    ["groups", { action: "leave", group_id: GROUP }],
    ["chats_read", { action: "get", chat_id: GROUP }],
    ["chats_write", { action: "mark_read", chat_id: GROUP }],
    ["engine", { action: "logout" }],
  ])("%s %o lists the numbers to pick from", async (tool, input) => {
    const body = await call(tool, input, ambiguous);
    expect(body).toMatchObject({ status: 409, reason: "ambiguous_number", candidates: CANDIDATES });
    expect(body.message).toContain("`number`");
  });

  it("without a candidates list stays a plain API error", async () => {
    const body = await call("groups", { action: "get", group_id: GROUP }, { ...ambiguous, candidates: undefined });
    expect(body).toMatchObject({ status: 409, code: "AMBIGUOUS_NUMBER", request_id: "req_1" });
    expect(body.candidates).toBeUndefined();
  });
});
