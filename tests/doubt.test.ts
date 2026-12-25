import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Doubt } from '../src/core/doubt';

const FRAME = 100;

/** คืนเวลาที่เลิกใช้ GPU และจำนวนครั้งที่ถาม CPU */
function play(ms: number, gpu: (t: number) => boolean, cpu: (t: number) => boolean) {
  const doubt = new Doubt();
  let asked = 0;
  for (let t = 0; t < ms; t += FRAME) {
    if (gpu(t)) doubt.clear();
    if (gpu(t) || !doubt.shouldAsk(t)) continue;
    asked += 1;
    if (doubt.answer(cpu(t))) return { switchedAt: t, asked };
  }
  return { switchedAt: null, asked };
}

describe('Doubt', () => {
  it('GPU ตาบอด: เปลี่ยนเป็น CPU ภายในสี่วินาที', () => {
    const { switchedAt } = play(10000, () => false, () => true);
    expect(switchedAt).toBeLessThan(4000);
  });
  it('GPU เห็นปกติ: ไม่ถามเลย', () => {
    expect(play(60000, (t) => t % 1000 < 800, () => true)).toEqual({ switchedAt: null, asked: 0 });
  });
  it('ไม่มีคนจริง: ถามไม่บ่อย และไม่เปลี่ยน', () => {
    const { switchedAt, asked } = play(60000, () => false, () => false);
    expect(switchedAt).toBeNull();
    expect(asked).toBeLessThan(12);
  });
  it('CPU เห็นผิดครั้งเดียว ไม่เปลี่ยน', () => {
    let first = true;
    const once = () => first && !(first = false);
    expect(play(30000, () => false, once).switchedAt).toBeNull();
  });
  it('คำตอบ CPU มาหลัง GPU เห็นคนแล้ว ไม่นับ', () => {
    const doubt = new Doubt();
    const { doubtMs } = CONFIG.detector;
    doubt.shouldAsk(0);
    expect(doubt.shouldAsk(doubtMs + 100)).toBe(true);
    doubt.clear();
    expect(doubt.answer(true)).toBe(false);
    doubt.shouldAsk(doubtMs + 200);
    expect(doubt.shouldAsk(doubtMs * 2 + 300)).toBe(true);
    expect(doubt.answer(true)).toBe(false);
  });
  it('GPU เห็นคนต่อเนื่องแล้วเชื่อเลย เห็นแวบ ๆ ยังไม่พอ', () => {
    const { doubtOver } = CONFIG.detector;
    const doubt = new Doubt();
    for (let i = 0; i < doubtOver * 3; i++) i % doubtOver === 0 ? doubt.miss() : doubt.clear();
    expect(doubt.over).toBe(false);
    for (let i = 0; i < doubtOver; i++) doubt.clear();
    expect(doubt.over).toBe(true);
  });
});
