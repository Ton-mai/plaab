import { describe, expect, it } from 'vitest';
import { centerCrop, contains, coverTransform, depthInRect, overlap, videoRectToView, videoToView, viewToVideo, zoomTransform } from '../src/core/geometry';
import { rect } from './helpers';

const hd = { width: 1280, height: 720 };

describe('coverTransform', () => {
  it('จอกว้างกว่าวิดีโอ: ตัดบนล่าง', () => {
    const t = coverTransform(hd, { width: 844, height: 390 })!;
    expect(t.scale).toBeCloseTo(844 / 1280);
    expect(t.offsetX).toBeCloseTo(0);
    expect(t.offsetY).toBeCloseTo((390 - 720 * (844 / 1280)) / 2);
    expect(t.offsetY).toBeLessThan(0);
  });

  it('จอแคบกว่าวิดีโอ: ตัดซ้ายขวา', () => {
    const t = coverTransform(hd, { width: 390, height: 844 })!;
    expect(t.scale).toBeCloseTo(844 / 720);
    expect(t.offsetY).toBeCloseTo(0);
    expect(t.offsetX).toBeLessThan(0);
  });

  it('วิดีโอแนวตั้งบนจอแนวนอน (กล้อง iPhone ก่อนหมุนเสร็จ)', () => {
    const t = coverTransform({ width: 720, height: 1280 }, { width: 844, height: 390 })!;
    expect(t.scale).toBeCloseTo(844 / 720);
    expect(videoToView({ x: 360, y: 640 }, t)).toEqual({ x: expect.closeTo(422), y: expect.closeTo(195) });
  });

  it.each([
    [844, 390], [390, 844], [1280, 720], [932, 430], [1024, 768],
  ])('กลางวิดีโอตรงกลางจอเสมอ %ix%i', (width, height) => {
    const t = coverTransform(hd, { width, height })!;
    const c = videoToView({ x: 640, y: 360 }, t);
    expect(c.x).toBeCloseTo(width / 2);
    expect(c.y).toBeCloseTo(height / 2);
  });

  it.each([[844, 390], [390, 844], [1000, 1000]])('วิดีโอคลุมเต็มจอ %ix%i', (width, height) => {
    const t = coverTransform(hd, { width, height })!;
    const r = videoRectToView(rect(0, 0, 1280, 720), t);
    expect(r.x).toBeLessThanOrEqual(1e-9);
    expect(r.y).toBeLessThanOrEqual(1e-9);
    expect(r.x + r.width).toBeGreaterThanOrEqual(width - 1e-9);
    expect(r.y + r.height).toBeGreaterThanOrEqual(height - 1e-9);
  });

  it('แปลงไปกลับได้จุดเดิม', () => {
    const t = coverTransform(hd, { width: 844, height: 390 })!;
    const p = viewToVideo(videoToView({ x: 123, y: 456 }, t), t);
    expect(p.x).toBeCloseTo(123);
    expect(p.y).toBeCloseTo(456);
  });

  it('คืน null ถ้าวิดีโอยังไม่มีขนาด', () => {
    expect(coverTransform({ width: 0, height: 0 }, hd)).toBeNull();
    expect(coverTransform(hd, { width: 0, height: 100 })).toBeNull();
  });
});

describe('ซูมตอนเล็ง', () => {
  const view = { width: 844, height: 390 };
  const base = coverTransform(hd, view)!;

  it('จุดกลางจออยู่ที่เดิม จุดอื่นห่างออกเป็นเท่าตัว', () => {
    const z = zoomTransform(base, view, 2);
    const before = videoToView({ x: 700, y: 400 }, base);
    const after = videoToView({ x: 700, y: 400 }, z);
    expect(videoToView({ x: 640, y: 360 }, z)).toEqual({ x: expect.closeTo(422), y: expect.closeTo(195) });
    expect(after.x - 422).toBeCloseTo((before.x - 422) * 2);
    expect(after.y - 195).toBeCloseTo((before.y - 195) * 2);
  });

  it('ส่วนที่ส่งไปตรวจครอบทุกอย่างที่ยังเห็นบนจอ', () => {
    const z = zoomTransform(base, view, 2);
    const crop = videoRectToView(centerCrop(hd, 2), z);
    expect(crop.x).toBeLessThanOrEqual(1e-9);
    expect(crop.y).toBeLessThanOrEqual(1e-9);
    expect(crop.x + crop.width).toBeGreaterThanOrEqual(view.width - 1e-9);
    expect(crop.y + crop.height).toBeGreaterThanOrEqual(view.height - 1e-9);
  });
});

describe('rect', () => {
  const r = rect(10, 10, 20, 20);
  it('นับขอบเป็นข้างใน', () => {
    expect(contains(r, { x: 10, y: 30 })).toBe(true);
    expect(contains(r, { x: 9.9, y: 20 })).toBe(false);
  });
  it('อยู่ลึกในกรอบเท่าไร นอกกรอบติดลบเท่าระยะที่พลาด', () => {
    expect(depthInRect(r, { x: 20, y: 20 })).toBe(10);
    expect(depthInRect(r, { x: 12, y: 20 })).toBe(2);
    expect(depthInRect(r, { x: 33, y: 34 })).toBe(-5);
    expect(depthInRect(r, { x: 20, y: 3 })).toBe(-7);
  });
  it('ส่วนที่ทับกัน แค่ขอบชนกันไม่นับ', () => {
    expect(overlap(r, rect(20, 0, 50, 15))).toEqual(rect(20, 10, 10, 5));
    expect(overlap(r, rect(30, 10, 5, 5))).toBeNull();
  });
});
