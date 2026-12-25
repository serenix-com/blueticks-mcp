// This repo is public: vendored files carry no comments, and no file carries a real-looking number.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

describe("public source", () => {
  it("has no line comments in the vendored tool definitions", () => {
    const bad = walk("src/tool-defs").filter((f) => f.endsWith(".ts") && /^\s*(\/\/|\/\*)/m.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });

  it("has only 555 phone numbers in src and test", () => {
    const real = [...walk("src"), ...walk("test")].filter((f) =>
      (readFileSync(f, "utf8").match(/(?<![A-Za-z\d.])\d{10,15}(?!\d)/g) ?? []).some(
        (n) => !n.includes("555") && n !== "1700000000",
      ),
    );
    expect(real).toEqual([]);
  });
});
