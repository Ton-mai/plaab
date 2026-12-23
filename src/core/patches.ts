import { CONFIG } from '../config';
import { distance, midpoint, type Point } from './geometry';
import { LM, type Pose } from './pose';

/** สี่เหลี่ยมเอียงได้บนภาพ: มุมเริ่ม และด้านสองด้าน */
export interface Patch {
  origin: Point;
  across: Point;
  down: Point;
}

/** หาบริเวณอกที่จะอ่านสีเสื้อ เอียงตามลำตัว ไม่แตะใบหน้าหรือแขน คืน null ถ้าไม่เห็นไหล่ */
export function chestPatch(
  pose: Pose,
  { chest }: Pick<typeof CONFIG.identity, 'chest'> = CONFIG.identity,
  minVisibility: number = CONFIG.hitbox.minVisibility,
): Patch | null {
  const seen = (i: number) => (pose[i] && pose[i].visibility >= minVisibility ? pose[i] : null);
  const [ls, rs, lh, rh] = [seen(LM.leftShoulder), seen(LM.rightShoulder), seen(LM.leftHip), seen(LM.rightHip)];
  const shoulder = ls && rs ? midpoint(ls, rs) : (ls ?? rs);
  if (!shoulder) return null;
  const shoulderWidth = ls && rs ? distance(ls, rs) : 0;
  // ไม่เห็นสะโพก เช่น เล็งซูมใกล้ ให้เดาว่าลำตัวตั้งตรง
  const hip = (lh && rh ? midpoint(lh, rh) : (lh ?? rh)) ?? { x: shoulder.x, y: shoulder.y + shoulderWidth * CONFIG.hitbox.torsoFromShoulders };
  const torso = distance(shoulder, hip);
  if (torso <= 0) return null;

  const width = Math.max(shoulderWidth * chest.width, torso * chest.minWidth);
  const down = { x: hip.x - shoulder.x, y: hip.y - shoulder.y };
  const across = { x: (down.y / torso) * width, y: (-down.x / torso) * width };
  return {
    origin: { x: shoulder.x + down.x * chest.from - across.x / 2, y: shoulder.y + down.y * chest.from - across.y / 2 },
    across,
    down: { x: down.x * (chest.to - chest.from), y: down.y * (chest.to - chest.from) },
  };
}

/** ค่า setTransform ที่วางพื้นที่นี้ลงช่องขนาด size x size คืน null ถ้าพื้นที่แบน */
export function patchTransform({ origin: o, across: u, down: v }: Patch, size: number): [number, number, number, number, number, number] | null {
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 1) return null;
  const [a, b, c, d] = [(v.y * size) / det, (-u.y * size) / det, (-v.x * size) / det, (u.x * size) / det];
  return [a, b, c, d, -(a * o.x + c * o.y), -(b * o.x + d * o.y)];
}
