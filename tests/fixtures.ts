import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RawPreset } from '../src/types.js';

export const sampleFiles = {
  xiajin: '夏瑾 双鱼座 Beta 0.40.json',
  hana: '【Hana】繁花v3.2.json',
  duoren: '双人成行 V6.1—向斜阳.json',
} as const;

export type SampleKey = keyof typeof sampleFiles;

export function readSamplePreset(key: SampleKey): RawPreset {
  const path = resolve(process.cwd(), sampleFiles[key]);
  return JSON.parse(readFileSync(path, 'utf8')) as RawPreset;
}
