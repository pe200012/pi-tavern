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
            execFileSync('npx', [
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
            ], {
                cwd: process.cwd(),
                stdio: 'inherit',
            });
            const plan = JSON.parse(readFileSync(outPath, 'utf8'));
            expect(plan.meta).toBeDefined();
            expect(plan.meta.profileId).toBe(100001);
            const activeNodes = plan.activeNodes;
            expect(activeNodes).toHaveLength(32);
            const trace = plan.trace;
            const macroTrace = trace.macroTrace;
            expect(macroTrace.length).toBeGreaterThan(0);
        }
        finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
