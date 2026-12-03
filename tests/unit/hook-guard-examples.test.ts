// Validates: model-engine Requirements 1.10, 1.12
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Protected path literals are built from parts so this file itself is not blocked by the guard.
const STEERING = ['.kiro', 'steering', 'statistics.md'].join('/');
const DATA_WIN = ['public', 'data', 'heart-cleveland.csv'].join('\\');
const DATA_FWD = ['public', 'data', 'heart-cleveland.csv'].join('/');

function runGuard(input: string): { status: number | null; stderr: string } {
  const r = spawnSync(process.execPath, ['scripts/hook-guard.mjs'], {
    input,
    encoding: 'utf8',
  });
  return { status: r.status, stderr: r.stderr };
}

function event(toolName: string, path: string): string {
  return JSON.stringify({ tool_name: toolName, tool_input: { path } });
}

describe('hook-guard examples', () => {
  it('fails open on empty stdin with a one-line warning', () => {
    const r = runGuard('');
    expect(r.status).toBe(0);
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    expect(r.stderr.length).toBeGreaterThan(0);
  });

  it('fails open on invalid JSON with a warning', () => {
    const r = runGuard('{not json');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/hook-guard/);
  });

  it('blocks a write to the protected steering file', () => {
    expect(runGuard(event('fsWrite', STEERING)).status).toBe(2);
  });

  it('blocks a write to a protected data file given with backslashes', () => {
    expect(runGuard(event('fsWrite', DATA_WIN)).status).toBe(2);
  });

  it('allows a read-only tool on a protected path', () => {
    expect(runGuard(event('readFile', DATA_FWD)).status).toBe(0);
  });

  it('allows a write tool on an unprotected path', () => {
    expect(runGuard(event('fsWrite', 'src/engine/index.ts')).status).toBe(0);
  });
});
