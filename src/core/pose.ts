import { CONFIG } from '../config';
import { contains, turnBetween, type Point, type Rect } from './geometry';

export interface PosePoint extends Point {
  visibility: number;
}

/** 33 จุดของ MediaPipe Pose */
export type Pose = PosePoint[];

export const POSE_POINTS = 33;
/** x, y, visibility ต่อจุด */
export const POSE_STRIDE = 3;

/** หมายเลขจุดที่เกมใช้ ชื่อซ้ายขวาเป็นของตัวคนในภาพ */
export const LM = {
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftToe: 31,
  rightToe: 32,
} as const;

/** สองไหล่ สองสะโพก */
const TRUNK = [LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip] as const;
const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };

/** เส้นเชื่อมสำหรับวาดในโหมด debug */
export const BONES: ReadonlyArray<readonly [number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
];

/** แปลงผลดิบ (พิกัด 0-1 ของส่วนที่ส่งไปตรวจ) เป็นพิกเซลวิดีโอเต็มภาพ */
export function decodePoses(data: Float32Array, region: Rect): Pose[] {
  const perPose = POSE_POINTS * POSE_STRIDE;
  const poses: Pose[] = [];
  for (let start = 0; start + perPose <= data.length; start += perPose) {
    const pose: Pose = [];
    for (let i = start; i < start + perPose; i += POSE_STRIDE) {
      pose.push({
        x: region.x + data[i]! * region.width,
        y: region.y + data[i + 1]! * region.height,
        visibility: data[i + 2]!,
      });
    }
    poses.push(pose);
  }
  return poses;
}

/**
 * อกหันไปทางไหน จากจุดสามมิติของโมเดล เรเดียน 0 คือหันหากล้อง บวกคือหันไปทางขวาของภาพ
 * NaN คือเชื่อไม่ได้ ตอนอยู่ใกล้จนเห็นแค่บางส่วน โมเดลเดาท่าทางส่วนที่เหลือเอง วัดจากภาพจริงแล้วผิดบ่อยเมื่อ
 * ไหล่ข้างใดอยู่นอกภาพ สะโพกอยู่สูงกว่าไหล่ หรือไหล่กับสะโพกบิดคนละทาง
 * @param seen จุดเดียวกันในภาพ สัดส่วน 0-1 ของภาพที่ส่งไปตรวจ
 */
export function chestTurn(world: readonly { x: number; y: number; z: number }[] | undefined, seen: readonly Point[] | undefined): number {
  const [ls, rs, lh, rh] = TRUNK.map((i) => world?.[i]);
  if (!ls || !rs || !lh || !rh || !seen) return NaN;
  const inside = [LM.leftShoulder, LM.rightShoulder].every((i) => contains(WHOLE, seen[i]!));
  const chest = Math.atan2(ls.z - rs.z, ls.x - rs.x);
  const twist = Math.abs(turnBetween(chest, Math.atan2(lh.z - rh.z, lh.x - rh.x)));
  return inside && lh.y + rh.y > ls.y + rs.y && twist < CONFIG.hitbox.maxTwist * (Math.PI / 180) ? chest : NaN;
}
