import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleFiles } from './fixtures.js';

describe('runtime CLI', () => {
  it('runs one turn with a mock response and writes runtime result JSON', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-runtime-cli-'));
    try {
      const resultPath = resolve(tmpDir, 'runtime-result.json');

      execFileSync(
        'npx',
        [
          'tsx',
          'src/run-cli.ts',
          '--preset', sampleFiles.xiajin,
          '--profile', '100001',
          '--out', resultPath,
          '--user', 'User',
          '--char', 'Seraphina',
          '--latest-user-message', 'We entered Eldoria.',
          '--model', 'audit-model',
          '--mock-response', '<StatusBlock>地点：Eldoria</StatusBlock> {{setvar::mood::calm}}',
        ],
        { cwd: process.cwd(), stdio: 'pipe' },
      );

      expect(existsSync(resultPath)).toBe(true);
      const result = JSON.parse(readFileSync(resultPath, 'utf8'));
      expect(result.providerRequest.model).toBe('audit-model');
      expect(result.output.statusBlocks).toHaveLength(1);
      expect(result.stateAfter.variables.local.mood).toBe('calm');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('reports a missing endpoint when mock response is absent', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-runtime-cli-'));
    try {
      const resultPath = resolve(tmpDir, 'runtime-result.json');

      expect(() => execFileSync(
        'npx',
        [
          'tsx',
          'src/run-cli.ts',
          '--preset', sampleFiles.xiajin,
          '--profile', '100001',
          '--out', resultPath,
          '--model', 'audit-model',
        ],
        { cwd: process.cwd(), stdio: 'pipe' },
      )).toThrow(/Missing required argument: --endpoint when --mock-response is absent/u);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects profile values that are outside finite integers', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-runtime-cli-'));
    try {
      const resultPath = resolve(tmpDir, 'runtime-result.json');

      expect(() => execFileSync(
        'npx',
        [
          'tsx',
          'src/run-cli.ts',
          '--preset', sampleFiles.xiajin,
          '--profile', '1.5',
          '--out', resultPath,
          '--model', 'audit-model',
          '--mock-response', 'ok',
        ],
        { cwd: process.cwd(), stdio: 'pipe' },
      )).toThrow(/Invalid --profile value: "1\.5": expected a finite integer/u);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
