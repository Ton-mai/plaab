import { describe, expect, it } from 'vitest';
import { contains, type Rect } from '../src/core/geometry';
import { buildHitbox } from '../src/core/hitbox';
import { Scanner, type Look } from '../src/core/scanner';
import { Spotter } from '../src/core/spotter';
import { Tracker } from '../src/core/tracker';
import { standingPose } from './helpers';

const frame = { width: 1920, height: 1080 };
const person = (x: number, y: number, scale: number, ageMs = 0) => ({ box: buildHitbox(standingPose(x, y, scale))!, ageMs });
const cycle = (look: Partial<Look>, passes = 6): Rect[] => {
  const scanner = new Scanner();
  return Array.from({ length: passes }, () => scanner.next({ frame, zoom: 1, people: [], onTarget: false, slow: false, ...look }));
};
const isFull = (r: Rect) => r.width === frame.width;

describe('Scanner', () => {
  it('ไม่มีใคร: ดูทั้งภาพสลับกับจัตุรัสกลางจอสองขนาด', () => {
    const rects = cycle({});
    expect(rects.map(isFull)).toEqual([true, false, false, true, false, false]);
    expect(rects.slice(1, 3).map((r) => r.width)).toEqual([1080, 648]);
    for (const r of rects) expect(r.x + r.width / 2).toBeCloseTo(960);
  });
  it('คนไกลอยู่ริมภาพ: ส่องไปหาเขา ครอบทั้งตัว และเขาใหญ่ขึ้นมาก', () => {
    const far = person(300, 400, 0.6);
    const rects = cycle({ people: [far], onTarget: true });
    expect(rects.map(isFull)).toEqual([true, false, false, true, false, false]);
    const focus = rects[1]!;
    expect(contains(focus, { x: far.box.head!.x, y: far.box.head!.y })).toBe(true);
    expect(focus.y + focus.height).toBeGreaterThan(far.box.body!.y + far.box.body!.height);
    expect(Math.max(focus.width, focus.height)).toBeLessThan(frame.width / 2.5);
  });
  it('คนเดียวอยู่ใกล้จนเต็มจอ: ดูทั้งภาพ', () => {
    expect(cycle({ people: [person(960, 300, 8)], onTarget: true }).every(isFull)).toBe(true);
  });
  it('คนยืนเต็มห้อง: ยังแบ่งรอบไปส่องกลางจอ คนที่เล็งอาจอยู่ข้างหลัง', () => {
    const rects = cycle({ people: [person(200, 400, 0.6), person(1700, 400, 0.6)], onTarget: true });
    expect(rects.map(isFull)).toEqual([true, false, false, true, false, false]);
  });
  it('ไม่เห็นมาสักพัก: เผื่อขอบกว้างขึ้น', () => {
    const [, fresh] = cycle({ people: [person(960, 400, 0.6)], onTarget: true });
    const [, old] = cycle({ people: [person(960, 400, 0.6, 800)], onTarget: true });
    expect(old!.width).toBeGreaterThan(fresh!.width * 1.5);
  });
  it('เครื่องช้า: ไม่แบ่งรอบไปหาคนใหม่กลางจอ', () => {
    expect(cycle({ slow: true }).every(isFull)).toBe(true);
  });
  it('ทุกรอบอยู่ในภาพที่มองเห็นตอนซูม', () => {
    for (const r of cycle({ zoom: 2, people: [person(500, 300, 0.5)] })) {
      expect(r.x).toBeGreaterThanOrEqual(480);
      expect(r.y).toBeGreaterThanOrEqual(270);
      expect(r.x + r.width).toBeLessThanOrEqual(1440);
      expect(r.y + r.height).toBeLessThanOrEqual(810);
    }
  });
});

describe('สิ่งที่บอกเพื่อนว่าเห็น', () => {
  it('รวมหลายรอบที่ดูคนละส่วน และส่องข้างเดียวไม่ทำให้มุมมองแคบลง', () => {
    const spotter = new Spotter([7]);
    const eye = { yaw: 0, north: 0, zero: 1, focalPx: 1478, centreX: 960 };
    const see = (t: number, left: number, right: number, poses: ReturnType<typeof standingPose>[]) => {
      const tracker = new Tracker();
      tracker.update(poses, t);
      spotter.see(tracker.tracks, { ...eye, left, right }, t);
    };
    see(0, 0, 1920, [standingPose(960, 400)]);
    see(100, 100, 500, []);
    const report = spotter.report(0, eye, null, 120);
    expect(report.sees).toHaveLength(1);
    expect(report.halfFov).toBeCloseTo(Math.atan(960 / 1478), 2);
  });
});
