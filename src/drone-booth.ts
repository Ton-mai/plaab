import type { Booth, ShotOutcome } from './booth';
import { DroneField, type DroneShot } from './core/drones';
import type { GunSpec } from './core/guns';
import type { DroneSky } from './drone-sky';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';

/** ผลของนัดที่ยิงโดรน ใช้ทั้งโหมดซ้อมและโหมดบุก */
export function droneOutcome(shot: DroneShot): ShotOutcome {
  if (!shot.hit) {
    return { text: 'พลาด', tone: 'plain', log: shot.offBy === null ? 'ไม่โดน: ยังไม่มีโดรน' : `ไม่โดน: ห่างโดรนใกล้สุด ${shot.offBy.toFixed(1)} องศา` };
  }
  const { slot, zone, damage: amount, left } = shot;
  const [text, sound] = left === 0 ? (['โดรนตก', 'droneDown'] as const) : zone === 'head' ? (['โดนตา', 'headHit'] as const) : (['โดนโดรน', 'bodyHit'] as const);
  return { text, tone: 'good', damage: { amount, zone }, sound, log: `โดน โดรน ${slot + 1} ${zone === 'head' ? 'ตา' : 'ตัว'} -${amount} เหลือ ${left}` };
}

/** โหมดซ้อมยิงโดรน: เล่นคนเดียวได้ ใช้ภาพกล้องเป็นฉากเท่านั้น ไม่ตรวจจับคน */
export class DroneBooth implements Booth {
  private readonly field = new DroneField();
  private shots = 0;
  private hits = 0;

  constructor(
    private readonly hud: Hud,
    private readonly sky: DroneSky,
    private readonly gun: GunSpec,
  ) {
    this.showScore();
  }

  start(): void {
    this.sky.start();
  }

  stop(): void {
    this.sky.stop();
  }

  update(now: number, delta: number, zoom: number): void {
    const next = this.sky.read(now, delta, zoom);
    if (next) this.field.update(next.step, next.air);
  }

  aimedAt(): 'head' | 'body' | null {
    return this.field.find(this.sky.aim)?.zone ?? null;
  }

  shoot(): ShotOutcome {
    const shot = this.field.shoot(this.sky.aim, this.gun);
    this.shots += 1;
    if (shot.hit) {
      this.hits += 1;
      if (shot.left === 0) this.sky.burst(this.field.drones[shot.slot]!);
    }
    this.showScore();
    return droneOutcome(shot);
  }

  show(now: number): void {
    this.sky.show(this.field, now);
  }

  draw(_now: number, overlay: Overlay, debug: boolean): void {
    this.sky.draw(this.field, overlay, debug, () => '');
  }

  notice(): string {
    return this.sky.notice();
  }

  debugLines(): string[] {
    return [...this.sky.debugLines(this.field), `ยิง ${this.shots} โดน ${this.hits}`];
  }

  private showScore(): void {
    this.hud.setScore(`ตก ${this.field.downed} ลำ`, this.shots === 0 ? '' : `แม่น ${Math.round((this.hits / this.shots) * 100)}%`);
  }
}
