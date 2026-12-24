import { Vector3 } from 'three';
import { CONFIG } from './config';
import { turnBetween } from './core/geometry';
import { forward, heading, project, toCamera } from './core/orientation';
import { COLORS, type Overlay } from './ui/overlay';
import { Motion } from './vision/motion';

const RAD = Math.PI / 180;
const between = ([from, to]: readonly [number, number]) => from + Math.random() * (to - from);

/** กล่องยาที่ลอยอยู่ข้าง ๆ เรา เห็นเฉพาะจอเรา ต้องละสายตาจากคู่แข่งไปยิงเก็บ เจ้าของห้องเป็นคนให้และเติมเลือด */
export class FirstAid {
  private readonly motion = new Motion();
  private rotation: ReturnType<Motion['read']> = null;
  private place: Vector3 | null = null;
  private bornAt = 0;
  /** เพิ่งยิงเก็บไป รอเจ้าของห้องยืนยันถึงเวลานี้ */
  private quietUntil = 0;

  constructor(
    /** กว้าง 1 หน่วยเท่ากับกี่ส่วนของความกว้างภาพ */
    private readonly picture: { image: HTMLImageElement; fill: number },
    private readonly cfg: typeof CONFIG.room.kit = CONFIG.room.kit,
  ) {}

  start(): void {
    this.motion.start();
  }

  stop(): void {
    this.motion.stop();
  }

  /** @param offered เจ้าของห้องบอกว่ามีกล่องให้เก็บ */
  update(now: number, offered: boolean): void {
    this.rotation = this.motion.read(now);
    if (!offered) {
      this.place = null;
      this.quietUntil = 0;
    } else if (!this.place && this.rotation && now > this.quietUntil) {
      const { aside, pitch, distance } = this.cfg;
      const yaw = heading(this.rotation.rotation) + (Math.random() < 0.5 ? -1 : 1) * between(aside) * RAD;
      const up = between(pitch) * RAD;
      this.place = new Vector3(-Math.sin(yaw) * Math.cos(up), Math.sin(up), -Math.cos(yaw) * Math.cos(up)).multiplyScalar(distance);
      this.bornAt = now;
    }
  }

  aimed(): boolean {
    return this.place !== null && this.rotation !== null && forward(this.rotation.rotation).angleTo(this.place) < this.cfg.reach * RAD;
  }

  /** ยิงโดนแล้ว */
  take(now: number): void {
    this.place = null;
    this.quietUntil = now + 1500;
  }

  /** ต้องหันซ้ายและเงยอีกกี่องศาจึงเจอกล่อง สำหรับแผงดีบัก */
  get offset(): { left: number; up: number } | null {
    if (!this.place || !this.rotation) return null;
    const { rotation } = this.rotation;
    const { x, y, z } = this.place;
    const flat = Math.hypot(x, z);
    return { left: turnBetween(Math.atan2(-x, -z), heading(rotation)) / RAD, up: (Math.atan2(y, flat) - Math.asin(forward(rotation).y)) / RAD };
  }

  draw(now: number, overlay: Overlay, focalPx: number): void {
    if (!this.place || !this.rotation) return;
    const { rotation } = this.rotation;
    const { image, fill } = this.picture;
    const bob = 0.05 * Math.sin(now / 420);
    const seen = toCamera({ x: this.place.x, y: this.place.y + bob, z: this.place.z }, rotation);
    const p = project(seen, focalPx, overlay);
    const margin = 30;
    if (!p || p.x < margin || p.x > overlay.width - margin || p.y < margin || p.y > overlay.height - margin) {
      overlay.pointer(Math.atan2(-seen.y, seen.x), COLORS.white, image);
      return;
    }
    const up = toCamera({ x: 0, y: 1, z: 0 }, rotation);
    const grow = Math.min(1, (now - this.bornAt) / 260);
    const width = this.cfg.width * p.pixelsPerMetre * grow;
    overlay.sprite(image, p, width / fill, Math.atan2(up.x, up.y));
    overlay.label(`กล่องยา +${this.cfg.heal}`, p.x, p.y - width * 0.52, 'center', 16);
  }
}
