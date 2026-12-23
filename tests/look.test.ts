import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { chestPatch, patchTransform } from '../src/core/patches';
import { BINS, decodeLooks, encodeLooks, lookSimilarity, readLook, rgbToHsv } from '../src/core/look';
import { SHIRTS, shirtLooks, tooSimilar, type Shirt } from '../src/core/shirts';
import { standingPose } from './helpers';

/** ผ้าสีเดียวที่มีจุดรบกวนและแสงไม่เท่ากัน */
function cloth(rgb: [number, number, number], light = 1, noise = 12, tint: [number, number, number] = [1, 1, 1]): number[] {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  return Array.from({ length: 400 }, () => [...rgb.map((v, i) => Math.max(0, Math.min(255, v * light * tint[i]! + random() * noise))), 255]).flat();
}
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const best = (sample: number[]): Shirt => {
  const look = readLook(sample)!;
  const score = (s: Shirt) => Math.max(...shirtLooks(s).map((l) => lookSimilarity(l, look)));
  return (Object.keys(SHIRTS) as Shirt[]).reduce((a, b) => (score(b) > score(a) ? b : a));
};

describe('rgbToHsv', () => {
  it('สีหลักและเทา', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual([0, 1, 1]);
    expect(rgbToHsv(0, 255, 0)[0]).toBe(120);
    expect(rgbToHsv(0, 0, 128)[0]).toBe(240);
    expect(rgbToHsv(255, 0, 128)[0]).toBeCloseTo(330, 0);
    expect(rgbToHsv(90, 90, 90)[1]).toBe(0);
  });
});

describe('readLook', () => {
  it('รวมกันได้ 1 และไม่นับพิกเซลนอกภาพ', () => {
    const look = readLook([...cloth([200, 30, 30]), ...Array(4 * 100).fill(0)])!;
    expect(look.reduce((a, b) => a + b)).toBeCloseTo(1, 4);
    expect(look).toHaveLength(BINS);
  });

  it('อยู่นอกภาพเกินไปอ่านไม่ได้', () => {
    expect(readLook([...cloth([200, 30, 30]), ...Array(4 * 400).fill(0)])).toBeNull();
    expect(readLook([])).toBeNull();
  });

  it('สีสดในที่สว่างกับในเงาได้ผลเกือบเท่ากัน', () => {
    for (const color of [[200, 30, 40], [40, 90, 200], [60, 160, 80]] as [number, number, number][]) {
      expect(lookSimilarity(readLook(cloth(color))!, readLook(cloth(color, 0.6))!)).toBeGreaterThan(0.9);
    }
  });

  it('คนละสีได้คะแนนต่ำ รวมถึงขาวกับดำ', () => {
    const look = (c: [number, number, number]) => readLook(cloth(c))!;
    expect(lookSimilarity(look([200, 30, 40]), look([40, 90, 200]))).toBeLessThan(0.1);
    expect(lookSimilarity(look([240, 240, 238]), look([28, 28, 32]))).toBeLessThan(0.1);
    expect(lookSimilarity(look([240, 240, 238]), look([200, 30, 40]))).toBeLessThan(0.1);
  });

  it('ส่งข้าม worker แล้วได้ค่าเดิม คนที่อ่านไม่ได้เป็น null', () => {
    const look = readLook(cloth([200, 30, 40]))!;
    const back = decodeLooks(encodeLooks([null, look]));
    expect(back[0]).toBeNull();
    expect([...back[1]!]).toEqual([...look]);
    expect(decodeLooks(encodeLooks([]))).toEqual([]);
  });
});

describe('สีเสื้อที่เลือกในห้อง', () => {
  it('ผ้าสีนั้นตรงกับชื่อสีนั้น', () => {
    for (const shirt of Object.keys(SHIRTS) as Shirt[]) expect(best(cloth(rgb(SHIRTS[shirt].shades[0])))).toBe(shirt);
  });

  it('แสงเหลืองและที่มืดลงยังแยกแดง น้ำเงิน เขียว ขาว ดำ ออก', () => {
    for (const shirt of ['red', 'blue', 'green', 'white', 'black'] as const) {
      const look = readLook(cloth(rgb(SHIRTS[shirt].shades[0]), 0.8, 12, [1, 0.94, 0.82]))!;
      const score = (s: Shirt) => Math.max(...shirtLooks(s).map((l) => lookSimilarity(l, look)));
      const others = (['red', 'blue', 'green', 'white', 'black'] as const).filter((s) => s !== shirt);
      expect(score(shirt), shirt).toBeGreaterThan(CONFIG.identity.minScore);
      for (const other of others) expect(score(shirt) - score(other), `${shirt} กับ ${other}`).toBeGreaterThan(CONFIG.identity.minMargin);
    }
  });

  it('เตือนเมื่อเลือกสีเดียวกัน ไม่เตือนสีที่ต่างชัด', () => {
    expect(tooSimilar('red', 'red')).toBe(true);
    for (const [a, b] of [['red', 'blue'], ['black', 'white'], ['green', 'orange'], ['yellow', 'purple'], ['white', 'red']] as const) {
      expect(tooSimilar(a, b), `${a} ${b}`).toBe(false);
    }
  });
});

describe('chestPatch', () => {
  /** พิกัดในภาพของจุด (u, v) บนพื้นที่ */
  const at = (p: NonNullable<ReturnType<typeof chestPatch>>, u: number, v: number) => ({
    x: p.origin.x + p.across.x * u + p.down.x * v,
    y: p.origin.y + p.across.y * u + p.down.y * v,
  });

  it('อยู่กลางอก ใต้ไหล่ เหนือสะโพก ไม่กว้างกว่าไหล่', () => {
    const patch = chestPatch(standingPose(500, 300))!;
    const [a, b] = [at(patch, 0, 0), at(patch, 1, 1)];
    expect((a.x + b.x) / 2).toBeCloseTo(500);
    expect(Math.min(a.y, b.y)).toBeGreaterThan(300);
    expect(Math.max(a.y, b.y)).toBeLessThan(400);
    expect(Math.abs(b.x - a.x)).toBeLessThan(80);
  });

  it('หันข้างยังมีความกว้างพออ่านสี และไม่เห็นไหล่คืน null', () => {
    const side = standingPose().map((p) => ({ ...p, x: 500 }));
    expect(Math.abs(chestPatch(side)!.across.x)).toBeGreaterThan(20);
    expect(chestPatch(standingPose().map((p) => ({ ...p, visibility: 0.1 })))).toBeNull();
  });

  it('patchTransform พามุมพื้นที่ไปมุมช่องพอดี แม้ตัวเอียง', () => {
    const tilted = standingPose().map((p) => ({ ...p, x: 500 + (p.x - 500) * 0.8 - (p.y - 300) * 0.6, y: 300 + (p.x - 500) * 0.6 + (p.y - 300) * 0.8 }));
    const patch = chestPatch(tilted)!;
    const [a, b, c, d, e, f] = patchTransform(patch, 20)!;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const p = at(patch, u, v);
      expect(a * p.x + c * p.y + e).toBeCloseTo(u * 20, 3);
      expect(b * p.x + d * p.y + f).toBeCloseTo(v * 20, 3);
    }
    expect(patchTransform({ origin: { x: 0, y: 0 }, across: { x: 1, y: 1 }, down: { x: 2, y: 2 } }, 20)).toBeNull();
  });
});
