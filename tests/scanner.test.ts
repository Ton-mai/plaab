import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { contains, type Rect } from '../src/core/geometry';
import { Scanner, type Known, type Plan, type Scene } from '../src/core/scanner';
import { Spotter } from '../src/core/spotter';
import { Tracker } from '../src/core/tracker';
import { find, FRAME, LENS, looking, personBox } from './helpers';

const frame = { width: 1920, height: 1080 };
const person = (x: number, y: number, scale: number, lookAgeMs = Infinity): Known => ({ box: personBox(x, y, scale), lookAgeMs });
const cycle = (scene: Partial<Scene>, passes = 6): Plan[] => {
  const scanner = new Scanner();
  return Array.from({ length: passes }, () => scanner.next({ frame, zoom: 1, people: [], onTarget: false, slow: false, lookEveryMs: 150, ...scene }));
};
const isFull = ({ region }: Plan) => region.width === frame.width;
const jobs = (plans: Plan[]) => plans.map((p) => p.job);
const holds = (r: Rect, inner: Rect) => contains(r, inner) && contains(r, { x: inner.x + inner.width, y: inner.y + inner.height });

describe('Scanner', () => {
  it('ไม่มีใคร: หาคนทุกรอบ ทั้งภาพสลับกับจัตุรัสกลางจอสองขนาด', () => {
    const plans = cycle({});
    expect(new Set(jobs(plans))).toEqual(new Set(['find']));
    expect(plans.map(isFull)).toEqual([true, false, true, false, true, false]);
    expect([plans[1]!, plans[3]!].map((p) => p.region.width)).toEqual(CONFIG.scan.squares.map((s) => s * 1080));
    for (const { region } of plans) expect(region.x + region.width / 2).toBeCloseTo(960);
  });
  it('มีคน: หาคนสลับกับดูท่าทาง ภาพที่ตัดครอบคนนั้นทั้งตัว', () => {
    const someone = person(300, 400, 0.6);
    const plans = cycle({ people: [someone] });
    expect(jobs(plans)).toEqual(['find', 'pose', 'find', 'pose', 'find', 'pose']);
    expect(holds(plans[1]!.region, someone.box)).toBe(true);
    expect(plans[1]!.region.width).toBeLessThan(frame.width / 4);
  });
  it('เพิ่งดูท่าทางไป ยังไม่ต้องดูซ้ำ', () => {
    expect(new Set(jobs(cycle({ people: [person(960, 400, 0.6, 50)] })))).toEqual(new Set(['find']));
  });
  it('หลายคน: คนที่ไม่ได้ดูนานได้ก่อน ถ้านานเท่ากันคนกลางจอได้ก่อน', () => {
    const [left, middle] = [person(300, 400, 0.6, 1800), person(960, 400, 0.6, 200)];
    expect(holds(cycle({ people: [middle, left] })[1]!.region, left.box)).toBe(true);
    expect(holds(cycle({ people: [{ ...left, lookAgeMs: 200 }, middle] })[1]!.region, middle.box)).toBe(true);
  });
  it('คนที่เล็งอยู่ใกล้จนเต็มจอ: ดูทั้งภาพ จะได้เห็นคนข้าง ๆ', () => {
    const finds = cycle({ people: [person(960, 300, 2, 0)], onTarget: true });
    expect(finds.every(isFull)).toBe(true);
  });
  it('เครื่องช้า: ไม่ส่องกลางจอ และดูท่าทางทุกคนพร้อมกัน', () => {
    expect(cycle({ slow: true }).every(isFull)).toBe(true);
    const [left, right] = [person(700, 400, 0.6), person(1200, 400, 0.6, 50)];
    const plans = cycle({ slow: true, people: [left, right] });
    expect(jobs(plans)).toEqual(['find', 'pose', 'find', 'pose', 'find', 'pose']);
    expect([left, right].every((p) => holds(plans[1]!.region, p.box))).toBe(true);
    expect(holds(cycle({ people: [left, right] })[1]!.region, right.box)).toBe(false);
    expect(new Set(jobs(cycle({ slow: true, people: [right] })))).toEqual(new Set(['find']));
  });
  it('ทุกรอบอยู่ในภาพที่มองเห็นตอนซูม', () => {
    for (const { region: r } of cycle({ zoom: 2, people: [person(500, 300, 0.5), person(900, 500, 1)] }, 12)) {
      expect(r.x).toBeGreaterThanOrEqual(480);
      expect(r.y).toBeGreaterThanOrEqual(270);
      expect(r.x + r.width).toBeLessThanOrEqual(1440);
      expect(r.y + r.height).toBeLessThanOrEqual(810);
    }
  });
});

describe('สิ่งที่บอกเพื่อนว่าเห็น', () => {
  it('รวมหลายรอบที่ดูคนละส่วน และส่องส่วนเดียวไม่ทำให้มุมมองแคบลง', () => {
    const spotter = new Spotter([7]);
    const tracker = new Tracker();
    const eye = { yaw: 0, north: 0, zero: 1, focalPx: LENS.focalPx };
    const see = (t: number, region: Rect, boxes: Rect[]) => {
      find(tracker, boxes, t, looking(0), region);
      spotter.see(tracker, eye, { centreX: 640, left: region.x, right: region.x + region.width }, t);
    };
    see(0, FRAME, [personBox(640), personBox(200)]);
    see(100, { x: 440, y: 160, width: 400, height: 400 }, [personBox(640)]);
    const report = spotter.report(0, eye, null, 120);
    expect(report.sees).toHaveLength(2);
    expect(report.halfFov).toBeCloseTo(Math.atan(640 / LENS.focalPx), 2);
  });
});
