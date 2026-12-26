import { describe, expect, it } from 'vitest';
import { coverTransform, videoRectToView } from '../src/core/geometry';
import { GUNS, type GunSpec } from '../src/core/guns';
import { evaluateShot, type ShotTarget } from '../src/core/shooting';
import { Tracker } from '../src/core/tracker';
import { find, looking, personBox, rect, standingPose, target } from './helpers';

const shoot = (x: number, y: number, targets: ShotTarget[], detectorReady = true, gun: GunSpec = GUNS.laser) =>
  evaluateShot({ aim: { x, y }, gun, targets, detectorReady, maxAgeMs: 500 });

describe('evaluateShot', () => {
  it('โดนลำตัว', () => {
    expect(shoot(100, 100, [target()])).toEqual({ hit: true, targetId: 1, zone: 'body', damage: GUNS.laser.body, clear: true });
  });

  it('โดนหัวแรงกว่า', () => {
    expect(shoot(100, 10, [target()])).toEqual({ hit: true, targetId: 1, zone: 'head', damage: GUNS.laser.head, clear: true });
  });

  it('กรอบหัวกับลำตัวซ้อนกัน นับเป็นหัว', () => {
    expect(shoot(100, 28, [target()])).toMatchObject({ zone: 'head' });
  });

  it('นอกกรอบ บอกระยะที่พลาด', () => {
    expect(shoot(190, 100, [target()])).toEqual({ hit: false, reason: 'outside', targetId: 1, distance: 60 });
  });

  it('เฉียดนับว่าโดนตัว แต่คนที่เป้าทับตรง ๆ มาก่อนเสมอ', () => {
    expect(shoot(140, 100, [target()])).toMatchObject({ hit: true, zone: 'body', clear: false });
    const beside = target({ id: 2, size: 50, body: rect(135, 25, 60, 200), head: null });
    expect(shoot(138, 100, [target({ size: 300 }), beside])).toMatchObject({ targetId: 2 });
  });

  it('ลูกซองกระจายกว้างกว่า แต่ยังไม่โดนเมื่อห่างเกินไป', () => {
    expect(shoot(195, 100, [target()], true, GUNS.shotgun)).toMatchObject({ hit: true, zone: 'body', damage: GUNS.shotgun.body });
    expect(shoot(230, 100, [target()], true, GUNS.shotgun)).toMatchObject({ hit: false, reason: 'outside' });
  });

  it('เป้าอยู่ระหว่างสองคน ลงคนที่ใกล้เป้ากว่า', () => {
    const other = target({ id: 2, head: null, body: rect(160, 25, 60, 200) });
    expect(shoot(140, 100, [target(), other])).toMatchObject({ hit: true, targetId: 1 });
    expect(shoot(152, 100, [target(), other])).toMatchObject({ hit: true, targetId: 2 });
  });

  it('คนไกลตัวเล็กมาก มีระยะเฉียดขั้นต่ำ', () => {
    const tiny = target({ size: 10, head: null, body: rect(95, 90, 10, 20) });
    const at = (least: number) => evaluateShot({ aim: { x: 120, y: 100 }, gun: GUNS.rifle, targets: [tiny], detectorReady: true, reach: [least, 100] });
    expect(at(0).hit).toBe(false);
    expect(at(20).hit).toBe(true);
  });

  it('คนใกล้ตัวเต็มจอ ระยะเฉียดไม่กว้างตามตัว จะได้ไม่ดูดกระสุนที่ตั้งใจยิงคนข้าง ๆ', () => {
    const giant = target({ size: 600, head: null, body: rect(0, 0, 500, 900) });
    const at = (most: number) => evaluateShot({ aim: { x: 560, y: 400 }, gun: GUNS.rifle, targets: [giant], detectorReady: true, reach: [10, most] });
    expect(at(Infinity).hit).toBe(true);
    expect(at(40).hit).toBe(false);
  });

  it('เพื่อนโผล่มานิดเดียวข้างหลังคนนอก ลงเพื่อน แต่ผู้เล่นที่ยืนบังอยู่ยังบัง', () => {
    const blocker = target({ id: -9, size: 200, unsure: true, outsider: true });
    const friend = target({ id: 2, size: 80, head: null, body: rect(135, 80, 20, 20) });
    expect(shoot(110, 100, [blocker, friend])).toMatchObject({ hit: true, targetId: 2, zone: 'body' });
    // อาจเป็นผู้เล่นที่ยังดูไม่ออก ไม่ยกให้คนข้าง ๆ
    expect(shoot(110, 100, [{ ...blocker, outsider: false }, friend])).toMatchObject({ hit: false, reason: 'unsure', targetId: -9 });
    expect(shoot(110, 100, [{ ...blocker, id: 3, unsure: false, outsider: false }, friend])).toMatchObject({ hit: true, targetId: 3 });
  });

  it('เฉียดคนที่ยังไม่รู้ว่าเป็นใคร ยังคงไม่ลดเลือดใคร', () => {
    expect(shoot(140, 100, [target({ unsure: true })])).toMatchObject({ hit: false, reason: 'unsure', zone: 'body', clear: false });
    expect(shoot(100, 100, [target({ unsure: true })])).toMatchObject({ hit: false, reason: 'unsure', zone: 'body', clear: true });
  });

  it('เป้าอยู่ริมตัวคนหน้าและกลางตัวคนหลัง: เลยขอบไปแล้วเป็นของคนหลัง และบอกว่าไม่ชัดเมื่อก้ำกึ่ง', () => {
    const front = target({ id: 1, size: 200, head: null, body: rect(0, 0, 100, 400) });
    const back = target({ id: 2, size: 80, head: null, body: rect(60, 50, 120, 200) });
    expect(shoot(60, 100, [front, back])).toMatchObject({ targetId: 1, clear: true });
    expect(shoot(103, 100, [front, back])).toMatchObject({ targetId: 2, clear: false });
    expect(shoot(130, 100, [front, back])).toMatchObject({ targetId: 2, clear: true });
  });

  it('สองคนซ้อนกัน โดนคนที่อยู่ใกล้กล้องกว่า แม้คนหลังจะเป็นหัว', () => {
    const near = target({ id: 1, size: 200 });
    const far = target({ id: 2, size: 80, head: rect(90, 90, 20, 20) });
    expect(shoot(100, 100, [far, near])).toMatchObject({ targetId: 1, zone: 'body' });
  });

  it('คนที่ออกแล้วไม่เสียเลือด และยังบังคนข้างหลัง', () => {
    const near = target({ id: 1, size: 200, out: true });
    const far = target({ id: 2, size: 80 });
    expect(shoot(100, 100, [far, near])).toEqual({ hit: false, reason: 'already-out', targetId: 1 });
  });

  it('ผลตรวจจับเก่าเกินไปไม่นับ', () => {
    expect(shoot(100, 100, [target({ ageMs: 501 })])).toEqual({ hit: false, reason: 'stale', ageMs: 501 });
    expect(shoot(100, 100, [target({ ageMs: 500 })]).hit).toBe(true);
  });

  it('ไม่มีคน และระบบไม่พร้อม', () => {
    expect(shoot(0, 0, [])).toEqual({ hit: false, reason: 'no-people' });
    expect(shoot(100, 100, [target()], false)).toEqual({ hit: false, reason: 'detector-down' });
  });

  it('คนที่มีแต่กรอบลำตัว', () => {
    expect(shoot(100, -30, [target({ head: null })])).toMatchObject({ hit: false, reason: 'outside' });
  });

  it('ครบเส้นทาง: กรอบและโครงร่างในวิดีโอ ไปกรอบบนจอที่ถูกครอป ไปผลยิง', () => {
    const view = { width: 844, height: 390 };
    const t = coverTransform({ width: 1280, height: 720 }, view)!;
    const at = (cx: number, shoulderY: number) => {
      const tracker = new Tracker();
      find(tracker, [personBox(cx, shoulderY)], 0);
      tracker.study([standingPose(cx, shoulderY)], [0], 0, looking(null));
      const { shape, size } = tracker.place(tracker.tracks[0]!, 0, looking(null));
      return target({ head: videoRectToView(shape.head!, t), body: videoRectToView(shape.body, t), size: size * t.scale });
    };
    const aim = [view.width / 2, view.height / 2] as const;
    expect(shoot(...aim, [at(640, 300)])).toMatchObject({ zone: 'body' });
    expect(shoot(...aim, [at(640, 412)])).toMatchObject({ zone: 'head' });
    expect(shoot(...aim, [at(800, 300)])).toMatchObject({ reason: 'outside' });
  });
});
