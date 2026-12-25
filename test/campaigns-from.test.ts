// #1634: campaigns create must send the chosen number to /v1/campaigns. It was dropped, so the campaign went out from
// the account's default number.
import { describe, it, expect } from "vitest";
import { createClient } from "../src/client";
import { findTool } from "../src/manifest";
import { fakeFetch } from "./fake-fetch";

async function createBody(extra: Record<string, unknown>): Promise<unknown> {
  const f = fakeFetch([{ method: "POST", path: "/v1/campaigns", body: { success: true, data: {} } }]);
  const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
  const t = findTool("campaigns_write") ?? findTool("campaigns");
  if (!t) throw new Error("missing campaigns tool");
  await t.dispatch({ action: "create", name: "n", audience_id: "a1", text: "hi", ...extra }, client);
  return f.seen[0]?.body;
}

describe("campaigns create `from` (#1634)", () => {
  it("is sent in the request body", async () => {
    expect(await createBody({ from: "+15550001234" })).toEqual({ name: "n", audienceId: "a1", text: "hi", from: "+15550001234" });
  });

  it("is absent when not given", async () => {
    expect(await createBody({})).toEqual({ name: "n", audienceId: "a1", text: "hi" });
  });
});
