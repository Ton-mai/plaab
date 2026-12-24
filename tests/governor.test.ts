import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Governor, type Relief } from '../src/core/governor';
import { firstTier } from '../src/quality';

/** เล่นไปกี่วินาทีด้วยเฟรมละเท่านี้ คืนทุกคำสั่งที่ได้ */
function play(governor: Governor, seconds: number, frameMs: number, canLower = true): Relief[] {
  const reliefs: Relief[] = [];
  for (let t = 0; t < seconds * 1000; t += frameMs) {
    const relief = governor.update(frameMs, canLower);
    if (relief) reliefs.push(relief);
  }
  return reliefs;
}

describe('คุมความลื่น', () => {
  it('จอลื่นไม่ต้องทำอะไร', () => {
    expect(play(new Governor(), 60, 16.7)).toEqual([]);
    expect(play(new Governor(), 60, 11.1)).toEqual([]);
  });

  it('จอไม่ลื่นลดภาพก่อน ลื่นแล้วหยุด', () => {
    const governor = new Governor();
    const first: Relief[] = [];
    while (first.length === 0) first.push(...play(governor, 0.5, 34));
    expect(first).toEqual(['graphics-down']);
    expect(play(governor, 30, 17)).toEqual([]);
  });

  it('ลดแล้วดีขึ้นแต่ยังไม่ลื่น ลดต่อจนสุด แล้วค่อยลดกล้อง', () => {
    const governor = new Governor();
    expect(play(governor, 5, 70)).toEqual(['graphics-down']);
    expect(play(governor, 5, 55)).toEqual(['graphics-down']);
    expect(play(governor, 5, 45, false)).toEqual(['camera-down']);
  });

  it('โหมดประหยัดแบตล็อกไว้ 30 ภาพต่อวินาที: ลองลดครั้งเดียว คืนภาพ แล้วไม่ยุ่งอีก', () => {
    expect(play(new Governor(), 120, 33.4)).toEqual(['graphics-down', 'graphics-up']);
  });

  it('ช้าเพราะเรื่องอื่นมาก ๆ ข้ามไปลดกล้อง', () => {
    expect(play(new Governor(), 14, 60).slice(0, 3)).toEqual(['graphics-down', 'graphics-up', 'camera-down']);
  });

  it('ช่วงแรกและเฟรมที่หยุดยาวครั้งเดียวไม่นับ', () => {
    const governor = new Governor();
    expect(play(governor, 1.9, 60)).toEqual([]);
    expect(play(governor, 30, 16)).toEqual([]);
    for (let i = 0; i < 20; i++) expect(governor.update(CONFIG.graphics.hiccupMs + 1, true)).toBeNull();
    governor.reset();
    expect(play(governor, 1.9, 60)).toEqual([]);
  });
});

describe('ขั้นภาพตอนเปิดเกม', () => {
  const android = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0 Mobile';
  it('Android เครื่องเล็กเริ่มจากขั้นกลาง เครื่องอื่นเริ่มสวยสุด', () => {
    expect(firstTier({ userAgent: android, deviceMemory: 2, hardwareConcurrency: 8 })).toBe(1);
    expect(firstTier({ userAgent: android, deviceMemory: 4, hardwareConcurrency: 4 })).toBe(1);
    expect(firstTier({ userAgent: android, deviceMemory: 8, hardwareConcurrency: 8 })).toBe(0);
    expect(firstTier({ userAgent: android })).toBe(0);
    expect(firstTier({ userAgent: 'iPhone', hardwareConcurrency: 4 })).toBe(0);
  });
});
