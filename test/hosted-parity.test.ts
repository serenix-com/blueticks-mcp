// serenix-com/Blueticks#1626: the actions the hosted server had and this package lacked, checked at the /v1 request.
import { describe, it, expect } from "vitest";
import { createClient } from "../src/client";
import { buildServerInstructions, buildToolList, findTool } from "../src/manifest";
import { fakeFetch, type FakeRoute, type SeenRequest } from "./fake-fetch";

const CHAT = "972547602737@c.us";

async function run(tool: string, input: Record<string, unknown>, routes: FakeRoute[]): Promise<{ seen: SeenRequest[]; text: string; isError: boolean }> {
  const f = fakeFetch(routes);
  const client = createClient("bt_live_test", { baseUrl: "https://api.test", fetch: f.fetch, maxRetries: 0 });
  const t = findTool(tool);
  if (!t) throw new Error(`missing tool ${tool}`);
  const result = await t.dispatch(input, client);
  const text = result.content.map((c) => ("text" in c ? c.text : "")).join("\n");
  return { seen: f.seen, text, isError: result.isError === true };
}

function actions(name: string): string[] {
  const tool = buildToolList().find((t) => t.name === name);
  const props = tool?.inputSchema.properties as { action?: { enum?: string[] } } | undefined;
  return props?.action?.enum ?? [];
}

describe("listed actions", () => {
  it("has the actions hosted added", () => {
    expect(actions("chats_read")).toContain("inbox");
    expect(actions("contacts")).toContain("common_groups");
    expect(actions("scheduled_messages_write")).toContain("create_upload");
    expect(actions("webhooks")).toContain("test");
  });

  it("does not offer what an API key cannot reach over /v1", () => {
    expect([...actions("chats_read"), ...actions("chats_write")]).not.toContain("resolve_identity");
    expect(buildToolList().map((t) => t.name)).not.toContain("agent_messages");
    const prose = [buildServerInstructions(), ...buildToolList().map((t) => `${t.description} ${JSON.stringify(t.inputSchema)}`)].join("\n");
    expect(prose).not.toMatch(/resolve_identity|read_url/);
  });

  it("refuses resolve_identity on call without sending anything", async () => {
    for (const tool of ["chats_read", "chats_write", "chats"]) {
      const r = await run(tool, { action: "resolve_identity", chat_id: "120363000000000000@g.us", ids: ["1@lid"] }, []);
      expect(r.isError).toBe(true);
      expect(r.seen).toHaveLength(0);
    }
  });
});

describe("contacts common_groups", () => {
  it("reads the route and never claims the list is complete", async () => {
    const r = await run("contacts", { action: "common_groups", chat_id: CHAT }, [
      { method: "GET", path: /common_groups$/, body: { data: [{ id: "1@g.us", name: "One", participantCount: 3 }], total: 1 } },
    ]);
    expect(r.seen[0]?.path).toBe(`/v1/contacts/${encodeURIComponent(CHAT)}/common_groups`);
    expect(JSON.parse(r.text)).toEqual({ groups: [{ id: "1@g.us", name: "One" }], total: 1, complete: false });
  });
});

describe("files", () => {
  it("create_upload", async () => {
    const r = await run(
      "scheduled_messages_write",
      { action: "create_upload", content_type: "application/pdf", size_bytes: 10, filename: "a.pdf" },
      [{ method: "POST", path: "/v1/uploads", body: { fileId: "f1", uploadUrl: "https://u.test/x", method: "PUT", headers: { "Content-Type": "application/pdf" }, expiresAt: "a", deleteAt: "b", maxBytes: 10, contentType: "application/pdf" } }],
    );
    expect(r.seen[0]?.body).toEqual({ contentType: "application/pdf", sizeBytes: 10, filename: "a.pdf" });
    expect(JSON.parse(r.text)).toMatchObject({ file_id: "f1", upload_url: "https://u.test/x", upload_url_expires_at: "a", expires_at: "b", max_bytes: 10 });
  });

  const FILE = "A".repeat(24);

  it("scheduled send carries file_id and cancel_if_replied", async () => {
    const r = await run(
      "scheduled_messages_write",
      { action: "send", to: CHAT, file_id: FILE, send_at: "2099-01-01T10:00:00+00:00", cancel_if_replied: true },
      [{ method: "POST", path: /scheduled-messages/, body: {} }],
    );
    expect(r.seen[0]?.body).toMatchObject({ type: "media", mediaFileId: FILE, cancelIfReplied: true });
  });

  it("chat send carries file_id", async () => {
    const r = await run("chats_write", { action: "send_message_media", chat_id: CHAT, media: { file_id: FILE } }, [
      { method: "POST", path: /\/v1\/messages\//, body: {} },
    ]);
    expect(r.seen[0]?.body).toMatchObject({ mediaFileId: FILE });
  });
});

describe("webhooks", () => {
  it("test posts the event", async () => {
    const r = await run("webhooks", { action: "test", webhook_id: "w1", event: "poll_vote_webhook" }, [
      { method: "POST", path: "/v1/webhooks/w1/test", body: { status: 200 } },
    ]);
    expect(r.seen[0]?.body).toEqual({ event: "poll_vote_webhook" });
  });

  it("create carries the filters and headers", async () => {
    const extra = { description: "d", chat_ids: [CHAT], include_status_and_channels: false, headers: { "X-A": "1" } };
    const r = await run("webhooks", { action: "create", url: "https://h.test", events: ["message.delivered"], ...extra }, [
      { method: "POST", path: "/v1/webhooks", body: {} },
    ]);
    expect(r.seen[0]?.body).toMatchObject(extra);
  });
});

describe("chats inbox", () => {
  const list: FakeRoute = { method: "GET", path: "/v1/chats", body: { data: [], total: 0 } };

  it("reads the chat list of the named engine", async () => {
    const r = await run("chats_read", { action: "inbox", for: "waiting", engine_id: "e1" }, [list]);
    expect(r.isError).toBe(false);
    expect(r.seen[0]?.query).toMatchObject({ engineId: ["e1"], includeLastMessage: ["true"] });
  });

  it("finds a WhatsApp label through /v1/wa-labels", async () => {
    const r = await run("chats_read", { action: "inbox", for: "waiting", label: "VIP" }, [
      list,
      { method: "GET", path: "/v1/wa-labels", body: [{ id: "9", name: "VIP" }] },
    ]);
    expect(r.seen.map((s) => s.path)).toContain("/v1/wa-labels");
  });
});
