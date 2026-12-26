import { Quaternion } from 'three';
import { CONFIG } from './config';
import type { Airspace, Drone, DroneField, Vec3 } from './core/drones';
import { coverTransform } from './core/geometry';
import { focalLength, forward, heading, project, toCamera } from './core/orientation';
import type { DroneView } from './drone/view';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';
import { Motion } from './vision/motion';

/** บอกวิธีเล่นตอนเริ่มนานเท่านี้ */
const HINT_MS = 4500;
/** กลับมาจากพักหรือสลับแอปแล้วเวลาอาจข้ามไปมาก ไม่ให้โดรนกระโดด */
const MAX_STEP_MS = 100;
/** จุดห่างขอบจอน้อยกว่านี้ถือว่าอยู่นอกจอ */
const MARGIN = 24;
const DEG = 180 / Math.PI;

export interface Seen {
  x: number;
  y: number;
  pixelsPerMetre: number;
}

/** ทิศของเครื่องและการวาดโดรนลงในห้องจริง ใช้ทั้งโหมดซ้อมและโหมดบุก */
export class DroneSky {
  rotation = new Quaternion();
  private readonly motion = new Motion();
  private hasSensor = false;
  private turnRate = 0;
  private played = 0;
  private zoom = 1;
  now = 0;

  constructor(
    private readonly hud: Hud,
    private readonly overlay: Overlay,
    private readonly view: DroneView,
  ) {
    hud.mountScene(view);
  }

  start(): void {
    this.motion.start();
  }

  stop(): void {
    this.motion.stop();
  }

  /** คืน null ระหว่างรอรู้ทิศ ค่อยปล่อยโดรนหลังจากนั้น */
  read(now: number, delta: number, zoom: number): { step: number; air: Airspace } | null {
    const step = Math.min(delta, MAX_STEP_MS);
    this.now = now;
    this.played += step;
    this.zoom = zoom;
    const reading = this.motion.read(now);
    if (reading) {
      this.hasSensor = true;
      this.rotation = reading.rotation;
      this.turnRate = reading.turnRate;
    } else if (this.played < CONFIG.drones.sensorWaitMs) return null;
    const { spread, pitch, fixedSpread, fixedPitch } = CONFIG.drones;
    const anchored = this.hasSensor;
    return { step, air: { heading: this.yaw, spread: anchored ? spread : fixedSpread, pitch: anchored ? pitch : fixedPitch, anchored, turnRate: this.turnRate } };
  }

  get aim(): Vec3 {
    return forward(this.rotation);
  }

  get yaw(): number {
    return heading(this.rotation);
  }

  show(field: DroneField, now: number, charge?: (slot: number) => number): void {
    this.view.render(field.drones, this.rotation, this.focal(), now, charge);
  }

  burst({ slot, position }: Drone): void {
    this.view.burst(slot, position, this.now);
  }

  /** จุดในห้องอยู่ตรงไหนของจอ null คืออยู่ข้างหลัง */
  locate(at: Vec3, overlay: Overlay): Seen | null {
    return project(toCamera(at, this.rotation), this.focal(), overlay);
  }

  /** หลอดเลือด และลูกศรชี้ลำที่อยู่นอกจอ each ได้ตำแหน่งบนจอของโดรนหรือลูกศร */
  draw(field: DroneField, overlay: Overlay, debug: boolean, name: (drone: Drone) => string, each?: (drone: Drone, at: Seen, onScreen: boolean) => void): void {
    const aimed = field.find(this.aim)?.drone;
    const { halfWidth, halfHeight, coreRadius } = CONFIG.drones;
    for (const drone of field.drones) {
      if (drone.state !== 'flying') continue;
      const p = this.locate(drone.position, overlay);
      if (!p || p.x < MARGIN || p.x > overlay.width - MARGIN || p.y < MARGIN || p.y > overlay.height - MARGIN) {
        const { x, y } = toCamera(drone.position, this.rotation);
        each?.(drone, { ...overlay.pointer(Math.atan2(-y, x)), pixelsPerMetre: 0 }, false);
        continue;
      }
      const { scale, hp: maxHp } = drone.spec;
      const metre = p.pixelsPerMetre * scale;
      const box = (w: number, h: number) => ({ x: p.x - w * metre, y: p.y - h * metre, width: w * 2 * metre, height: h * 2 * metre });
      if (debug) overlay.hitboxes({ id: drone.slot + 1, name: 'โดรน', head: box(coreRadius, coreRadius), body: box(halfWidth, halfHeight), aimed: drone === aimed });
      each?.(drone, p, true);
      overlay.health(p.x, p.y - 0.42 * metre, halfWidth * 1.4 * metre, drone.hp / maxHp, [name(drone), drone.hp].filter(Boolean).join(' '), maxHp);
    }
  }

  notice(): string {
    if (this.played < CONFIG.drones.sensorWaitMs || this.played > HINT_MS) return '';
    return this.hasSensor ? 'หมุนเครื่องหาโดรน ลูกศรบอกทาง' : 'รอโดรนบินผ่านเป้าแล้วยิง';
  }

  debugLines(field: DroneField): string[] {
    const flying = field.drones.filter((d) => d.state === 'flying');
    return [
      `เซนเซอร์หมุนเครื่อง ${this.hasSensor ? 'ใช้ได้' : 'ไม่มีหรือไม่ได้อนุญาต'}`,
      `หัน ${(this.yaw * DEG).toFixed(0)} องศา เงย ${(Math.asin(this.aim.y) * DEG).toFixed(0)} องศา หมุน ${this.turnRate.toFixed(0)} องศา/วิ`,
      `โดรนบินอยู่ ${flying.length} ลำ`,
      // ตำแหน่งในห้อง ต้องคงที่ระหว่างหันกล้อง
      flying.map(({ slot, position: p }) => `ลำ ${slot + 1}: ${(Math.atan2(-p.x, -p.z) * DEG).toFixed(1)} องศา เงย ${(Math.atan2(p.y, Math.hypot(p.x, p.z)) * DEG).toFixed(1)} ${Math.hypot(p.x, p.y, p.z).toFixed(1)} ม.`).join('  '),
    ];
  }

  /** โฟกัสเป็นพิกเซลจอ โดรนจึงขยับเท่ากับของจริงในภาพเมื่อหมุนเครื่องหรือซูม */
  private focal(): number {
    const { videoWidth: width, videoHeight: height } = this.hud.video;
    const cover = coverTransform({ width, height }, this.overlay);
    if (!cover) return this.overlay.width || 1;
    return focalLength({ width, height }, CONFIG.camera.longSideFov) * cover.scale * this.zoom;
  }
}
