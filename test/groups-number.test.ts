// Every groups action sends the number / engine selector to its /v1 route. Dropping it left an account with several
// numbers unable to say which one acts.
import { describe, it, expect } from "vitest";
import { createClient } from "../src/client";
import { findTool } from "../src/manifest";
import { fakeFetch, type SeenRequest } from "./fake-fetch";

const PHONE = "+12025550160";
const NUMBER_ID = "0123456789abcdef01234567";
const GROUP = "120363000000000001@g.us";

async function call(input: Record<string, unknown>): Promise<SeenRequest[]> {
  const routes = ["GET", "POST", "PATCH", "PUT", "DELETE"].map((method) => ({
    method,
    path: /^\/v1\/(groups|chats)/,
    body: { success: true, data: {} },
  }));
  const f = fakeFetch(routes);
  const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
  const t = findTool("groups");
  if (!t) throw new Error("missing tool groups");
  await t.dispatch(input, client);
  return f.seen;
}

const sent = (seen: SeenRequest[]) => seen.map((r) => ({ method: r.method, path: r.path, query: r.query }));

const ACTIONS: Array<[string, Record<string, unknown>, string[]]> = [
  ["get", { action: "get", group_id: GROUP }, ["GET"]],
  ["get with participants", { action: "get", group_id: GROUP, include_participants: true }, ["GET", "GET"]],
  ["create", { action: "create", name: "Crew", participants: ["+12025550161"] }, ["POST"]],
  ["update", { action: "update", group_id: GROUP, name: "Crew" }, ["PATCH", "GET"]],
  ["leave", { action: "leave", group_id: GROUP }, ["DELETE"]],
  ["get_picture", { action: "get_picture", group_id: GROUP }, ["GET"]],
  ["set_picture", { action: "set_picture", group_id: GROUP, picture_url: "https://example.com/a.jpg" }, ["PUT"]],
  ["remove_picture", { action: "remove_picture", group_id: GROUP }, ["DELETE"]],
];

const SELECTORS: Array<[string, Record<string, string>, Record<string, string[]>]> = [
  ["number as a phone", { number: PHONE }, { phone: [PHONE] }],
  ["number as an id", { number: NUMBER_ID }, { numberId: [NUMBER_ID] }],
  ["from", { from: PHONE }, { phone: [PHONE] }],
  ["engine_id", { engine_id: "engine-1" }, { engineId: ["engine-1"] }],
  ["engine", { engine: "gateway" }, { engine: ["gateway"] }],
];

describe("groups number selector", () => {
  describe.each(ACTIONS)("%s", (_name, input, methods) => {
    it.each(SELECTORS)("sends %s", async (_label, selector, query) => {
      const seen = await call({ ...input, ...selector });
      expect(seen.map((r) => r.method)).toEqual(methods);
      for (const r of seen) expect(r.query).toMatchObject(query);
    });

    it("adds no target without a selector", async () => {
      const seen = await call(input);
      expect(seen.map((r) => r.method)).toEqual(methods);
      for (const r of sent(seen)) expect(r.query).toEqual({});
    });
  });

  it("refuses from and number that differ, without a request", async () => {
    expect(await call({ action: "get", group_id: GROUP, from: PHONE, number: "+12025550172" })).toEqual([]);
  });
});
