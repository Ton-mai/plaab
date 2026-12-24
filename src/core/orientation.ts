import { Euler, Quaternion, Vector3 } from 'three';
import { CONFIG } from '../config';
import type { Point, Size } from './geometry';
import type { Vec3 } from './drones';

const RAD = Math.PI / 180;
/** แกนของเซนเซอร์อ้างจากเครื่องวางหงาย แต่กล้องหลังมองทะลุหลังเครื่อง */
const LOOK_THROUGH_BACK = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const SCREEN_AXIS = new Vector3(0, 0, 1);

/**
 * มุมจาก deviceorientation (องศา) เป็นทิศที่กล้องหลังมอง
 * @param screenAngle จอหมุนจากแนวตั้งปกติกี่องศา
 */
export function cameraRotation(alpha: number, beta: number, gamma: number, screenAngle: number): Quaternion {
  return deviceRotation(alpha, beta, gamma)
    .multiply(LOOK_THROUGH_BACK)
    .multiply(new Quaternion().setFromAxisAngle(SCREEN_AXIS, -screenAngle * RAD));
}

/** การหมุนของตัวเครื่อง: -Z คือขอบบนของเครื่อง +Y คือหน้าจอ */
export function deviceRotation(alpha: number, beta: number, gamma: number): Quaternion {
  return new Quaternion().setFromEuler(new Euler(beta * RAD, alpha * RAD, -gamma * RAD, 'YXZ'));
}

/** เวกเตอร์หนึ่งหน่วยที่กลางจอชี้ไป */
export function forward(rotation: Quaternion): Vector3 {
  return new Vector3(0, 0, -1).applyQuaternion(rotation);
}

/** ทิศที่หันในแนวราบ เรเดียน บวกคือซ้าย */
export function heading(rotation: Quaternion): number {
  const f = forward(rotation);
  return Math.atan2(-f.x, -f.z);
}

/** ความยาวโฟกัสเป็นพิกเซลวิดีโอ จากมุมกว้างของกล้องตามด้านยาวของภาพ */
export function focalLength(video: Size, longSideFovDeg: number): number {
  return Math.max(video.width, video.height) / 2 / Math.tan((longSideFovDeg * RAD) / 2);
}

/** ตำแหน่งในห้องเมื่อมองจากกล้อง: +x ขวาของจอ +y บนของจอ -z ข้างหน้า */
export function toCamera(position: Vec3, rotation: Quaternion): Vector3 {
  return new Vector3(position.x, position.y, position.z).applyQuaternion(rotation.clone().invert());
}

/** คืนจุดบนจอและจำนวนพิกเซลต่อเมตรที่ระยะนั้น หรือ null ถ้าอยู่ข้างหลัง */
export function project(inCamera: Vec3, focalPx: number, view: Size): (Point & { pixelsPerMetre: number }) | null {
  if (inCamera.z > -0.1) return null;
  const pixelsPerMetre = focalPx / -inCamera.z;
  return { x: view.width / 2 + inCamera.x * pixelsPerMetre, y: view.height / 2 - inCamera.y * pixelsPerMetre, pixelsPerMetre };
}

/**
 * ทำให้โดรนนิ่งเทียบกับห้องในภาพ: หน่วงทิศให้ตรงกับภาพกล้องที่มาช้ากว่า
 * และกรองมือสั่นเฉพาะตอนถือนิ่ง ตอนหันเร็วแทบไม่กรอง โดรนจึงไม่ไถลตามกล้อง
 */
export class Steadicam {
  private samples: { at: number; rotation: Quaternion }[] = [];
  private smooth: Quaternion | null = null;
  private lastRead = 0;
  private rate = 0;

  constructor(private readonly cfg: Pick<typeof CONFIG.drones, 'cameraLagMs' | 'steadyMs' | 'freezeTurn'> = CONFIG.drones) {}

  add(rotation: Quaternion, at: number): void {
    this.samples.push({ rotation, at });
  }

  /** turnRate คือความเร็วที่กล้องหัน องศาต่อวินาที */
  read(now: number): { rotation: Quaternion; turnRate: number } | null {
    const target = this.at(now - this.cfg.cameraLagMs);
    if (!target) return null;
    const delta = now - this.lastRead;
    this.lastRead = now;
    if (!this.smooth || delta > 500) {
      this.smooth = target.clone();
      this.rate = 0;
    } else if (delta > 0) {
      // วัดจากช่วงยาวกว่าเฟรมเดียว จอ 120 Hz เร็วกว่าเซนเซอร์ บางเฟรมจึงไม่มีค่าใหม่
      const before = this.at(now - this.cfg.cameraLagMs - 50)!;
      const rate = before.angleTo(target) / RAD / 0.05;
      this.rate += (rate - this.rate) * (1 - Math.exp(-delta / 60));
      const [still, fast] = this.cfg.steadyMs;
      const lag = still + (fast - still) * Math.min(1, Math.max(this.rate, rate) / this.cfg.freezeTurn[1]);
      this.smooth.slerp(target, 1 - Math.exp(-delta / lag));
    }
    return { rotation: this.smooth, turnRate: this.rate };
  }

  /** ทิศ ณ เวลานั้น แทรกระหว่างค่าที่อ่านได้ */
  private at(time: number): Quaternion | null {
    const { samples } = this;
    while (samples.length > 2 && samples[1]!.at < time - 200) samples.shift();
    const next = samples.findIndex((s) => s.at >= time);
    if (next === -1) return samples.at(-1)?.rotation ?? null;
    if (next === 0) return samples[0]!.rotation;
    const [a, b] = [samples[next - 1]!, samples[next]!];
    return a.rotation.clone().slerp(b.rotation, (time - a.at) / (b.at - a.at || 1));
  }
}
