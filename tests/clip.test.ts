import { describe, expect, it } from 'vitest';
import { clipName, clipSize, coverBox, minutes, pickFormat } from '../src/core/clip';

describe('รูปแบบคลิป', () => {
  it('เลือก MP4 ที่มีทั้ง H.264 และ AAC ก่อนเสมอ', () => {
    expect(pickFormat(() => true)).toMatch(/^video\/mp4;codecs=avc1.*mp4a/);
  });
  it('MP4 แบบไม่บอกรหัสอยู่ท้ายสุด เพราะบางเบราว์เซอร์ใส่ VP9 ซึ่ง iPhone เปิดไม่ได้', () => {
    expect(pickFormat((type) => type === 'video/mp4' || type === 'video/webm')).toBe('video/webm');
    expect(pickFormat((type) => type === 'video/mp4')).toBe('video/mp4');
  });
  it('อัดไม่ได้เลยคืน null', () => {
    expect(pickFormat(() => false)).toBeNull();
  });
});

describe('ขนาดคลิป', () => {
  it.each([[844, 390], [667, 331], [932, 430], [390, 844]])('จอ %i x %i ได้เลขคู่และสัดส่วนเดิม', (w, h) => {
    const size = clipSize(w, h, 1280);
    expect(size.width % 2 + size.height % 2).toBe(0);
    expect(Math.max(size.width, size.height)).toBe(1280);
    expect(size.width / size.height).toBeCloseTo(w / h, 1);
  });
  it('จอที่ยังวัดไม่ได้ก็ไม่พัง', () => {
    expect(clipSize(0, 0, 1280)).toEqual({ width: 2, height: 2 });
  });
});

describe('วิดีโอเต็มกรอบ', () => {
  it('จอยาวกว่าวิดีโอ ตัดบนล่างเท่ากัน', () => {
    expect(coverBox({ width: 1280, height: 720 }, { width: 1280, height: 600 }, 1)).toEqual({ x: 0, y: -60, width: 1280, height: 720 });
  });
  it('ซูมจากกลางกรอบ', () => {
    const box = coverBox({ width: 1280, height: 720 }, { width: 1280, height: 600 }, 2);
    expect(box.x + box.width / 2).toBe(640);
    expect(box.y + box.height / 2).toBe(300);
    expect(box.width).toBe(2560);
  });
});

describe('ข้อความ', () => {
  it('เวลา', () => {
    expect([0, 999, 9000, 75_400, 360_000].map(minutes)).toEqual(['0:00', '0:00', '0:09', '1:15', '6:00']);
  });
  it('ชื่อไฟล์ตามเวลาและชนิด', () => {
    const at = new Date(2026, 11, 25, 9, 7, 5);
    expect(clipName(at, 'video/mp4;codecs=avc1')).toBe('real-war-20261225-090705.mp4');
    expect(clipName(at, 'video/webm')).toBe('real-war-20261225-090705.webm');
  });
});
