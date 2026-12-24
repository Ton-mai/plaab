import { CONFIG } from '../config';
import { contains, distanceToCapsule, distanceToRect, type Capsule, type Point, type Rect } from './geometry';

export type Zone = 'head' | 'body';

export interface ShotTarget {
  id: number;
  head: Rect | null;
  body: Rect | null;
  limbs?: readonly Capsule[];
  /** ขนาดตัวในภาพ คนที่ใหญ่กว่าถือว่าอยู่ใกล้กว่าและบังคนข้างหลัง */
  size: number;
  /** อายุของผลตรวจจับที่ใช้สร้างกรอบนี้ */
  ageMs: number;
  /** เลือดหมดแล้ว */
  out: boolean;
  /** เห็นคน แต่ยังไม่แน่ใจว่าเป็นใคร */
  unsure?: boolean;
}

export type MissReason =
  /** ระบบตรวจจับไม่พร้อม */
  | 'detector-down'
  /** ไม่เห็นใครในภาพ */
  | 'no-people'
  /** เคยเห็น แต่ผลตรวจจับเก่าเกินไป */
  | 'stale'
  /** เห็นคน แต่เป้าอยู่นอกกรอบ */
  | 'outside'
  /** เป้าทับคนที่เลือดหมดแล้ว */
  | 'already-out'
  /** เป้าทับคนที่บอกไม่ได้ว่าเป็นใคร ห้ามลดเลือดใคร */
  | 'unsure';

export type ShotResult =
  | { hit: true; targetId: number; zone: Zone; damage: number }
  | { hit: false; reason: MissReason; targetId?: number; zone?: Zone; distance?: number; ageMs?: number };

export interface ShotInput {
  aim: Point;
  targets: readonly ShotTarget[];
  detectorReady: boolean;
  maxAgeMs?: number;
}

/** ตัดสินการยิงหนึ่งนัด aim กับกรอบต้องอยู่ในระบบพิกัดเดียวกัน */
export function evaluateShot(input: ShotInput): ShotResult {
  const { aim, targets, detectorReady, maxAgeMs = CONFIG.hit.maxAgeMs } = input;
  if (!detectorReady) return { hit: false, reason: 'detector-down' };
  if (targets.length === 0) return { hit: false, reason: 'no-people' };

  const fresh = targets.filter((t) => t.ageMs <= maxAgeMs);
  if (fresh.length === 0) {
    return { hit: false, reason: 'stale', ageMs: Math.min(...targets.map((t) => t.ageMs)) };
  }

  let front = fresh
    .filter((t) => zoneAt(t, aim) !== null)
    .reduce<ShotTarget | null>((best, t) => (!best || t.size > best.size ? t : best), null);

  if (!front) {
    const near = fresh
      .map((t) => ({ t, distance: distanceToTarget(t, aim) }))
      .filter(({ distance }) => Number.isFinite(distance))
      .sort((a, b) => a.distance / a.t.size - b.distance / b.t.size);
    const [first, second] = near;
    if (!first) return { hit: false, reason: 'no-people' };
    // เฉียดนิดเดียวให้นับ เพราะภาพ มือ และตัวคนขยับไม่ตรงกันเป๊ะ
    const { assist, assistAlone } = CONFIG.hit;
    const between = second !== undefined && second.distance <= second.t.size * assistAlone;
    if (between || first.distance > first.t.size * assist) return { hit: false, reason: 'outside', targetId: first.t.id, distance: first.distance };
    front = first.t;
  }

  const zone = zoneAt(front, aim) ?? 'body';
  if (front.unsure) return { hit: false, reason: 'unsure', targetId: front.id, zone };
  if (front.out) return { hit: false, reason: 'already-out', targetId: front.id };
  return { hit: true, targetId: front.id, zone, damage: CONFIG.damage[zone] };
}

/** หัวมาก่อนลำตัวเมื่อสองกรอบซ้อนกัน */
function zoneAt(t: ShotTarget, aim: Point): Zone | null {
  if (t.head && contains(t.head, aim)) return 'head';
  if (t.body && contains(t.body, aim)) return 'body';
  return t.limbs?.some((limb) => distanceToCapsule(limb, aim) === 0) ? 'body' : null;
}

function distanceToTarget(t: ShotTarget, aim: Point): number {
  return Math.min(
    t.head ? distanceToRect(t.head, aim) : Infinity,
    t.body ? distanceToRect(t.body, aim) : Infinity,
    ...(t.limbs ?? []).map((limb) => distanceToCapsule(limb, aim)),
  );
}
