import type { Quaternion } from 'three';
import { cameraRotation, Steadicam } from '../core/orientation';

type Permission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * ขอใช้เซนเซอร์หมุนเครื่อง iPhone ต้องเรียกทันทีในจังหวะที่แตะปุ่ม ก่อน await ใด ๆ
 * Android และเบราว์เซอร์อื่นไม่ต้องขอ ถูกปฏิเสธก็เล่นได้ โดรนจะบินอยู่ในจอแทน
 */
export async function askMotionPermission(): Promise<void> {
  try {
    // เรียกทั้งคู่ก่อน await iPhone ถามผู้เล่นครั้งเดียว
    await Promise.all([window.DeviceOrientationEvent, window.DeviceMotionEvent].map((e) => (e as unknown as Permission | undefined)?.requestPermission?.()));
  } catch (error) {
    console.warn('ขอใช้เซนเซอร์หมุนเครื่องไม่ได้', error);
  }
}

/** ทิศที่กล้องหลังหันอยู่ อ่านแล้วทิ้ง ไม่เก็บและไม่ส่งออก */
export class Motion {
  private readonly steadicam = new Steadicam();
  private readonly onReading = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    this.steadicam.add(cameraRotation(e.alpha, e.beta, e.gamma, screenAngle()), performance.now());
  };

  start(): void {
    window.addEventListener('deviceorientation', this.onReading);
  }

  stop(): void {
    window.removeEventListener('deviceorientation', this.onReading);
  }

  /** เรียกเฟรมละครั้ง คืน null ถ้ายังไม่มีข้อมูลจากเซนเซอร์ */
  read(now: number): { rotation: Quaternion; turnRate: number } | null {
    return this.steadicam.read(now);
  }
}

export function screenAngle(): number {
  // iPhone รุ่นเก่ามีแค่ window.orientation
  const legacy = (window as { orientation?: unknown }).orientation;
  return typeof legacy === 'number' ? legacy : (screen.orientation?.angle ?? 0);
}
