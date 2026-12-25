import { CONFIG } from '../config';
import { distance, midpoint, type Point, type Rect } from './geometry';
import { LM, type Pose, type PosePoint } from './pose';

type HitboxConfig = typeof CONFIG.hitbox;

/** สิ่งที่อ่านได้จากโครงร่าง */
export interface Posture {
  head: Rect | null;
  /** จากไหล่ถึงสะโพก null ถ้าไม่เห็นสะโพก */
  torso: number | null;
  /** มืออยู่ต่ำกว่าไหล่กี่ช่วงลำตัว 0 คือระดับไหล่ 1 คือห้อยถึงสะโพก null คือไม่เห็นมือ */
  hands: number | null;
  /** เท้าซ้ายห่างจากเท้าขวาเท่าไรในภาพ (ช่วงลำตัว) null คือไม่เห็นเท้า */
  stride: Point | null;
}

/** null ถ้าไม่เห็นไหล่เลย */
export function readPosture(pose: Pose, cfg: HitboxConfig = CONFIG.hitbox): Posture | null {
  const seen = (i: number): PosePoint | null => {
    const p = pose[i];
    return p && p.visibility >= cfg.minVisibility ? p : null;
  };
  const [ls, rs] = [seen(LM.leftShoulder), seen(LM.rightShoulder)];
  const shoulder = pair(ls, rs);
  if (!shoulder) return null;
  const hip = pair(seen(LM.leftHip), seen(LM.rightHip));
  const width = ls && rs ? distance(ls, rs) : 0;
  const torso = hip ? distance(shoulder, hip) : width * cfg.torsoFromShoulders;
  if (torso <= 0) return null;
  const [la, ra] = [seen(LM.leftAnkle), seen(LM.rightAnkle)];
  const wrists = [seen(LM.leftWrist), seen(LM.rightWrist)].filter((p) => p !== null);
  return {
    head: headRect(pose, seen, width, torso, cfg),
    torso: hip ? torso : null,
    hands: wrists.length === 0 ? null : wrists.reduce((sum, p) => sum + (p.y - shoulder.y) / torso, 0) / wrists.length,
    stride: la && ra ? { x: (la.x - ra.x) / torso, y: (la.y - ra.y) / torso } : null,
  };
}

/** จุดร่างกายที่เห็นอยู่ในกรอบกี่ส่วน โครงที่ล้นออกไปคือโมเดลวาดมั่ว */
export function fitOf(pose: Pose, box: Rect, cfg: HitboxConfig = CONFIG.hitbox): number {
  const margin = { x: box.width * cfg.fitMargin, y: box.height * cfg.fitMargin };
  const seen = FIT_POINTS.map((i) => pose[i]!).filter((p) => p.visibility >= cfg.minVisibility);
  const inside = seen.filter(
    (p) => p.x >= box.x - margin.x && p.x <= box.x + box.width + margin.x && p.y >= box.y - margin.y && p.y <= box.y + box.height + margin.y,
  );
  return seen.length === 0 ? 0 : inside.length / seen.length;
}

const FIT_POINTS = [0, LM.leftEar, LM.rightEar, LM.leftShoulder, LM.rightShoulder, LM.leftElbow, LM.rightElbow, LM.leftHip, LM.rightHip];

/** ขอบภาพตัดตัวเขาด้านไหนบ้าง ตัวจริงยังยาวต่อออกไปนอกจอ */
export interface Cut {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
}

/** รูปร่างที่ใช้ตัดสินว่าเป้าทับตัวไหม */
export interface Shape {
  head: Rect | null;
  body: Rect;
}

/**
 * กรอบจากตัวหาคนครอบทั้งตัว มุมบนสองข้างของหัวจึงเป็นอากาศ
 * แยกเป็นหัวกับตัว และยืดด้านที่ขอบภาพตัดไว้ เล็งเลยไปนิดเดียวจะได้ยังโดน
 * @param head หัวที่อ่านได้จากโครงร่าง null คือประมาณจากกรอบ
 */
export function shapeOf(box: Rect, cut: Cut, size: number, head: Rect | null, cfg: HitboxConfig = CONFIG.hitbox): Shape {
  const middle = box.x + box.width / 2;
  const skull = { width: size * cfg.headFromTorso * cfg.headAspect, height: size * cfg.headFromTorso };
  const top = head ?? (cut.top ? null : { x: middle - skull.width / 2, y: box.y, ...skull });
  const inset = Math.max(0, Math.min(box.width * cfg.bodyInset, (box.width - size * cfg.bodyMinWidth) / 2));
  const left = cut.left ? box.x - size * cfg.beyondSide : box.x + inset;
  const right = cut.right ? box.x + box.width + size * cfg.beyondSide : box.x + box.width - inset;
  // ตัวเริ่มใต้คาง ถ้าหัวอยู่ผิดที่ให้เชื่อกรอบ
  const chin = top ? Math.min(top.y + top.height * cfg.chin, box.y + box.height * 0.6) : box.y - size * cfg.beyondTop;
  const bottom = box.y + box.height + (cut.bottom ? size * cfg.beyondBottom : 0);
  return { head: top, body: { x: left, y: chin, width: right - left, height: Math.max(1, bottom - chin) } };
}

function pair(a: PosePoint | null, b: PosePoint | null): Point | null {
  if (a && b) return midpoint(a, b);
  return a ?? b;
}

function headRect(pose: Pose, seen: (i: number) => PosePoint | null, shoulderWidth: number, torso: number, cfg: HitboxConfig): Rect | null {
  const le = seen(LM.leftEar);
  const re = seen(LM.rightEar);
  let center = pair(le, re);
  if (!center) {
    // ไม่เห็นหู ใช้ค่าเฉลี่ยของจุดตา จมูก ปากที่เห็นแทน (เป็นแค่ตำแหน่ง ไม่ได้ใช้จำหน้า)
    const face = pose.slice(0, 11).filter((p) => p.visibility >= cfg.minVisibility);
    if (face.length === 0) return null;
    center = {
      x: face.reduce((sum, p) => sum + p.x, 0) / face.length,
      y: face.reduce((sum, p) => sum + p.y, 0) / face.length,
    };
  }
  const height = Math.max(
    le && re ? distance(le, re) * cfg.headFromEars : 0,
    shoulderWidth * cfg.headFromShoulders,
    torso * cfg.headFromTorso,
  );
  const width = height * cfg.headAspect;
  return {
    x: center.x - width / 2,
    y: center.y - height / 2 - height * cfg.headLift,
    width,
    height,
  };
}
