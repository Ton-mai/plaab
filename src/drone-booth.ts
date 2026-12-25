import { Quaternion } from 'three';
import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import { DroneField } from './core/drones';
import type { GunSpec } from './core/guns';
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

/** โหมดยิงโดรน: เล่นคนเดียวได้ ใช้ภาพกล้องเป็นฉากเท่านั้น ไม่ตรวจจับคน */
export class DroneBooth implements Booth {
  private readonly field = new DroneField();
  private readonly motion = new Motion();
  private rotation = new Quaternion();
  private hasSensor = false;
  private turnRate = 0;
  private played = 0;
  private shots = 0;
  private hits = 0;
  private zoom = 1;
  private lastNow = 0;

  constructor(
    private readonly hud: Hud,
    private readonly overlay: Overlay,
    private readonly view: DroneView,
    private readonly gun: GunSpec,
  ) {
    hud.mountScene(view);
    this.showScore();
  }

  start(): void {
    this.motion.start();
  }

  stop(): void {
    this.motion.stop();
  }

  update(now: number, delta: number, zoom: number): void {
    const step = Math.min(delta, MAX_STEP_MS);
    this.lastNow = now;
    this.played += step;
    this.zoom = zoom;
    const reading = this.motion.read(now);
    if (reading) {
      this.hasSensor = true;
      this.rotation = reading.rotation;
      this.turnRate = reading.turnRate;
    } else if (this.played < CONFIG.drones.sensorWaitMs) {
      return; // รอรู้ทิศก่อนค่อยปล่อยโดรน
    }
    const { spread, pitch, fixedSpread, fixedPitch } = CONFIG.drones;
    const anchored = this.hasSensor;
    this.field.update(step, {
      heading: heading(this.rotation),
      spread: anchored ? spread : fixedSpread,
      pitch: anchored ? pitch : fixedPitch,
      anchored,
      turnRate: this.turnRate,
    });
  }

  aimedAt(): 'head' | 'body' | null {
    return this.field.find(forward(this.rotation))?.zone ?? null;
  }

  shoot(): ShotOutcome {
    const shot = this.field.shoot(forward(this.rotation), this.gun);
    this.shots += 1;
    if (shot.hit) this.hits += 1;
    this.showScore();
    if (!shot.hit) {
      const log = shot.offBy === null ? 'ไม่โดน: ยังไม่มีโดรน' : `ไม่โดน: ห่างโดรนใกล้สุด ${shot.offBy.toFixed(1)} องศา`;
      return { text: 'พลาด', tone: 'plain', log };
    }
    const { slot, zone, damage: amount, left } = shot;
    const damage = { amount, zone };
    const log = `โดน โดรน ${slot + 1} ${zone === 'head' ? 'ตา' : 'ตัว'} -${amount} เหลือ ${left}`;
    if (left === 0) {
      this.view.burst(slot, this.field.drones[slot]!.position, this.lastNow);
      return { text: 'โดรนตก', tone: 'good', damage, sound: 'droneDown', log };
    }
    return zone === 'head'
      ? { text: 'โดนตา', tone: 'good', damage, sound: 'headHit', log }
      : { text: 'โดนโดรน', tone: 'good', damage, sound: 'bodyHit', log };
  }

  show(now: number): void {
    this.view.render(this.field.drones, this.rotation, this.focal(), now);
  }

  draw(_now: number, overlay: Overlay, debug: boolean): void {
    const focal = this.focal();
    const aimed = this.field.find(forward(this.rotation))?.drone;
    const { hp: maxHp, halfWidth, halfHeight, coreRadius } = CONFIG.drones;
    for (const drone of this.field.drones) {
      if (drone.state !== 'flying') continue;
      const inCamera = toCamera(drone.position, this.rotation);
      const p = project(inCamera, focal, overlay);
      const margin = 24;
      if (!p || p.x < margin || p.x > overlay.width - margin || p.y < margin || p.y > overlay.height - margin) {
        overlay.pointer(Math.atan2(-inCamera.y, inCamera.x));
        continue;
      }
      const box = (w: number, h: number) => ({
        x: p.x - w * p.pixelsPerMetre,
        y: p.y - h * p.pixelsPerMetre,
        width: w * 2 * p.pixelsPerMetre,
        height: h * 2 * p.pixelsPerMetre,
      });
      if (debug) {
        overlay.hitboxes({ id: drone.slot + 1, name: 'โดรน', head: box(coreRadius, coreRadius), body: box(halfWidth, halfHeight), aimed: drone === aimed });
      }
      overlay.health(p.x, p.y - 0.42 * p.pixelsPerMetre, box(halfWidth, 0).width * 0.7, drone.hp / maxHp, String(drone.hp), maxHp);
    }
  }

  notice(): string {
    if (this.played < CONFIG.drones.sensorWaitMs || this.played > HINT_MS) return '';
    return this.hasSensor ? 'หมุนเครื่องหาโดรน ลูกศรบอกทาง' : 'รอโดรนบินผ่านเป้าแล้วยิง';
  }

  debugLines(): string[] {
    const flying = this.field.drones.filter((d) => d.state === 'flying').length;
    const f = forward(this.rotation);
    const deg = 180 / Math.PI;
    return [
      `เซนเซอร์หมุนเครื่อง ${this.hasSensor ? 'ใช้ได้' : 'ไม่มีหรือไม่ได้อนุญาต'}`,
      `หัน ${(heading(this.rotation) * deg).toFixed(0)} องศา เงย ${(Math.asin(f.y) * deg).toFixed(0)} องศา หมุน ${this.turnRate.toFixed(0)} องศา/วิ`,
      `โดรนบินอยู่ ${flying} ลำ ยิง ${this.shots} โดน ${this.hits}`,
      // ตำแหน่งในห้อง ต้องคงที่ระหว่างหันกล้อง
      this.field.drones
        .filter((d) => d.state === 'flying')
        .map(({ slot, position: p }) => `ลำ ${slot + 1}: ${(Math.atan2(-p.x, -p.z) * deg).toFixed(1)} องศา ${Math.hypot(p.x, p.y, p.z).toFixed(1)} ม.`)
        .join('  '),
    ];
  }

  private showScore(): void {
    const accuracy = this.shots === 0 ? '' : `แม่น ${Math.round((this.hits / this.shots) * 100)}%`;
    this.hud.setScore(`ตก ${this.field.downed} ลำ`, accuracy);
  }

  /** โฟกัสเป็นพิกเซลจอ โดรนจึงขยับเท่ากับของจริงในภาพเมื่อหมุนเครื่องหรือซูม */
  private focal(): number {
    const { videoWidth: width, videoHeight: height } = this.hud.video;
    const cover = coverTransform({ width, height }, this.overlay);
    if (!cover) return this.overlay.width || 1;
    return focalLength({ width, height }, CONFIG.camera.longSideFov) * cover.scale * this.zoom;
  }
}
