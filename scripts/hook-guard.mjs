#!/usr/bin/env node
/**
 * hook-guard.mjs — PreToolUse protected-file gate.
 *
 * Reads a PreToolUse JSON event from stdin and exits 2 when the tool is a
 * write action targeting a Protected File, otherwise exits 0.
 *
 * Fail-open: empty stdin, invalid JSON, or any internal error exits 0 with a
 * one-line warning on stderr, so a broken guard can never block every tool call.
 */

const PROTECTED_PATHS = [".kiro/steering/statistics.md", "public/data/"];

const WRITE_HINTS = [
  "write",
  "edit",
  "create",
  "delete",
  "remove",
  "move",
  "rename",
  "replace",
  "append",
  "shell",
  "bash",
  "powershell",
  "command",
  "execute",
];

const normalise = (s) => s.replace(/\\/g, "/").toLowerCase();

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    if (process.stdin.isTTY) {
      resolve("");
      return;
    }
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
    // Safety: if stdin never closes, fail open
    setTimeout(() => resolve(data), 5000);
  });
}

/** Recursively collect every string value in the input object. */
function collectStrings(input, out) {
  if (out.length > 10000) return; // cycle / depth safety
  if (typeof input === "string") {
    out.push(input);
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) collectStrings(item, out);
    return;
  }
  if (input && typeof input === "object") {
    for (const value of Object.values(input)) collectStrings(value, out);
  }
}

function mentionsProtected(strings) {
  for (const s of strings) {
    const n = normalise(s);
    if (n.includes(".kiro/steering/statistics.md")) return true;
    if (n.includes("public/data/")) return true;
  }
  return false;
}

async function main() {
  const raw = await readStdin();
  if (!raw || !raw.trim()) {
    process.stderr.write("hook-guard: empty stdin, allowing tool call (fail-open)\n");
    process.exit(0);
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    process.stderr.write("hook-guard: invalid JSON, allowing tool call (fail-open)\n");
    process.exit(0);
  }

  if (!event || typeof event !== "object") {
    process.stderr.write("hook-guard: non-object JSON, allowing tool call (fail-open)\n");
    process.exit(0);
  }

  // Tool name / category → is it a write action?
  const toolName = String(event.tool_name ?? event.toolName ?? event.name ?? "").toLowerCase();
  const hookCategory = String(event.hook_category ?? event.category ?? "").toLowerCase();
  const toolInput = event.tool_input ?? event.toolInput ?? event.input ?? {};
  const inputName = toolInput && typeof toolInput === "object"
    ? String(toolInput.name ?? toolInput.tool ?? "").toLowerCase()
    : "";
  const haystack = [toolName, hookCategory, inputName].join(" ");
  const isWrite = WRITE_HINTS.some((hint) => haystack.includes(hint));

  const strings = [];
  collectStrings(toolInput, strings);

  if (isWrite && mentionsProtected(strings)) {
    process.stderr.write(
      "hook-guard: blocked — write to a protected file (.kiro/steering/statistics.md or public/data/)\n"
    );
    process.exit(2);
  }

  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(
    `hook-guard: internal error, allowing tool call (fail-open): ${err && err.message ? err.message : String(err)}\n`
  );
  process.exit(0);
});
