import type { Rect } from '../src/core/geometry';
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
  put(LM.leftKnee, 25, 190);
  put(LM.rightKnee, -25, 190);
  put(LM.leftAnkle, 25, 280);
  put(LM.rightAnkle, -25, 280);
  return pose;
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
