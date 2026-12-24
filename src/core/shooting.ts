import { CONFIG } from '../config';
import type { GunSpec } from './guns';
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
  /** ดาเมจและระยะเฉียดขึ้นกับปืน */
  gun: Pick<GunSpec, Zone | 'assist'>;
  targets: readonly ShotTarget[];
  detectorReady: boolean;
  /** ระยะเฉียดขั้นต่ำ สำหรับคนไกลที่ตัวเล็กมาก */
  minReach?: number;
  maxAgeMs?: number;
}

/**
 * ตัดสินการยิงหนึ่งนัด aim กับกรอบต้องอยู่ในระบบพิกัดเดียวกัน
 * เฉียดก็นับ เพราะภาพ มือ และตัวคนขยับไม่ตรงกันเป๊ะ คนที่รู้ว่าเป็นใครมาก่อนคนที่ยังไม่รู้เสมอ
 */
export function evaluateShot(input: ShotInput): ShotResult {
  const { aim, gun, targets, detectorReady, minReach = 0, maxAgeMs = CONFIG.hit.maxAgeMs } = input;
  if (!detectorReady) return { hit: false, reason: 'detector-down' };
  if (targets.length === 0) return { hit: false, reason: 'no-people' };

  const fresh = targets.filter((t) => t.ageMs <= maxAgeMs);
  if (fresh.length === 0) {
    return { hit: false, reason: 'stale', ageMs: Math.min(...targets.map((t) => t.ageMs)) };
  }

  const front = fresh
    .filter((t) => zoneAt(t, aim) !== null)
    .reduce<ShotTarget | null>((best, t) => (!best || t.size > best.size ? t : best), null);
  const near = fresh.map((t) => ({ t, distance: distanceToTarget(t, aim) })).sort((a, b) => a.distance - b.distance);
  const within = near.filter(({ t, distance }) => distance <= Math.max(minReach, t.size * gun.assist)).map(({ t }) => t);

  const chosen = front && !front.unsure ? front : (within.find((t) => !t.unsure && !t.out) ?? front ?? within[0]);
  if (!chosen) {
    const [first] = near;
    if (!first || !Number.isFinite(first.distance)) return { hit: false, reason: 'no-people' };
    return { hit: false, reason: 'outside', targetId: first.t.id, distance: first.distance };
  }

  const zone = zoneAt(chosen, aim) ?? 'body';
  if (chosen.unsure) return { hit: false, reason: 'unsure', targetId: chosen.id, zone };
  if (chosen.out) return { hit: false, reason: 'already-out', targetId: chosen.id };
  return { hit: true, targetId: chosen.id, zone, damage: gun[zone] };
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
