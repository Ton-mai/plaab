import type { Point, Rect } from './geometry';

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
 * อกหันไปทางไหนจากแนวไหล่สามมิติของ MediaPipe เรเดียน 0 คือหันหากล้อง บวกคือหันไปทางขวาของภาพ
 * @param world จุดร่างกายหน่วยเมตร +x ขวาของภาพ +z ออกห่างจากกล้อง
 */
export function chestTurn(world: readonly { x: number; z: number }[] | undefined): number {
  const [l, r] = [world?.[LM.leftShoulder], world?.[LM.rightShoulder]];
  return l && r ? Math.atan2(l.z - r.z, l.x - r.x) : NaN;
}
