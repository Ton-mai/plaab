import { describe, expect, it } from 'vitest';
import { cueTimes, repeat, sample, type Keys } from '../src/gun/motion';

const KEYS: Keys = [[0, 0, 5], [0.5, 10, 5], [1, 0, 1]];

describe('ท่าทางจากเฟรมหลัก', () => {
  it('ตรงเฟรมหลักได้ค่านั้นพอดี ระหว่างเฟรมอยู่ระหว่างสองค่า', () => {
    expect(sample(KEYS, 0)).toEqual([0, 5]);
    expect(sample(KEYS, 0.5)).toEqual([10, 5]);
    expect(sample(KEYS, 0.25)).toEqual([5, 5]);
  });

  it('ก่อนเริ่มและหลังจบค้างที่ค่าปลาย', () => {
    expect(sample(KEYS, -1)).toEqual([0, 5]);
    expect(sample(KEYS, 2)).toEqual([0, 1]);
  });

  it('เล่นช่วงกลางซ้ำตามจำนวนนัด แล้วต่อช่วงท้ายตามปกติ', () => {
    const loop = [0.2, 0.4, 0.8] as const;
    expect(repeat(0.1, loop, 3)).toBe(0.1);
    expect(repeat(0.9, loop, 3)).toBe(0.9);
    // แต่ละรอบยาว 0.2 ต้นรอบกลับไปที่ต้นท่าเสมอ
    expect(repeat(0.401, loop, 3)).toBeCloseTo(0.201, 5);
    expect(repeat(0.5, loop, 3)).toBeCloseTo(0.3, 5);
  });
});

describe('จังหวะเสียงรีโหลด', () => {
  it('ไม่มีช่วงซ้ำ เสียงดังครั้งเดียวตามสัดส่วนเวลา', () => {
    expect(cueTimes({ cues: [[0.1, 'out'], [0.6, 'in']] }, 5, 2000)).toEqual([[200, 'out'], [1200, 'in']]);
  });

  it('ช่วงซ้ำดังทุกนัด ตรงกับตอนที่ท่าไปถึงจังหวะนั้น', () => {
    const loop = [0.2, 0.4, 0.8] as const;
    const cues = cueTimes({ cues: [[0.3, 'shell'], [0.9, 'rack']], loop }, 3, 1000);
    const shells = cues.filter(([, cue]) => cue === 'shell').map(([ms]) => ms);
    expect(shells).toHaveLength(3);
    for (const ms of shells) expect(repeat(ms / 1000, loop, 3)).toBeCloseTo(0.3, 5);
    expect(cues.at(-1)).toEqual([900, 'rack']);
  });
});
