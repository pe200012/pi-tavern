import { describe, expect, it } from 'vitest';
import {
  extractActionOptions,
  extractStatusBlocks,
  extractVariablePatches,
  parseOutput,
} from '../src/output-parser.js';

describe('extractStatusBlocks', () => {
  it('extracts XML-style StatusBlock sections', () => {
    const text = '正文\n<StatusBlock>\n地点：花园\n时间：黄昏\n</StatusBlock>';
    const blocks = extractStatusBlocks(text);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      tag: 'StatusBlock',
      content: '地点：花园\n时间：黄昏',
    });
    expect(blocks[0]!.raw).toContain('<StatusBlock>');
  });

  it('extracts lowercase status tags', () => {
    const blocks = extractStatusBlocks('<status>HP: 10</status>');

    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.tag).toBe('status');
    expect(blocks[0]!.content).toBe('HP: 10');
  });

  it('records correct start and end offsets', () => {
    const text = 'prefix <StatusBlock>inner</StatusBlock> suffix';
    const blocks = extractStatusBlocks(text);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.raw).toBe('<StatusBlock>inner</StatusBlock>');
    expect(blocks[0]!.start).toBe(7);
    expect(blocks[0]!.end).toBe(7 + '<StatusBlock>inner</StatusBlock>'.length);
  });

  it('returns empty array for empty input', () => {
    expect(extractStatusBlocks('')).toEqual([]);
  });

  it('returns empty array when no status blocks present', () => {
    expect(extractStatusBlocks('just plain text')).toEqual([]);
  });

  it('extracts multiple status blocks', () => {
    const text =
      '<StatusBlock>A</StatusBlock> mid <status>B</status> end';
    const blocks = extractStatusBlocks(text);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.tag).toBe('StatusBlock');
    expect(blocks[1]!.tag).toBe('status');
  });

  it('handles empty status content', () => {
    const blocks = extractStatusBlocks('<status></status>');

    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.tag).toBe('status');
    expect(blocks[0]!.content).toBe('');
  });

  it('preserves XML-like inner tags in status content', () => {
    const blocks = extractStatusBlocks('<status>HP: <b>10</b></status>');

    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.tag).toBe('status');
    expect(blocks[0]!.content).toBe('HP: <b>10</b>');
  });
});

describe('extractActionOptions', () => {
  it('extracts numbered action options after an action heading', () => {
    const text = '行动选项：\n1. 继续前进\n2. 停下来观察\n正文不在选项里';
    const options = extractActionOptions(text);

    expect(options).toEqual([
      { raw: '1. 继续前进', index: 1, label: '继续前进' },
      { raw: '2. 停下来观察', index: 2, label: '停下来观察' },
    ]);
  });

  it('extracts bullet action options after a choices heading', () => {
    const text = 'Choices:\n- Ask Hana\n- Leave quietly';
    const options = extractActionOptions(text);

    expect(options).toEqual([
      { raw: '- Ask Hana', label: 'Ask Hana' },
      { raw: '- Leave quietly', label: 'Leave quietly' },
    ]);
  });

  it('supports full-width colon (：) in heading', () => {
    const options = extractActionOptions('可选行动：\n1. 前进\n2. 后退');

    expect(options).toHaveLength(2);
    expect(options[0]!.label).toBe('前进');
    expect(options[1]!.label).toBe('后退');
  });

  it('supports heading without colon', () => {
    const options = extractActionOptions('选择\n1. Yes\n2. No');

    expect(options).toHaveLength(2);
    expect(options[0]!.label).toBe('Yes');
    expect(options[1]!.label).toBe('No');
  });

  it('supports Chinese numbered delimiter 第3、', () => {
    const options = extractActionOptions('行动选项\n1、苹果\n2、香蕉');

    expect(options).toHaveLength(2);
    expect(options[0]!.label).toBe('苹果');
    expect(options[1]!.label).toBe('香蕉');
  });

  it('returns empty array when no heading present', () => {
    const text = '1. 这不是选项\n2. 因为没有标题';
    expect(extractActionOptions(text)).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(extractActionOptions('')).toEqual([]);
  });

  it('stops collecting on empty line', () => {
    const text = '行动选项\n1. A\n\n2. 不会收录';
    const options = extractActionOptions(text);

    expect(options).toHaveLength(1);
    expect(options[0]!.label).toBe('A');
  });

  it('stops collecting on non-option line', () => {
    const text = '行动选项\n1. A\n不是选项内容\n2. 不会收录';
    const options = extractActionOptions(text);

    expect(options).toHaveLength(1);
    expect(options[0]!.label).toBe('A');
  });

  it('supports asterisk bullets', () => {
    const options = extractActionOptions('选择：\n* 继续\n* 放弃');

    expect(options).toHaveLength(2);
    expect(options[0]!.raw).toBe('* 继续');
    expect(options[1]!.raw).toBe('* 放弃');
  });

  it('supports single Choice without trailing s', () => {
    const options = extractActionOptions('Choice:\n- Accept\n- Reject');

    expect(options).toHaveLength(2);
    expect(options[0]!.label).toBe('Accept');
    expect(options[1]!.label).toBe('Reject');
  });

  it('allows blank lines after heading before the first option', () => {
    const options = extractActionOptions('行动选项：\n\n1. A\n2. B');

    expect(options).toHaveLength(2);
    expect(options[0]!.label).toBe('A');
    expect(options[1]!.label).toBe('B');
  });
});

