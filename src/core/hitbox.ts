import { CONFIG } from '../config';
import { distance, midpoint, type Capsule, type Point, type Rect } from './geometry';
import { LM, type Pose, type PosePoint } from './pose';

export interface Hitbox {
  head: Rect | null;
  body: Rect | null;
  /** คอ แขน ขา ยิงโดนนับเป็นตัว */
  limbs: Capsule[];
  /** จุดกลางลำตัว ใช้จับคู่คนเดิมข้ามเฟรม */
  center: Point;
  /** ความยาวลำตัวโดยประมาณ ใช้เทียบใกล้ไกล */
  size: number;
}

type HitboxConfig = typeof CONFIG.hitbox;

/** กำหนดความกว้าง: ไม่รวมแขนและเท้า เพราะกางแล้วกรอบจะครอบอากาศข้างตัว */
const WIDTH_POINTS = [
  LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip, LM.leftKnee, LM.rightKnee,
];
/** กำหนดความสูง: ถึงเท้า */
const HEIGHT_POINTS = [
  ...WIDTH_POINTS, LM.leftAnkle, LM.rightAnkle,
  LM.leftHeel, LM.rightHeel, LM.leftToe, LM.rightToe,
];

/**
 * สร้างกรอบหัวและลำตัวจากจุดร่างกาย ผลลัพธ์อยู่ในหน่วยเดียวกับจุดที่ส่งมา
 * คืน null ถ้าไม่เห็นไหล่เลย (ข้อมูลไม่พอบอกตำแหน่งตัว)
 */
export function buildHitbox(pose: Pose, cfg: HitboxConfig = CONFIG.hitbox): Hitbox | null {
  const seen = (i: number): PosePoint | null => {
    const p = pose[i];
    return p && p.visibility >= cfg.minVisibility ? p : null;
  };

  const ls = seen(LM.leftShoulder);
  const rs = seen(LM.rightShoulder);
  const shoulder = pair(ls, rs);
  if (!shoulder) return null;

  const hip = pair(seen(LM.leftHip), seen(LM.rightHip));
  const shoulderWidth = ls && rs ? distance(ls, rs) : 0;
  const torso = hip ? distance(shoulder, hip) : shoulderWidth * cfg.torsoFromShoulders;
  const size = Math.max(torso, shoulderWidth);
  if (size <= 0) return null;

  const head = headRect(pose, seen, shoulderWidth, torso, cfg);
  return {
    head,
    limbs: limbsOf(seen, head, shoulder, size, cfg),
    body: bodyRect(seen, shoulder, hip !== null, torso, size, cfg),
    center: hip ? midpoint(shoulder, hip) : { x: shoulder.x, y: shoulder.y + torso / 2 },
    size,
  };
}

function pair(a: PosePoint | null, b: PosePoint | null): Point | null {
  if (a && b) return midpoint(a, b);
  return a ?? b;
}

function limbsOf(
  seen: (i: number) => PosePoint | null,
  head: Rect | null,
  shoulder: Point,
  size: number,
  cfg: HitboxConfig,
): Capsule[] {
  const limbs: Capsule[] = [];
  const add = (from: number, to: number, radius: number) => {
    const [a, b] = [seen(from), seen(to)];
    if (a && b) limbs.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, radius: radius * size });
  };
  // ไม่มีคอ ช่องระหว่างคางกับไหล่จะยิงไม่โดน ซึ่งเป็นตรงกลางตัวพอดีเวลาเพื่อนนั่งหรืออยู่ใกล้
  if (head) limbs.push({ a: { x: head.x + head.width / 2, y: head.y + head.height / 2 }, b: shoulder, radius: head.height * cfg.neckRadius });
  add(LM.leftShoulder, LM.leftElbow, cfg.upperArmRadius);
  add(LM.rightShoulder, LM.rightElbow, cfg.upperArmRadius);
  add(LM.leftElbow, LM.leftWrist, cfg.forearmRadius);
  add(LM.rightElbow, LM.rightWrist, cfg.forearmRadius);
  add(LM.leftHip, LM.leftKnee, cfg.thighRadius);
  add(LM.rightHip, LM.rightKnee, cfg.thighRadius);
  add(LM.leftKnee, LM.leftAnkle, cfg.shinRadius);
  add(LM.rightKnee, LM.rightAnkle, cfg.shinRadius);
  return limbs;
}

function headRect(
  pose: Pose,
  seen: (i: number) => PosePoint | null,
  shoulderWidth: number,
  torso: number,
  cfg: HitboxConfig,
): Rect | null {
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

function bodyRect(
  seen: (i: number) => PosePoint | null,
  shoulder: Point,
  hasHip: boolean,
  torso: number,
  size: number,
  cfg: HitboxConfig,
): Rect {
  const xs = WIDTH_POINTS.map(seen).filter((p) => p !== null).map((p) => p.x);
  const ys = HEIGHT_POINTS.map(seen).filter((p) => p !== null).map((p) => p.y);
  let left = Math.min(...xs) - size * cfg.bodyPadX;
  let right = Math.max(...xs) + size * cfg.bodyPadX;
  const top = Math.min(...ys) - size * cfg.bodyPadTop;
  let bottom = Math.max(...ys) + size * cfg.bodyPadBottom;

  if (!hasHip) bottom = Math.max(bottom, shoulder.y + torso);
  const minWidth = torso * cfg.bodyMinWidth;
  if (right - left < minWidth) {
    const mid = (left + right) / 2;
    left = mid - minWidth / 2;
    right = mid + minWidth / 2;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
