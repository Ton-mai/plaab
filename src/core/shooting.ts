import { CONFIG } from '../config';
import type { GunSpec } from './guns';
import { contains, depthInRect, type Point, type Rect } from './geometry';

export type Zone = 'head' | 'body';

export interface ShotTarget {
  id: number;
  head: Rect | null;
  body: Rect;
  /** ความยาวลำตัวในภาพ คนที่ใหญ่กว่าถือว่าอยู่ใกล้กว่าและบังคนข้างหลัง */
  size: number;
  /** อายุของผลตรวจจับที่ใช้สร้างกรอบนี้ */
  ageMs: number;
  /** เลือดหมดแล้ว */
  out: boolean;
  /** เห็นคน แต่ยังไม่แน่ใจว่าเป็นใคร */
  unsure?: boolean;
  /** ยังไม่แน่ใจ และน่าจะไม่ใช่ผู้เล่น */
  outsider?: boolean;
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
  /** clear: เป้าทับกลางตัวชัด ๆ ไม่ใช่ขอบตัวหรือเฉียด */
  | { hit: true; targetId: number; zone: Zone; damage: number; clear: boolean }
  | { hit: false; reason: MissReason; targetId?: number; zone?: Zone; clear?: boolean; distance?: number; ageMs?: number };

export interface ShotInput {
  aim: Point;
  /** ดาเมจและระยะเฉียดขึ้นกับปืน */
  gun: Pick<GunSpec, Zone | 'assist'>;
  targets: readonly ShotTarget[];
  detectorReady: boolean;
  /** ระยะเฉียดต่ำสุดสำหรับคนไกลที่ตัวเล็กมาก และสูงสุดสำหรับคนใกล้ที่ตัวเต็มจอ */
  reach?: readonly [min: number, max: number];
  maxAgeMs?: number;
}

/**
 * ตัดสินการยิงหนึ่งนัด aim กับกรอบต้องอยู่ในระบบพิกัดเดียวกัน
 * 1. ไล่จากคนใกล้ไปไกล ใครกินพื้นที่ตรงเป้ามากสุดหลังหักส่วนที่ถูกคนข้างหน้าบัง คือคนที่โดน
 * 2. ไม่ทับใครเลย เฉียดใครใกล้สุดก็นับ เพราะภาพ มือ และตัวคนขยับไม่ตรงกันเป๊ะ
 * คนที่ยังไม่รู้ว่าเป็นใครไม่ยกให้คนข้าง ๆ เว้นแต่น่าจะเป็นคนนอก
 */
export function evaluateShot(input: ShotInput): ShotResult {
  const { aim, gun, targets, detectorReady, reach = [0, Infinity], maxAgeMs = CONFIG.hit.maxAgeMs } = input;
  if (!detectorReady) return { hit: false, reason: 'detector-down' };
  if (targets.length === 0) return { hit: false, reason: 'no-people' };

  const fresh = targets.filter((t) => t.ageMs <= maxAgeMs);
  if (fresh.length === 0) {
    return { hit: false, reason: 'stale', ageMs: Math.min(...targets.map((t) => t.ageMs)) };
  }

  let light = 1;
  const measured = [...fresh].sort((a, b) => b.size - a.size).map((t) => {
    const depth = Math.max(t.head ? depthInRect(t.head, aim) : -Infinity, depthInRect(t.body, aim));
    const covered = Math.max(0, Math.min(1, 0.5 + depth / (2 * CONFIG.hit.softEdge * t.size)));
    const share = covered * light;
    light -= share;
    return { t, gap: Math.max(0, -depth), share, near: -depth <= Math.max(reach[0], Math.min(reach[1], t.size * gun.assist)) };
  });

  const direct = measured.reduce((a, b) => (b.share > a.share ? b : a));
  const beside = measured.filter((m) => m.near).sort((a, b) => a.gap - b.gap);
  const first = direct.share >= CONFIG.hit.minShare ? direct : beside[0];
  if (!first) {
    const closest = measured.reduce((a, b) => (b.gap < a.gap ? b : a));
    return { hit: false, reason: 'outside', targetId: closest.t.id, distance: closest.gap };
  }
  const chosen = first.t.unsure && first.t.outsider ? (beside.find(({ t }) => !t.unsure && !t.out) ?? first) : first;

  const { t } = chosen;
  const zone: Zone = t.head && contains(t.head, aim) ? 'head' : 'body';
  const clear = chosen.share >= CONFIG.hit.clearShare;
  if (t.unsure) return { hit: false, reason: 'unsure', targetId: t.id, zone, clear };
  if (t.out) return { hit: false, reason: 'already-out', targetId: t.id };
  return { hit: true, targetId: t.id, zone, damage: gun[zone], clear };
}