describe('extractVariablePatches', () => {
  it('extracts local setvar patches', () => {
    const patches = extractVariablePatches('正文 {{setvar::mood::calm}}');

    expect(patches).toEqual([
      {
        raw: '{{setvar::mood::calm}}',
        scope: 'local',
        key: 'mood',
        value: 'calm',
      },
    ]);
  });

  it('extracts global setglobalvar patches and preserves :: in values', () => {
    const patches = extractVariablePatches('{{setglobalvar::route::A::B}}');

    expect(patches).toEqual([
      {
        raw: '{{setglobalvar::route::A::B}}',
        scope: 'global',
        key: 'route',
        value: 'A::B',
      },
    ]);
  });

  it('returns empty array when no patches present', () => {
    expect(extractVariablePatches('no macros here')).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(extractVariablePatches('')).toEqual([]);
  });

  it('extracts multiple variable patches', () => {
    const patches = extractVariablePatches(
      '{{setvar::a::1}} and {{setglobalvar::b::x::y}}',
    );

    expect(patches).toHaveLength(2);
    expect(patches[0]!.scope).toBe('local');
    expect(patches[1]!.scope).toBe('global');
  });

  it('handles empty value', () => {
    const patches = extractVariablePatches('{{setvar::k::}}');

    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({
      raw: '{{setvar::k::}}',
      scope: 'local',
      key: 'k',
      value: '',
    });
  });

  it('extracts consecutive patches', () => {
    const patches = extractVariablePatches(
      '{{setvar::a::1}}{{setvar::b::2}}',
    );

    expect(patches).toHaveLength(2);
    expect(patches[0]).toMatchObject({ raw: '{{setvar::a::1}}', key: 'a', value: '1' });
    expect(patches[1]).toMatchObject({ raw: '{{setvar::b::2}}', key: 'b', value: '2' });
  });

  it('supports key containing underscore', () => {
    const patches = extractVariablePatches('{{setvar::sp_key::v}}');

    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({
      raw: '{{setvar::sp_key::v}}',
      scope: 'local',
      key: 'sp_key',
      value: 'v',
    });
  });
});

describe('parseOutput', () => {
  it('combines status blocks, action options, and variable patches', () => {
    const result = parseOutput(
      [
        '正文',
        '<StatusBlock>地点：花园</StatusBlock>',
        '行动选项：',
        '1. 继续前进',
        '{{setvar::mood::calm}}',
      ].join('\n'),
    );

    expect(result.statusBlocks).toHaveLength(1);
    expect(result.actionOptions).toHaveLength(1);
    expect(result.variablePatches).toHaveLength(1);
    expect(result.text).toContain('正文');
  });

  it('returns empty arrays for plain text input', () => {
    const result = parseOutput('just some text');

    expect(result.statusBlocks).toEqual([]);
    expect(result.actionOptions).toEqual([]);
    expect(result.variablePatches).toEqual([]);
    expect(result.text).toBe('just some text');
  });

  it('preserves original input text', () => {
    const input = 'hello world {{setvar::x::1}}';
    const result = parseOutput(input);

    expect(result.text).toBe(input);
  });
});
