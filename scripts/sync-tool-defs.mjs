#!/usr/bin/env node
// Re-vendor the backend's MCP tool definitions into src/tool-defs.
//
//   node scripts/sync-tool-defs.mjs <path-to-backend>/src/mcp-tool-defs
//
// Copies every non-test .ts file, then points the few imports that reach outside
// src/mcp-tool-defs (backend-only modules the published package cannot ship) at
// src/tool-defs/backend-shims.ts. Keep that file in step with the backend when a
// sync changes what those imports provide; the typecheck fails if it drifts.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { publicSource } from "./public-source.mjs";

const src = process.argv[2];
if (!src || !existsSync(join(src, "index.ts"))) {
  console.error("usage: node scripts/sync-tool-defs.mjs <backend>/src/mcp-tool-defs");
  process.exit(1);
}
const dest = resolve("src/tool-defs");
const KEEP = new Set(["VENDORED.md", "backend-shims.ts"]);
// Not imported by any tool; it only types a bt-common map the package never needs.
const SKIP = new Set(["policy-deny-codes.ts"]);
// Backend-only modules the tool defs import, all served by backend-shims.ts.
const EXTERNAL = [
  "bt-common/engine",
  "mcp/services/agent-tool-fields",
  "services/agent-leads/leads",
  "services/agent-leads/leads.types",
  "services/agent-attention/attention",
  "services/agent-attention/attention.types",
  "services/actions/actions/voice-note-transcription",
  "services/agent-capabilities/builder-extras",
  "services/agent-send-to-chat/send-to-chat",
  "services/assistant-gap/categories",
  "services/btgpt/personal-agent.limits",
  "services/shared-memory/read",
  "services/shared-memory/types",
  "services/shared-memory/write",
  "services/tiks/tik-profile",
  "services/webhooks/constants",
  "services/webhooks/event-names",
];
// Backend leaf modules (no imports) whose code the tool defs run: copied as they
// are into vendor/, so they cannot drift the way a hand copy would.
const VERBATIM = {
  "bt-common/utils/search-match": "search-match",
  "services/api/v1/uploads/upload-file-id": "upload-file-id",
  "services/gateway-state/always-on-stopped": "always-on-stopped",
};

for (const name of readdirSync(dest)) {
  if (!KEEP.has(name)) rmSync(join(dest, name), { recursive: true, force: true });
}

const copied = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "__tests__") walk(full);
      continue;
    }
    if (!name.endsWith(".ts") || name.endsWith(".test.ts") || SKIP.has(name)) continue;
    const rel = relative(src, full);
    const out = join(dest, rel);
    cpSync(full, out);
    copied.push(out);
  }
};
walk(src);
mkdirSync(join(dest, "vendor"), { recursive: true });
for (const [path, name] of Object.entries(VERBATIM)) {
  const from = resolve(src, "..", `${path}.ts`);
  if (!existsSync(from)) {
    console.error(`missing ${from} (bt-common is a submodule: check it out in the backend)`);
    process.exit(1);
  }
  const out = join(dest, "vendor", `${name}.ts`);
  cpSync(from, out);
  copied.push(out);
}

// The hosted default manifest's listed descriptions and server instructions
// (src/mcp/tools, next to mcp-tool-defs). Both files import nothing else.
const hostedSrc = resolve(src, "..", "mcp", "tools");
for (const name of ["default-descriptions.ts", "tool-names.ts"]) {
  const out = join(dest, "hosted", name);
  cpSync(join(hostedSrc, name), out);
  copied.push(out);
}

const importRe = /(from\s+["'])((?:\.\.\/)+)([^"']+)(["'])/g;
for (const file of copied) {
  const depth = relative(dest, file).split(sep).length - 1;
  const text = readFileSync(file, "utf8");
  const next = text.replace(importRe, (all, open, ups, path, close) => {
    const up = depth === 0 ? "./" : "../".repeat(depth);
    if (Object.hasOwn(VERBATIM, path)) return `${open}${up}vendor/${VERBATIM[path]}${close}`;
    if (!EXTERNAL.includes(path)) return all;
    return `${open}${up}backend-shims${close}`;
  });
  if (next !== text) writeFileSync(file, next);
}

// This repo is public: no vendored file keeps a backend comment or a real number.
for (const file of [...copied, join(dest, "backend-shims.ts")]) {
  writeFileSync(file, publicSource(readFileSync(file, "utf8")));
}

// This package compiles with `noUncheckedIndexedAccess`; the backend does not.
// These rewrites make the few indexed reads it flags explicit. A `from` that is
// no longer present means the backend changed that line: re-check it, then
// update or drop the entry (and upstream the fix if it still applies).
const STRICT_FIXES = [
  {
    file: "errors.ts",
    from: 'const top = segments.length === 0 ? "(root)" : FIELD_NAME.test(segments[0]) ? segments[0] : "(field)";',
    to: 'const head = segments[0];\n  const top = head === undefined ? "(root)" : FIELD_NAME.test(head) ? head : "(field)";',
  },
  {
    file: "tools/utils.ts",
    from: "WEEKDAYS.indexOf(parts.weekday)",
    to: "WEEKDAYS.indexOf(parts.weekday ?? '')",
  },
  {
    file: "tools/utils.ts",
    from: "const [Y, M, D] = dateStr.split('-').map(Number);",
    to: "const [Y = 1970, M = 1, D = 1] = dateStr.split('-').map(Number);",
  },
  {
    file: "tools/utils.ts",
    from: "weekday: parts.weekday,",
    to: "weekday: parts.weekday ?? '',",
  },
  {
    file: "tools/chats-inbox.ts",
    from: "rows.length ? rows[0].fromMe : null",
    to: "rows[0]?.fromMe ?? null",
  },
  {
    file: "tools/chats-inbox.ts",
    from: "/^\\p{L}$/u.test(words[0])",
    to: "/^\\p{L}$/u.test(words[0] ?? \"\")",
  },
  {
    file: "tools/chats-inbox.ts",
    from: "known(words[0], CLOSER_OPENERS)",
    to: "known(words[0] ?? \"\", CLOSER_OPENERS)",
  },
  {
    file: "tools/chats-inbox.ts",
    from: "MEDIA_KINDS[m[1].toLowerCase()]",
    to: "MEDIA_KINDS[(m[1] ?? \"\").toLowerCase()]",
  },
  {
    file: "tools/chats-inbox.ts",
    from: "MEDIA_WORDS[media] ?? MEDIA_WORDS.media : oneLine(about.text);",
    to: "MEDIA_WORDS[media] ?? MEDIA_WORDS.media ?? null : oneLine(about.text);",
  },
  {
    file: "tools/chats.ts",
    from: "const chat = relevant[next++];\n",
    to: "const chat = relevant[next++];\n      if (chat === undefined) break;\n",
  },
];
for (const fix of STRICT_FIXES) {
  const file = join(dest, fix.file);
  const text = readFileSync(file, "utf8");
  if (!text.includes(fix.from)) {
    console.error(`strict fix no longer matches ${fix.file}: ${fix.from}`);
    process.exit(1);
  }
  writeFileSync(file, text.replace(fix.from, fix.to));
}

const leftovers =copied.filter((f) => /from\s+["'](?:\.\.\/){1,}(?:bt-common|mcp|services|claude-agents)\//.test(readFileSync(f, "utf8")));
if (leftovers.length > 0) {
  console.error("imports outside src/mcp-tool-defs that backend-shims.ts does not cover:");
  for (const f of leftovers) console.error("  " + relative(process.cwd(), f));
  process.exit(1);
}
console.log(`synced ${copied.length} files into ${relative(process.cwd(), dest)}`);
