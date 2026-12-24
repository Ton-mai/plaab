import { Vector3 } from 'three';
import { turnBetween } from '../core/geometry';
import { cameraRotation, deviceRotation, forward, heading } from '../core/orientation';
import type { Shifts } from '../core/recognizer';
import { HeadingLog, StepMeter } from '../core/senses';
import { screenAngle } from './motion';

const RAD = Math.PI / 180;
/** ค่าจากเข็มทิศกับไจโรมาคนละจังหวะ ห่างกันเกินนี้ไม่เอามาเทียบ */
const PAIR_MS = 60;

type Compass = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

/** ไจโร เข็มทิศ และมาตรวัดความเร่งของเครื่องนี้: หันไปทางไหน และกำลังเดินไหม เปิดไว้ตลอดที่อยู่ในห้อง */
export class BodySense {
  readonly heading = new HeadingLog();
  readonly steps = new StepMeter();
  /** ทิศของเพื่อนที่รู้แล้ว ใช้ต่อรอบถัดไป */
  readonly shifts: Shifts = new Map();

  private readonly onTurn = (e: Compass): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const now = performance.now();
    const rotation = cameraRotation(e.alpha, e.beta, e.gamma, screenAngle());
    const yaw = heading(rotation);
    this.heading.add(yaw, Math.asin(Math.max(-1, Math.min(1, forward(rotation).y))), now);
    if (e.absolute) this.heading.addNorth(0, now);
    else if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0 && (e.webkitCompassAccuracy ?? 0) >= 0) {
      // iPhone บอกทิศของขอบบนเครื่อง ตามเข็มจากทิศเหนือ ถือแนวตั้งขอบบนชี้ฟ้า จึงใช้ไม่ได้
      const top = new Vector3(0, 0, -1).applyQuaternion(deviceRotation(e.alpha, e.beta, e.gamma));
      if (Math.hypot(top.x, top.z) > 0.7) this.heading.addNorth(turnBetween(-e.webkitCompassHeading * RAD, Math.atan2(-top.x, -top.z)), now);
    }
  };
  /** Android ส่งทิศจากเข็มทิศแยกมาอีกทาง */
  private readonly onAbsolute = (event: Event): void => {
    const e = event as DeviceOrientationEvent;
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const now = performance.now();
    const last = this.heading.latest;
    const rotation = cameraRotation(e.alpha, e.beta, e.gamma, screenAngle());
    if (last && now - last.at < PAIR_MS && Math.abs(forward(rotation).y) < 0.8) this.heading.addNorth(turnBetween(heading(rotation), last.yaw), now);
  };
  private readonly onShake = ({ acceleration: a, accelerationIncludingGravity: g }: DeviceMotionEvent): void => {
    // บางเครื่องให้มาแต่ค่าที่รวมแรงโน้มถ่วง
    const force = a?.x != null ? Math.hypot(a.x, a.y ?? 0, a.z ?? 0) : g?.x != null ? Math.abs(Math.hypot(g.x, g.y ?? 0, g.z ?? 0) - 9.81) : null;
    if (force !== null) this.steps.add(force, performance.now());
  };

  private readonly onHide = (): void => {
    // บางเครื่องเริ่มนับทิศใหม่หลังสลับแอป หาทิศใหม่ดีกว่าชี้ผิดคน
    if (document.visibilityState === 'hidden') this.heading.reset();
  };

  start(): void {
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('deviceorientation', this.onTurn);
    window.addEventListener('deviceorientationabsolute', this.onAbsolute);
    window.addEventListener('devicemotion', this.onShake);
  }

  stop(): void {
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('deviceorientation', this.onTurn);
    window.removeEventListener('deviceorientationabsolute', this.onAbsolute);
    window.removeEventListener('devicemotion', this.onShake);
  }
}

/** เครื่องนี้บอกทิศได้จริงไหม รอค่าแรกจากเซนเซอร์ */
export function hasCompass(waitMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      window.removeEventListener('deviceorientation', listen);
      resolve(ok);
    };
    const listen = (e: DeviceOrientationEvent) => e.alpha !== null && finish(true);
    const timer = setTimeout(() => finish(false), waitMs);
    window.addEventListener('deviceorientation', listen);
  });
}
