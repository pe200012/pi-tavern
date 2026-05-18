import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';
describe('parsePreset', () => {
    // --- existing tests ---
    it('preserves raw prompt counts for all sample presets', () => {
        const cases = [
            { key: 'xiajin', promptCount: 140 },
            { key: 'hana', promptCount: 152 },
            { key: 'duoren', promptCount: 233 },
        ];
        for (const testCase of cases) {
            const raw = readSamplePreset(testCase.key);
            const bundle = parsePreset(raw, {
                sourcePath: sampleFiles[testCase.key],
            });
            expect(bundle.promptRegistry.all).toHaveLength(testCase.promptCount);
            expect(bundle.meta.sourcePath).toBe(sampleFiles[testCase.key]);
        }
    });
    it('records duplicate prompt identifiers without dropping source prompts', () => {
        const raw = readSamplePreset('duoren');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
        expect(bundle.promptRegistry.all).toHaveLength(233);
        expect(bundle.promptRegistry.diagnostics).toContainEqual({
            kind: 'duplicate-identifier',
            identifier: 'fc3e1e9f-5f14-49fd-9380-8ac3827f6462',
            sourceIndexes: [208, 230],
        });
    });
    // --- modelSettings mapping ---
    it('maps snake_case raw fields to camelCase modelSettings', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        expect(bundle.modelSettings).toMatchObject({
            temperature: 1,
            topP: 0.98,
            topK: 0,
            maxContextTokens: 2000000,
            maxOutputTokens: 30000,
        });
    });
    // --- runtimeHooks parsing ---
    it('parses Hana hooks: 14 regex + 2 helper = 16 total', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        expect(bundle.runtimeHooks).toHaveLength(16);
        const regexHooks = bundle.runtimeHooks.filter((h) => h.kind === 'regex-script');
        const helperHooks = bundle.runtimeHooks.filter((h) => h.kind === 'helper-script');
        expect(regexHooks).toHaveLength(14);
        expect(helperHooks).toHaveLength(2);
    });
    it('preserves regex hook metadata and raw reference', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        const regexHooks = bundle.runtimeHooks.filter((h) => h.kind === 'regex-script');
        expect(regexHooks.length).toBeGreaterThan(0);
        const hook = regexHooks[0];
        expect(hook.kind).toBe('regex-script');
        expect(hook.name).toBe('【繁花】保留25摘要');
        expect(hook.enabled).toBe(true);
        expect(hook.raw).toBeDefined();
        expect(hook.raw.scriptName).toBe('【繁花】保留25摘要');
    });
    it('preserves helper hook metadata and raw reference', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        const helperHooks = bundle.runtimeHooks.filter((h) => h.kind === 'helper-script');
        expect(helperHooks.length).toBeGreaterThan(0);
        const hook = helperHooks[0];
        expect(hook.kind).toBe('helper-script');
        expect(hook.name).toBe('【繁花】悬浮窗');
        expect(hook.contentLength).toBeGreaterThan(0);
        expect(hook.raw).toBeDefined();
        expect(hook.raw.name).toBe('【繁花】悬浮窗');
    });
    // --- raw source preservation ---
    it('preserves raw prompt object reference at index 0', () => {
        const raw = readSamplePreset('xiajin');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
        expect(raw.prompts).toBeDefined();
        expect(raw.prompts[0]).toBeDefined();
        expect(bundle.promptRegistry.all[0].raw).toBe(raw.prompts[0]);
    });
    it('preserves hook raw references', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        const regexHook = bundle.runtimeHooks.find((h) => h.kind === 'regex-script');
        expect(regexHook).toBeDefined();
        expect(regexHook.raw).toBe(raw.extensions?.regex_scripts?.[0]);
        const helperHook = bundle.runtimeHooks.find((h) => h.kind === 'helper-script');
        expect(helperHook).toBeDefined();
        expect(helperHook.raw).toBe(raw.extensions?.tavern_helper?.scripts?.[0]);
    });
    // --- injection mapping ---
    it('maps injection_position 1 to in-chat mode for ☂️通用防掉格式', () => {
        const raw = readSamplePreset('duoren');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
        const node = bundle.promptRegistry.all.find((n) => n.name === '☂️通用防掉格式');
        expect(node).toBeDefined();
        expect(node.injection).toMatchObject({
            mode: 'in-chat',
            position: 1,
            depth: 0,
            order: 1000000000000000000,
        });
    });
    it('maps injection_position 0 to relative mode', () => {
        const raw = readSamplePreset('duoren');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
        const node = bundle.promptRegistry.all.find((n) => n.name === '📑使用指南(点铅笔→)');
        expect(node).toBeDefined();
        expect(node.injection).toMatchObject({
            mode: 'relative',
            position: 0,
        });
    });
    // --- missing identifier fallback ---
    it('generates fallback identifier for prompts without identifier', () => {
        const minimalRaw = {
            prompts: [{ name: 'Missing ID' }],
        };
        const bundle = parsePreset(minimalRaw, {
            sourcePath: 'minimal.json',
        });
        expect(bundle.promptRegistry.all).toHaveLength(1);
        const node = bundle.promptRegistry.all[0];
        expect(node.identifier).toBe('__missing_identifier_0');
        expect(node.id).toBe('__missing_identifier_0');
        expect(node.role).toBe('system');
    });
});
