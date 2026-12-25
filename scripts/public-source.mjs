// What the public repo may carry from the private backend: the code, without its
// comments, and only fictional phone numbers.
import { createHash } from "node:crypto";
import ts from "typescript";

// 555-01XX is the range reserved for fiction. A number that already has 555 is kept.
const fictional = (digits) =>
  `120255501${String(createHash("sha256").update(digits).digest().readUInt16BE(0) % 100).padStart(2, "0")}`;

export function fictionalNumbers(text) {
  return text
    .replace(/(?<=\.\.\.-)\d{10}(?=@g\.us)/g, "1700000000")
    .replace(/(?<![A-Za-z\d.])120363\d{10,14}(?=@)/g, "120363000000000001")
    .replace(/(?<![A-Za-z\d.])\d{10,15}(?!\d)/g, (n) => (n.includes("555") ? n : fictional(n)));
}

const STRING_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
]);

/** Removes every comment and rewrites numbers inside string literals. Code is otherwise untouched. */
export function publicSource(code) {
  const file = ts.createSourceFile("source.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const comments = new Map();
  const strings = [];
  const visit = (node) => {
    const found = [
      ...(ts.getLeadingCommentRanges(code, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(code, node.end) ?? []),
      ...(ts.getTrailingCommentRanges(code, node.pos) ?? []),
    ];
    for (const range of found) comments.set(range.pos, range.end);
    if (STRING_KINDS.has(node.kind)) strings.push([node.getStart(file), node.end]);
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);

  const edits = [];
  for (const [pos, end] of comments) edits.push({ pos, end, text: "", comment: true });
  for (const [pos, end] of strings) {
    const text = fictionalNumbers(code.slice(pos, end));
    if (text !== code.slice(pos, end)) edits.push({ pos, end, text, comment: false });
  }
  let out = code;
  for (const edit of edits.sort((a, b) => b.pos - a.pos)) {
    let { pos, end } = edit;
    if (edit.comment) {
      // A comment alone on its lines takes those lines with it; a trailing one takes the space before it.
      while (pos > 0 && (out[pos - 1] === " " || out[pos - 1] === "\t")) pos--;
      if ((pos === 0 || out[pos - 1] === "\n") && out[end] === "\n") end++;
    }
    out = out.slice(0, pos) + edit.text + out.slice(end);
  }
  return out.replace(/\{\s*\}(?=\s*$)/g, "{}").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "");
}
