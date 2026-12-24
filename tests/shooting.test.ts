import { describe, expect, it } from 'vitest';
import { coverTransform, videoRectToView } from '../src/core/geometry';
import { buildHitbox } from '../src/core/hitbox';
import { GUNS, type GunSpec } from '../src/core/guns';
import { evaluateShot, type ShotTarget } from '../src/core/shooting';
import { rect, standingPose, target } from './helpers';

const shoot = (x: number, y: number, targets: ShotTarget[], detectorReady = true, gun: GunSpec = GUNS.laser) =>
  evaluateShot({ aim: { x, y }, gun, targets, detectorReady, maxAgeMs: 500 });

describe('evaluateShot', () => {
  it('โดนลำตัว', () => {
    expect(shoot(100, 100, [target()])).toEqual({ hit: true, targetId: 1, zone: 'body', damage: GUNS.laser.body });
  });

  it('โดนหัวแรงกว่า', () => {
    expect(shoot(100, 10, [target()])).toEqual({ hit: true, targetId: 1, zone: 'head', damage: GUNS.laser.head });
  });

  it('กรอบหัวกับลำตัวซ้อนกัน นับเป็นหัว', () => {
    expect(shoot(100, 28, [target()])).toMatchObject({ zone: 'head' });
  });

  it('นอกกรอบ บอกระยะที่พลาด', () => {
    expect(shoot(190, 100, [target()])).toEqual({ hit: false, reason: 'outside', targetId: 1, distance: 60 });
  });

  it('เฉียดนับว่าโดนตัว แต่คนที่เป้าทับตรง ๆ มาก่อนเสมอ', () => {
    expect(shoot(140, 100, [target()])).toMatchObject({ hit: true, zone: 'body' });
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
    const at = (minReach: number) => evaluateShot({ aim: { x: 120, y: 100 }, gun: GUNS.rifle, targets: [tiny], detectorReady: true, minReach });
    expect(at(0).hit).toBe(false);
    expect(at(20).hit).toBe(true);
  });

  it('เพื่อนโผล่มานิดเดียวข้างหลังคนนอก ลงเพื่อน แต่ผู้เล่นที่ยืนบังอยู่ยังบัง', () => {
    const blocker = target({ id: -9, size: 200, unsure: true });
    const friend = target({ id: 2, size: 80, body: null, head: rect(135, 80, 20, 20) });
    expect(shoot(125, 100, [blocker, friend])).toMatchObject({ hit: true, targetId: 2, zone: 'body' });
    expect(shoot(125, 100, [{ ...blocker, id: 3, unsure: false }, friend])).toMatchObject({ hit: true, targetId: 3 });
  });

  it('เฉียดคนที่ยังไม่รู้ว่าเป็นใคร ยังคงไม่ลดเลือดใคร', () => {
    expect(shoot(140, 100, [target({ unsure: true })])).toMatchObject({ hit: false, reason: 'unsure', zone: 'body' });
  });

  it('แขนที่ยื่นออกมาก็โดน', () => {
    const limbs = [{ a: { x: 130, y: 60 }, b: { x: 260, y: 60 }, radius: 10 }];
    expect(shoot(250, 65, [target({ limbs })])).toMatchObject({ hit: true, zone: 'body' });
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

  it('ครบเส้นทาง: จุดร่างกายในวิดีโอ ไปกรอบบนจอที่ถูกครอป ไปผลยิง', () => {
    const view = { width: 844, height: 390 };
    const t = coverTransform({ width: 1280, height: 720 }, view)!;
    const at = (cx: number, shoulderY: number) => {
      const box = buildHitbox(standingPose(cx, shoulderY))!;
      return target({
        head: videoRectToView(box.head!, t),
        body: videoRectToView(box.body!, t),
        size: box.size * t.scale,
      });
    };
    const aim = [view.width / 2, view.height / 2] as const;
    expect(shoot(...aim, [at(640, 300)])).toMatchObject({ zone: 'body' });
    expect(shoot(...aim, [at(640, 412)])).toMatchObject({ zone: 'head' });
    expect(shoot(...aim, [at(800, 300)])).toMatchObject({ reason: 'outside' });
  });
});
