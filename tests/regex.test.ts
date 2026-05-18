import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { summarizeRegexScripts } from '../src/regex.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function regexSummaryFor(key: keyof typeof sampleFiles) {
  const bundle = parsePreset(readSamplePreset(key), {
    sourcePath: sampleFiles[key],
  });
  return summarizeRegexScripts(bundle.runtimeHooks);
}

describe('summarizeRegexScripts', () => {
  it('counts regex scripts from all sample presets', () => {
    expect(regexSummaryFor('xiajin')).toHaveLength(9);
    expect(regexSummaryFor('hana')).toHaveLength(14);
    expect(regexSummaryFor('duoren')).toHaveLength(24);
  });

  it('exports stable metadata without raw regex bodies', () => {
    const summary = regexSummaryFor('xiajin');
    const first = summary[0]!;
    expect(first).toMatchObject({
      name: '【云瑾】包裹最新指示',
      enabled: true,
      placement: [1],
      promptOnly: true,
      markdownOnly: false,
    });
    expect(first.findRegexLength).toBeGreaterThan(0);
    expect(first.replaceStringLength).toBeGreaterThan(0);
    expect(first).not.toHaveProperty('raw');
  });
});
