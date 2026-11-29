#!/usr/bin/env node
/**
 * hook-log.mjs
 * Appended by the Kiro "Stop" hook after every agent turn.
 * Writes an ISO timestamp and git diff --stat to docs/kiro-log.md.
 * Always exits 0 — a logging hook must never block anything.
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const logPath = path.join(root, "docs", "kiro-log.md");

let diffStat = "(git diff unavailable)";
try {
  diffStat = execSync("git diff --stat", {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (!diffStat) {
    diffStat = "(no changes)";
  }
} catch {
  // git may be unavailable or the repo may have no commits — that's fine
  diffStat = "(git diff unavailable or no commits yet)";
}

const timestamp = new Date().toISOString();
const entry = `\n## ${timestamp}\n${diffStat}\n---\n`;

try {
  // Ensure docs/ directory exists
  const docsDir = path.dirname(logPath);
  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
  }
  fs.appendFileSync(logPath, entry, "utf8");
} catch {
  // Even a write failure must not prevent the hook from exiting 0
}

process.exit(0);
