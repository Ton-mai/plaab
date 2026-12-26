import { describe, expect, it } from 'vitest';
import { ClipPace, clipName, clipSize, coverBox, minutes, pickFormat } from '../src/core/clip';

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

describe('จังหวะเก็บภาพ', () => {
  /** จอ hz กล้อง camera ภาพต่อวินาที คืนเวลาที่ภาพกล้องแต่ละภาพลงคลิป และจำนวนภาพทั้งหมด */
  function film(hz: number, camera: number, seconds = 10, wobble = 3) {
    const pace = new ClipPace();
    const kept: { picture: number; at: number }[] = [];
    let [picture, total] = [-1, 0];
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * wobble;
    let nextAt = 0;
    for (let frame = 0; frame < seconds * hz; frame++) {
      const now = 1000 + (frame * 1000) / hz;
      // จอเห็นแค่ภาพล่าสุดของกล้อง
      while (camera > 0 && now >= 1000 + nextAt) {
        picture += 1;
        nextAt = ((picture + 1) * 1000) / camera + random();
        pace.camera(now);
      }
      const what = pace.next(now);
      if (what) total += 1;
      if (what === 'camera') kept.push({ picture, at: now });
    }
    return { kept, total, seconds };
  }
  const twice = (kept: { picture: number }[]) => kept.filter(({ picture }, i) => i > 0 && kept[i - 1]!.picture === picture).length;
  const lost = (kept: { picture: number }[]) => kept.filter(({ picture }, i) => i > 0 && picture - kept[i - 1]!.picture > 1).length;

  it.each([[60, 30], [90, 30], [120, 30], [144, 30], [240, 30], [60, 24], [120, 24], [60, 20], [120, 20], [60, 15], [120, 15]])('จอ %i กล้อง %i ภาพจากกล้องลงครบ ไม่ซ้ำ ไม่หาย และตรงเวลา', (hz, camera) => {
    const { kept } = film(hz, camera);
    expect(twice(kept)).toBe(0);
    expect(lost(kept)).toBe(0);
    for (const { picture, at } of kept.slice(20)) expect(Math.abs(at - 1000 - (picture * 1000) / camera)).toBeLessThan(1000 / hz + 4);
  });
  it('กล้องช้ามีภาพแทรก ปืนกับป้ายยังลื่น', () => {
    for (const hz of [60, 120]) {
      const { total, seconds } = film(hz, 15);
      expect(total / seconds).toBeGreaterThan(27);
      expect(total / seconds).toBeLessThan(32);
    }
  });
  it('กล้อง 60 ภาพต่อวินาทีลงภาพเว้นภาพ คลิปไม่หนักขึ้น', () => {
    const { kept, total, seconds } = film(120, 60, 10, 1);
    expect(twice(kept)).toBe(0);
    expect(total / seconds).toBeGreaterThan(28);
    expect(total / seconds).toBeLessThan(33);
  });
  it('ไม่รู้จังหวะกล้อง ใช้นาฬิกา 30 ภาพต่อวินาที', () => {
    for (const hz of [60, 120]) {
      const { total, seconds } = film(hz, 0);
      expect(total / seconds).toBeGreaterThan(29);
      expect(total / seconds).toBeLessThan(31);
    }
  });
  it('กล้องค้างกลางคลิปแล้วกลับมา คลิปเดินต่อทั้งสองช่วง', () => {
    const pace = new ClipPace();
    let total = 0;
    for (let frame = 0; frame < 360; frame++) {
      const now = 1000 + (frame * 1000) / 60;
      if (frame % 2 === 0 && (frame < 120 || frame >= 240)) pace.camera(now);
      if (pace.next(now)) total += 1;
    }
    expect(total).toBeGreaterThan(165);
    expect(total).toBeLessThan(185);
  });
});
