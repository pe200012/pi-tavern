import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { resolveActiveNodes, selectPromptOrderProfile, } from '../src/profile.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';
describe('selectPromptOrderProfile', () => {
    it('throws when profiles array is empty', () => {
        expect(() => selectPromptOrderProfile([])).toThrow('Preset contains no prompt_order profiles.');
    });
    it('returns the exact profile when requested characterId exists (xiajin 100001)', () => {
        const raw = readSamplePreset('xiajin');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 100001,
        });
        expect(profile.characterId).toBe(100001);
        expect(profile.entries).toHaveLength(57);
    });
    it('throws when requested characterId does not exist', () => {
        const raw = readSamplePreset('xiajin');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
        expect(() => selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 99999,
        })).toThrow('Prompt order profile 99999 was not found.');
    });
    it('selects the richest non-default profile by default (hana -> 100001)', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles);
        expect(profile.characterId).toBe(100001);
        expect(profile.entries).toHaveLength(141);
    });
    it('falls back to the richest default profile when no non-default exists', () => {
        const profiles = [
            { characterId: 100000, entries: [{ identifier: 'a', enabled: true, sourceIndex: 0 }] },
            { characterId: 100000, entries: [{ identifier: 'a', enabled: true, sourceIndex: 0 }, { identifier: 'b', enabled: true, sourceIndex: 1 }] },
        ];
        const profile = selectPromptOrderProfile(profiles);
        expect(profile.characterId).toBe(100000);
        expect(profile.entries).toHaveLength(2);
    });
});
describe('resolveActiveNodes', () => {
    function activeCounts(nodes) {
        return {
            total: nodes.length,
            inChat: nodes.filter((n) => n.node.injection.mode === 'in-chat').length,
        };
    }
    it('xiajin profile 100001: 32 active, 0 in-chat', () => {
        const raw = readSamplePreset('xiajin');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 100001,
        });
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        const counts = activeCounts(nodes);
        expect(counts.total).toBe(32);
        expect(counts.inChat).toBe(0);
    });
    it('hana profile 100001: 77 active, 0 in-chat', () => {
        const raw = readSamplePreset('hana');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.hana });
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 100001,
        });
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        const counts = activeCounts(nodes);
        expect(counts.total).toBe(77);
        expect(counts.inChat).toBe(0);
    });
    it('duoren profile 100001: 76 active, 1 in-chat', () => {
        const raw = readSamplePreset('duoren');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 100001,
        });
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        const counts = activeCounts(nodes);
        expect(counts.total).toBe(76);
        expect(counts.inChat).toBe(1);
    });
    it('active nodes have no duplicate-identifier diagnostics for duoren (duplicate entry is disabled)', () => {
        const raw = readSamplePreset('duoren');
        const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
        // The registry itself still has the duplicate diagnostic
        expect(bundle.promptRegistry.diagnostics).toHaveLength(1);
        const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
            characterId: 100001,
        });
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        const withDupDiag = nodes.filter((n) => n.diagnostics.includes('duplicate-identifier'));
        expect(withDupDiag).toHaveLength(0);
    });
    it('adds duplicate-identifier diagnostic when an active entry maps to multiple registry nodes', () => {
        // Use a minimal raw with a duplicate identifier and an active profile entry
        const raw = {
            prompts: [
                {
                    identifier: 'dup',
                    name: 'First',
                    content: 'hello',
                    enabled: true,
                },
                {
                    identifier: 'dup',
                    name: 'Second',
                    content: 'world',
                    enabled: true,
                },
            ],
            prompt_order: [
                {
                    character_id: 100001,
                    order: [{ identifier: 'dup', enabled: true }],
                },
            ],
        };
        const bundle = parsePreset(raw, { sourcePath: 'test.json' });
        const profile = bundle.promptOrderProfiles[0];
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        expect(nodes).toHaveLength(1);
        expect(nodes[0].diagnostics).toContain('duplicate-identifier');
    });
    it('skips entries whose identifier is absent from the registry', () => {
        const raw = {
            prompts: [
                {
                    identifier: 'present',
                    name: 'Present',
                    content: 'hi',
                    enabled: true,
                },
            ],
            prompt_order: [
                {
                    character_id: 100001,
                    order: [
                        { identifier: 'present', enabled: true },
                        { identifier: 'missing', enabled: true },
                    ],
                },
            ],
        };
        const bundle = parsePreset(raw, { sourcePath: 'test.json' });
        const profile = bundle.promptOrderProfiles[0];
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        expect(nodes).toHaveLength(1);
        expect(nodes[0].node.identifier).toBe('present');
    });
    it('assigns orderIndex from profile entry position, skipping disabled entries', () => {
        const raw = {
            prompts: [
                { identifier: 'a', name: 'A', content: 'a', enabled: true },
                { identifier: 'b', name: 'B', content: 'b', enabled: true },
                { identifier: 'c', name: 'C', content: 'c', enabled: true },
            ],
            prompt_order: [
                {
                    character_id: 100001,
                    order: [
                        { identifier: 'a', enabled: true }, // orderIndex 0
                        { identifier: 'b', enabled: false }, // skipped
                        { identifier: 'c', enabled: true }, // orderIndex 2
                    ],
                },
            ],
        };
        const bundle = parsePreset(raw, { sourcePath: 'test.json' });
        const profile = bundle.promptOrderProfiles[0];
        const nodes = resolveActiveNodes(bundle.promptRegistry, profile);
        expect(nodes).toHaveLength(2);
        expect(nodes[0].orderIndex).toBe(0);
        expect(nodes[0].node.identifier).toBe('a');
        expect(nodes[1].orderIndex).toBe(2);
        expect(nodes[1].node.identifier).toBe('c');
        expect(nodes[0].enabledBy).toBe('prompt_order');
        expect(nodes[1].enabledBy).toBe('prompt_order');
    });
});
