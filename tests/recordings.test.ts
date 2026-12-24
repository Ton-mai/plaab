import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUN_IDS, type GunId } from '../src/core/guns';
import { LEAD, needed, shotName, TAKES, urlOf } from '../src/fx/recordings';

const DIR = new URL('../src/fx/sounds/', import.meta.url);
const FILES = readdirSync(DIR).filter((name) => name.endsWith('.wav')).map((name) => name.slice(0, -4));

interface Wav {
  rate: number;
  /** รวมทุกช่องเป็นช่องเดียว -1 ถึง 1 */
  mono: Float32Array;
  peak: number;
}

function read(name: string): Wav {
  const file = readFileSync(new URL(`${name}.wav`, DIR));
  expect(file.toString('latin1', 0, 4) + file.toString('latin1', 36, 40), name).toBe('RIFFdata');
  const [channels, rate, bits] = [file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)];
  expect(bits, name).toBe(16);
  const mono = new Float32Array((file.length - 44) / 2 / channels);
  let peak = 0;
  for (let i = 0; i < mono.length * channels; i++) {
    const v = file.readInt16LE(44 + i * 2) / 32768;
    peak = Math.max(peak, Math.abs(v));
    mono[Math.floor(i / channels)]! += v / channels;
  }
  return { rate, mono, peak };
}

const loudness = ({ mono, rate }: Wav, from: number, to: number): number => {
  const part = mono.subarray(Math.round(from * rate), Math.round(to * rate));
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
};

describe('ไฟล์เสียง', () => {
  it('ทุกปืนมีเสียงครบ และไม่มีไฟล์เกิน', () => {
    const used = new Set(GUN_IDS.flatMap(needed));
    for (const name of used) expect(urlOf(name), name).toBeTruthy();
    expect([...used].sort()).toEqual([...FILES].sort());
  });

  it('ไม่แตก ไม่คลิกตอนต้นและตอนจบ', () => {
    for (const name of FILES) {
      const wav = read(name);
      expect(wav.peak, name).toBeLessThanOrEqual(1);
      expect(Math.abs(wav.mono.at(-1)!), name).toBeLessThan(0.001);
      expect(Math.abs(wav.mono[0]!), name).toBeLessThan(0.01);
    }
  });

  it('รวมกันไม่เกิน 4 MB จะได้ไม่ถ่วงการเปิดครั้งแรก', () => {
    const bytes = FILES.reduce((sum, name) => sum + readFileSync(new URL(`${name}.wav`, DIR)).length, 0);
    expect(bytes).toBeLessThan(4e6);
  });
});

describe('เสียงยิง', () => {
  for (const gun of GUN_IDS) {
    it(`${gun}: กดแล้วดังทันที แล้วค่อย ๆ จาง ทั้ง ${TAKES} แบบดังใกล้กัน`, () => {
      const takes = Array.from({ length: TAKES }, (_, take) => read(shotName(gun, take)));
      for (const wav of takes) {
        const start = wav.mono.findIndex((v) => Math.abs(v) > 0.2);
        expect(start / wav.rate).toBeLessThan(0.006);
        expect(loudness(wav, 0, 0.03)).toBeGreaterThan(loudness(wav, 0.12, 0.15) * 1.5);
        expect(loudness(wav, 0.12, 0.15)).toBeGreaterThan(loudness(wav, 0.4, 0.45) * 2);
      }
      const levels = takes.map((wav) => loudness(wav, 0, 0.1));
      expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.3);
    });
  }

  it('สไนเปอร์กับลูกซองดังและก้องกว่าปืนเล็ก', () => {
    const late = (gun: GunId) => loudness(read(shotName(gun, 0)), 0.2, 0.4);
    for (const big of ['sniper', 'shotgun'] as const) for (const small of ['pistol', 'smg'] as const) expect(late(big)).toBeGreaterThan(late(small) * 1.5);
  });
});

describe('เสียงชิ้นส่วนและแรงกระแทก', () => {
  const rest = FILES.filter((name) => !/-\d$/.test(name));

  it('กระทบกันตรงจังหวะเดียวกันทุกไฟล์', () => {
    for (const name of rest) expect(loudness(read(name), LEAD - 0.005, LEAD + 0.04), name).toBeGreaterThan(0.003);
  });

  it('เสียงรีโหลดเบากว่าเสียงยิงของปืนกระบอกนั้น', () => {
    for (const name of rest.filter((n) => n.includes('-'))) {
      const gun = name.split('-')[0] as GunId;
      const wav = read(name);
      let loudest = 0;
      for (let at = 0; at + 0.05 < wav.mono.length / wav.rate; at += 0.02) loudest = Math.max(loudest, loudness(wav, at, at + 0.05));
      expect(loudest, name).toBeLessThan(loudness(read(shotName(gun, 0)), 0, 0.05) * 0.6);
    }
  });
});
