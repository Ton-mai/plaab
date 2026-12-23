import { cameraRotation, forward, heading } from '../core/orientation';
import { HeadingLog, StepMeter } from '../core/senses';
import { screenAngle } from './motion';

/** ไจโรและมาตรวัดความเร่งของเครื่องนี้: หันไปทางไหน และกำลังเดินไหม */
export class BodySense {
  readonly heading = new HeadingLog();
  readonly steps = new StepMeter();

  private readonly onTurn = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const rotation = cameraRotation(e.alpha, e.beta, e.gamma, screenAngle());
    this.heading.add(heading(rotation), Math.asin(Math.max(-1, Math.min(1, forward(rotation).y))), performance.now());
  };
  private readonly onShake = ({ acceleration: a, accelerationIncludingGravity: g }: DeviceMotionEvent): void => {
    // บางเครื่องให้มาแต่ค่าที่รวมแรงโน้มถ่วง
    const force = a?.x != null ? Math.hypot(a.x, a.y ?? 0, a.z ?? 0) : g?.x != null ? Math.abs(Math.hypot(g.x, g.y ?? 0, g.z ?? 0) - 9.81) : null;
    if (force !== null) this.steps.add(force, performance.now());
  };

  private readonly onHide = (): void => {
    // บางเครื่องเริ่มนับทิศใหม่หลังสลับแอป ให้ตั้งทิศอีกครั้งดีกว่าชี้ผิดคน
    if (document.visibilityState === 'hidden') this.heading.reset();
  };

  start(): void {
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('deviceorientation', this.onTurn);
    window.addEventListener('devicemotion', this.onShake);
  }

  stop(): void {
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('deviceorientation', this.onTurn);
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
