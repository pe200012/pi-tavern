import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState, renderMacros, } from '../src/macro.js';
// ── helpers ─────────────────────────────────────────────────────
function mkInput(text, overrides) {
    return {
        nodeId: 'test-node',
        text,
        state: {
            ...createDefaultRuntimeState(),
            ...overrides,
        },
    };
}
function operations(trace) {
    return trace.map((t) => t.operation);
}
// ── createDefaultRuntimeState ───────────────────────────────────
describe('createDefaultRuntimeState', () => {
    it('returns all default values when called with no arguments', () => {
        const state = createDefaultRuntimeState();
        expect(state).toEqual({
            variables: { local: {}, global: {}, outlets: {} },
            latestUserMessage: '',
            userName: 'User',
            charName: 'Assistant',
            seed: 1,
        });
    });
    it('overrides only supplied fields', () => {
        const state = createDefaultRuntimeState({
            userName: 'Alice',
            seed: 42,
            variables: { local: { foo: 'bar' } },
        });
        expect(state.userName).toBe('Alice');
        expect(state.seed).toBe(42);
        expect(state.variables.local).toEqual({ foo: 'bar' });
        // unset fields keep defaults
        expect(state.latestUserMessage).toBe('');
        expect(state.charName).toBe('Assistant');
    });
});
// ── renderMacros ────────────────────────────────────────────────
describe('renderMacros', () => {
    // ── setvar / getvar ordering ────────────────────────────────
    it('setvar -> trim -> getvar sequence: rendered text and local variable', () => {
        const input = mkInput('{{setvar::wordsCloud::不少于1000}}{{trim}}剧情{{getvar::wordsCloud}}字。');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('剧情不少于1000字。');
        expect(operations(trace)).toEqual(['setvar', 'trim', 'getvar']);
        // getvar renderedText should match setvar value
        const getvarTrace = trace[2];
        expect(getvarTrace.renderedText).toBe('不少于1000');
        // setvar trace metadata
        const setvarTrace = trace[0];
        expect(setvarTrace.key).toBe('wordsCloud');
        expect(setvarTrace.valueBefore).toBeUndefined();
        expect(setvarTrace.valueAfter).toBe('不少于1000');
    });
    it('setvar records valueBefore when key already exists', () => {
        const input = mkInput('{{setvar::x::first}}{{setvar::x::second}}', { variables: { local: { x: 'initial' }, global: {}, outlets: {} } });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('');
        expect(trace).toHaveLength(2);
        expect(trace[0].operation).toBe('setvar');
        expect(trace[0].valueBefore).toBe('initial');
        expect(trace[0].valueAfter).toBe('first');
        expect(trace[1].operation).toBe('setvar');
        expect(trace[1].valueBefore).toBe('first');
        expect(trace[1].valueAfter).toBe('second');
    });
    it('input state is not mutated after setvar', () => {
        const input = mkInput('{{setvar::key::val}}');
        const stateBefore = structuredClone(input.state);
        renderMacros(input);
        // The original state object must be identical.
        expect(input.state).toEqual(stateBefore);
    });
    // ── template macros ──────────────────────────────────────────
    it('{{user}} renders userName', () => {
        const input = mkInput('Hello {{user}}!', { userName: 'Alice' });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('Hello Alice!');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('template');
        expect(trace[0].renderedText).toBe('Alice');
    });
    it('{{char}} renders charName', () => {
        const input = mkInput('You are {{char}}.', { charName: 'Bella' });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('You are Bella.');
        expect(trace[0].operation).toBe('template');
        expect(trace[0].renderedText).toBe('Bella');
    });
    it('{{lastusermessage}} renders latestUserMessage', () => {
        const input = mkInput('Reply to: {{lastusermessage}}', {
            latestUserMessage: 'How are you?',
        });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('Reply to: How are you?');
        expect(trace[0].operation).toBe('template');
        expect(trace[0].renderedText).toBe('How are you?');
    });
    // ── deterministic random ─────────────────────────────────────
    it('{{random::a,b,c}} with seed 1 returns one of the choices', () => {
        const input = mkInput('{{random::a,b,c}}');
        const { renderedText, trace } = renderMacros(input);
        expect(['a', 'b', 'c']).toContain(renderedText);
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('random');
        expect(['a', 'b', 'c']).toContain(trace[0].renderedText);
    });
    it('same seed always produces same random choice', () => {
        const text = '{{random::x,y,z}}';
        const a = renderMacros(mkInput(text, { seed: 1 }));
        const b = renderMacros(mkInput(text, { seed: 1 }));
        expect(a.renderedText).toBe(b.renderedText);
    });
    it('different seeds may (but are not required to) differ', () => {
        // Just verify both are valid choices — implementation detail
        // whether they differ or not.
        const a = renderMacros(mkInput('{{random::red,green,blue}}', { seed: 1 }));
        const b = renderMacros(mkInput('{{random::red,green,blue}}', { seed: 99 }));
        expect(['red', 'green', 'blue']).toContain(a.renderedText);
        expect(['red', 'green', 'blue']).toContain(b.renderedText);
    });
    // ── comment ──────────────────────────────────────────────────
    it('{{// comment}} renders empty', () => {
        const input = mkInput('before{{// this is a comment}}after');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('beforeafter');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('comment');
    });
    // ── outlet ───────────────────────────────────────────────────
    it('{{outlet::Name}} renders from variables.outlets', () => {
        const input = mkInput('{{outlet::greeting}}', {
            variables: {
                local: {},
                global: {},
                outlets: { greeting: 'Welcome back!' },
            },
        });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('Welcome back!');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('outlet');
        expect(trace[0].key).toBe('greeting');
        expect(trace[0].renderedText).toBe('Welcome back!');
    });
    it('{{outlet::Missing}} renders empty when outlet undefined', () => {
        const input = mkInput('{{outlet::Missing}}');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('outlet');
        expect(trace[0].key).toBe('Missing');
        expect(trace[0].renderedText).toBe('');
    });
    // ── unknown macro ────────────────────────────────────────────
    it('unknown macro preserves original {{…}} text and records unknown', () => {
        const input = mkInput('Try {{nonexistent::foo}} here.');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('Try {{nonexistent::foo}} here.');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('unknown');
        expect(trace[0].macro).toBe('{{nonexistent::foo}}');
        expect(trace[0].renderedText).toBe('{{nonexistent::foo}}');
    });
    // ── trim ─────────────────────────────────────────────────────
    it('{{trim}} causes final text to be trimmed', () => {
        const input = mkInput('\n  hello   {{trim}}   \n');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('hello');
        expect(trace).toHaveLength(1);
        expect(trace[0].operation).toBe('trim');
    });
    // ── empty / edge cases ──────────────────────────────────────
    it('text with no macros returns unchanged', () => {
        const input = mkInput('plain text');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('plain text');
        expect(trace).toHaveLength(0);
    });
    it('empty text returns empty', () => {
        const input = mkInput('');
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('');
        expect(trace).toHaveLength(0);
    });
    it('multiple macros of different types produce correct trace order', () => {
        const input = mkInput('{{user}} says {{// ignore}}hello{{trim}}', { userName: 'Tester' });
        const { renderedText, trace } = renderMacros(input);
        expect(renderedText).toBe('Tester says hello');
        expect(operations(trace)).toEqual(['template', 'comment', 'trim']);
    });
    // ── macro text includes the full {{…}} ──────────────────────
    it('trace.macro is the full {{…}} string', () => {
        const input = mkInput('{{user}}');
        const { trace } = renderMacros(input);
        expect(trace[0].macro).toBe('{{user}}');
    });
});
