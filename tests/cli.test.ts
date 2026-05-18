import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

describe('CLI', () => {
  it('exports a prompt plan for 夏瑾 profile 100001', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-cli-'));
    try {
      const outPath = resolve(tmpDir, 'plan.json');

      execFileSync(
        'npx',
        [
          'tsx',
          'src/cli.ts',
          '--preset',
          '夏瑾 双鱼座 Beta 0.40.json',
          '--profile',
          '100001',
          '--out',
          outPath,
          '--latest-user-message',
          '请扩写这一幕。',
          '--char',
          'Haruki',
          '--user',
          'User',
        ],
        {
          cwd: process.cwd(),
          stdio: 'pipe',
        },
      );

      const plan = JSON.parse(readFileSync(outPath, 'utf8')) as Record<string, unknown>;

      expect(plan.meta).toBeDefined();
      expect((plan.meta as Record<string, unknown>).profileId).toBe(100001);

      const activeNodes = plan.activeNodes as unknown[];
      expect(activeNodes).toHaveLength(32);

      const trace = plan.trace as Record<string, unknown>;
      const macroTrace = trace.macroTrace as unknown[];
      expect(macroTrace.length).toBeGreaterThan(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports a trace artifact when --trace-out is provided', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-cli-trace-'));
    try {
      const outPath = resolve(tmpDir, 'plan.json');
      const tracePath = resolve(tmpDir, 'trace.json');

      execFileSync(
        'npx',
        [
          'tsx',
          'src/cli.ts',
          '--preset',
          '夏瑾 双鱼座 Beta 0.40.json',
          '--profile',
          '100001',
          '--out',
          outPath,
          '--trace-out',
          tracePath,
          '--latest-user-message',
          '请扩写这一幕。',
          '--char',
          'Haruki',
          '--user',
          'User',
        ],
        {
          cwd: process.cwd(),
          stdio: 'pipe',
        },
      );

      const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as Record<string, unknown>;
      const summary = trace.summary as Record<string, unknown>;

      expect(trace.version).toBe(1);
      expect((trace.meta as Record<string, unknown>).profileId).toBe(100001);
      expect(summary.activeNodeCount).toBe(32);
      expect(summary.macroEventCount).toBeGreaterThan(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
