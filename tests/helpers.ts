import type { Rect } from '../src/core/geometry';
import type { Camera, Found, Tracker } from '../src/core/tracker';
import { LM, POSE_POINTS, type Pose } from '../src/core/pose';
import type { ShotTarget } from '../src/core/shooting';

/** คนยืนหันหน้า ลำตัวยาว 100 ไหล่กว้าง 80 กลางไหล่อยู่ที่ (cx, shoulderY) */
export function standingPose(cx = 500, shoulderY = 300, scale = 1): Pose {
  const pose: Pose = Array.from({ length: POSE_POINTS }, () => ({ x: cx, y: shoulderY, visibility: 0 }));
  const put = (i: number, dx: number, dy: number) => {
    pose[i] = { x: cx + dx * scale, y: shoulderY + dy * scale, visibility: 0.95 };
  };
  put(0, 0, -45);
  put(LM.leftEar, 16, -50);
  put(LM.rightEar, -16, -50);
  put(LM.leftShoulder, 40, 0);
  put(LM.rightShoulder, -40, 0);
  put(LM.leftHip, 25, 100);
  put(LM.rightHip, -25, 100);
  put(LM.leftWrist, 30, 20);
  put(LM.rightWrist, -30, 20);
  put(LM.leftKnee, 25, 190);
  put(LM.rightKnee, -25, 190);
  put(LM.leftAnkle, 25, 280);
  put(LM.rightAnkle, -25, 280);
  return pose;
}

/** กรอบที่ตัวหาคนให้กับคนใน standingPose */
export function personBox(cx = 500, shoulderY = 300, scale = 1): Rect {
  return { x: cx - 55 * scale, y: shoulderY - 75 * scale, width: 110 * scale, height: 365 * scale };
}

export const FRAME: Rect = { x: 0, y: 0, width: 1280, height: 720 };
export const LENS = { focalPx: 985, centre: { x: 640, y: 360 } };
/** กล้องหันไปทาง yaw องศา null คือไม่มีเซนเซอร์ */
export const looking = (yaw: number | null, tilt = 0): Camera => ({ gaze: yaw === null ? null : { yaw: (yaw * Math.PI) / 180, tilt: (tilt * Math.PI) / 180 }, lens: LENS });

/** หาคนหนึ่งรอบ กรอบที่ไม่บอกความมั่นใจถือว่าชัด */
export function find(tracker: Tracker, boxes: readonly (Rect | Found)[], at: number, camera = looking(null), region = FRAME): number[] {
  return tracker.find(boxes.map((b) => ('box' in b ? b : { box: b, score: 0.9 })), region, FRAME, at, camera);
}

export function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

export function target(over: Partial<ShotTarget> = {}): ShotTarget {
  return {
    id: 1,
    head: rect(90, 0, 20, 30),
    body: rect(70, 25, 60, 200),
    size: 100,
    ageMs: 50,
    out: false,
    ...over,
  };
}
