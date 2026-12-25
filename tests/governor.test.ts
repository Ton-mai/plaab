import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Governor, type Relief } from '../src/core/governor';
import { firstTier, recallPace } from '../src/quality';

/** เล่นไปกี่วินาทีด้วยเฟรมละเท่านี้ คืนทุกคำสั่งที่ได้ */
function play(governor: Governor, seconds: number, frameMs: number, graphics = true, detector = true): Relief[] {
  const reliefs: Relief[] = [];
  for (let t = 0; t < seconds * 1000; t += frameMs) reliefs.push(...governor.update(frameMs, { graphics, detector }));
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
    expect(play(governor, 5, 140)).toEqual(['graphics-down']);
    expect(play(governor, 5, 110)).toEqual(['graphics-down']);
    expect(play(governor, 5, 85, false)).toEqual(['detector-down']);
    expect(play(governor, 5, 65, false)).toEqual(['detector-down']);
    expect(play(governor, 9, 45, false, false)[0]).toBe('camera-down');
  });

  it('ช้าเพราะตัวตรวจจับแย่งการ์ดจอ: คืนภาพให้ แล้วให้ตัวตรวจจับพักแทน', () => {
    const governor = new Governor();
    const first: Relief[] = [];
    while (!first.includes('detector-down')) first.push(...play(governor, 0.5, 32));
    expect(first).toEqual(['graphics-down', 'graphics-up', 'detector-down']);
    expect(play(governor, 60, 18)).toEqual([]);
    expect(governor.capped).toBe(false);
  });

  it('โหมดโดรนไม่มีตัวตรวจจับให้พัก', () => {
    expect(play(new Governor(), 12, 34, true, false)).toEqual(['graphics-down', 'graphics-up']);
  });

  it('โหมดประหยัดแบตล็อกไว้ 30 ภาพต่อวินาที: ลองอย่างละครั้ง คืนให้หมด แล้วบอกได้ว่าโดนล็อก', () => {
    const governor = new Governor();
    expect(play(governor, 120, 33.4)).toEqual(['graphics-down', 'graphics-up', 'detector-down', 'detector-up']);
    expect(governor.capped).toBe(true);
  });

  it('ช้าเพราะเรื่องอื่นมาก ๆ ข้ามไปลดกล้อง', () => {
    const governor = new Governor();
    expect(play(governor, 14, 60).slice(0, 5)).toEqual(['graphics-down', 'graphics-up', 'detector-down', 'detector-up', 'camera-down']);
    expect(governor.capped).toBe(false);
  });

  it('ช่วงแรกและเฟรมที่หยุดยาวครั้งเดียวไม่นับ', () => {
    const governor = new Governor();
    expect(play(governor, 1.9, 60)).toEqual([]);
    expect(play(governor, 30, 16)).toEqual([]);
    for (let i = 0; i < 20; i++) expect(governor.update(CONFIG.graphics.hiccupMs + 1, { graphics: true, detector: true })).toEqual([]);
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
  });
  it('iPhone 11 และเก่ากว่าเริ่มจากขั้นกลาง รุ่นใหม่เริ่มสวยสุด', () => {
    const iphone = (screenWidth: number) => firstTier({ userAgent: 'iPhone', hardwareConcurrency: 4, screenWidth });
    expect([320, 375, 414].map(iphone)).toEqual([1, 1, 1]);
    expect([390, 393, 402, 428, 430, 440].map(iphone)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(firstTier({ userAgent: 'iPhone', hardwareConcurrency: 4 })).toBe(0);
  });
  it('จำขั้นที่ลื่นจากครั้งก่อน นานเกินหรือข้อมูลเสียเริ่มใหม่', () => {
    const saved = JSON.stringify({ tier: 1, rest: 2, at: 1000 });
    expect(recallPace(saved, 5000)).toEqual({ tier: 1, rest: 2 });
    expect(recallPace(saved, 1001 + CONFIG.graphics.rememberMs)).toBeNull();
    expect(recallPace(saved, 500)).toBeNull();
    for (const raw of [null, '{oops', 'null', '[]', '{"tier":9,"rest":0,"at":1}', '{"tier":"1","rest":0,"at":1}', '{"tier":0.5,"rest":0,"at":1}']) expect(recallPace(raw, 5000)).toBeNull();
  });
});
