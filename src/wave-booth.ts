import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import type { Vec3 } from './core/drones';
import { turnBetween } from './core/geometry';
import type { GunSpec } from './core/guns';
import { KINDS, WaveGame, type WaveEvent, type WaveKind, type WaveResult } from './core/waves';
import { droneOutcome } from './drone-booth';
import type { DroneSky } from './drone-sky';
import type { Sound } from './fx/audio';
import { vibrate } from './fx/haptics';
import { number } from './ui/rank';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';

const { waves: W } = CONFIG;
/** กระสุนโดรนพุ่งเข้าหาอก ต่ำกว่ากล้องเท่านี้ (เมตร) จึงเห็นมันวิ่ง ไม่ใช่จุดนิ่ง */
const CHEST = -0.45;
/** โชว์ผลของด่านที่ผ่านก่อน แล้วค่อยบอกด่านใหม่ */
const PRAISE_MS = 1500;

/** โดรนบุกเป็นด่าน: เล่นคนเดียว โดรนยิงสวน ยิงมันระหว่างชาร์จแล้วมันยิงไม่ออก */
export class WaveBooth implements Booth {
  private readonly game = new WaveGame();
  private threats: { at: number; bearing: number }[] = [];
  /** ป้ายกลางจอที่รอขึ้น */
  private signs: { until: number; main: string; detail: string }[] = [];
  private clock = 0;
  private overFor = 0;
  private told = false;

  constructor(
    private readonly hud: Hud,
    private readonly sky: DroneSky,
    private readonly gun: GunSpec,
    private readonly sound: Sound,
    /** แพ้แล้ว และค้างจอให้เห็นครู่หนึ่งแล้ว */
    private readonly onOver: () => void,
  ) {
    this.showState();
  }

  get result(): WaveResult {
    return this.game.result;
  }

  start(): void {
    this.sky.start();
  }

  stop(): void {
    this.sky.stop();
  }

  update(now: number, delta: number, zoom: number): void {
    const next = this.sky.read(now, delta, zoom);
    if (!next) return;
    this.clock += next.step;
    this.game.update(next.step, next.air);
    for (const event of this.game.takeEvents()) this.follow(event, now);
    this.showState();
    if (this.game.phase !== 'over' || this.told) return;
    this.overFor += next.step;
    if (this.overFor < W.overMs) return;
    this.told = true;
    this.onOver();
  }

  aimedAt(): 'head' | 'body' | null {
    return this.game.field.find(this.sky.aim)?.zone ?? null;
  }

  hold(): string {
    return this.game.phase === 'over' ? 'จบแล้ว' : '';
  }

  shoot(): ShotOutcome {
    const { game, sky } = this;
    const target = game.field.find(sky.aim)?.drone;
    const charging = target ? game.charge(target.slot) > 0 : false;
    const shot = game.shoot(sky.aim, this.gun);
    const outcome = droneOutcome(shot);
    if (!shot.hit) return outcome;
    const drone = game.field.drones[shot.slot]!;
    const kind = KINDS[drone.spec.look as WaveKind];
    if (shot.left === 0) {
      sky.burst(drone);
      return { ...outcome, text: `${kind.name}ตก +${kind.score + (shot.zone === 'head' ? W.eyeBonus : 0)}` };
    }
    if (charging && game.charge(shot.slot) === 0) return { ...outcome, text: 'ยิงขัดได้!' };
    return kind.armor < 1 && shot.zone === 'body' ? { ...outcome, text: 'ติดเกราะ เล็งที่ตา' } : outcome;
  }

  show(now: number): void {
    this.sky.show(this.game.field, now, (slot) => this.game.charge(slot));
  }

  draw(now: number, overlay: Overlay, debug: boolean): void {
    const { game, sky } = this;
    const { coreRadius } = CONFIG.drones;
    sky.draw(
      game.field, overlay, debug,
      ({ spec }) => (spec.look === 'boss' ? KINDS.boss.name : ''),
      ({ slot, spec }, at, onScreen) => {
        const charge = game.charge(slot);
        if (charge > 0) overlay.charge(at, onScreen ? Math.max(14, coreRadius * spec.scale * at.pixelsPerMetre) : 17, charge);
      },
    );
    for (const { from, age } of game.bolts) {
      const spot = (k: number) => sky.locate(toward(from, Math.max(0, k)), overlay);
      const [head, tail] = [spot(age), spot(age - 0.22)];
      if (head && tail) overlay.bolt(tail, head, 0.055 * head.pixelsPerMetre);
    }
    const { threatMs } = CONFIG.fx;
    this.threats = this.threats.filter((t) => now - t.at < threatMs);
    for (const { at, bearing } of this.threats) overlay.threat(turnBetween(bearing, sky.yaw), Math.min(1, 2.5 * (1 - (now - at) / threatMs)));
  }

  notice(): string {
    return this.sky.notice();
  }

  debugLines(): string[] {
    const { wave, phase, hp, result, field } = this.game;
    return [...this.sky.debugLines(field), `ด่าน ${wave} ${phase} เลือด ${hp} ยิง ${result.shots} โดน ${result.hits}`];
  }

  private follow(event: WaveEvent, now: number): void {
    const { hud, sound } = this;
    switch (event.type) {
      case 'wave': {
        const from = Math.max(this.clock, this.signs.at(-1)?.until ?? 0);
        const [main, detail] = event.boss
          ? ['บอสมาแล้ว', 'เกราะหนา เล็งที่ตาให้ได้']
          : [`ด่าน ${event.wave}`, event.wave === 1 ? 'ยิงลำที่กำลังชาร์จก่อน มันจะยิงไม่ออก' : `โดรน ${event.count} ลำ`];
        this.signs.push({ until: from + W.breakMs - (event.wave === 1 ? 0 : PRAISE_MS), main, detail });
        if (event.boss) sound.alarm();
        else sound.count(true);
        break;
      }
      case 'cleared':
        this.signs.push({ until: this.clock + PRAISE_MS, main: `ผ่านด่าน ${event.wave}`, detail: `+${number(event.bonus)} แต้ม เติมเลือด ${W.heal}` });
        sound.heal();
        vibrate('healed');
        break;
      case 'charge':
        sound.droneCharge();
        break;
      case 'stopped':
        sound.blocked();
        break;
      case 'fired':
        sound.droneFire();
        break;
      case 'hurt':
        this.threats.push({ at: now, bearing: Math.atan2(-event.from.x, -event.from.z) });
        hud.hurt();
        hud.say(`โดนยิง -${event.damage}`, 'bad');
        sound.hurt();
        vibrate('hurt');
        break;
      case 'over':
        this.signs = [{ until: Infinity, main: 'จบเกม', detail: `ไปถึงด่าน ${this.game.wave}` }];
        sound.droneDown();
        break;
    }
  }

  private showState(): void {
    const { hud, game } = this;
    hud.setHealth(game.hp, []);
    hud.setScore(`${number(game.score)} แต้ม`, game.phase === 'fight' ? `ด่าน ${game.wave} เหลือ ${game.remaining} ลำ` : `ด่าน ${game.wave}`);
    while (this.signs[0] && this.signs[0].until <= this.clock) this.signs.shift();
    const sign = this.signs[0];
    hud.setBanner(sign?.main ?? '', sign?.detail);
  }
}

const toward = ({ x, y, z }: Vec3, k: number): Vec3 => ({ x: x * (1 - k), y: y + (CHEST - y) * k, z: z * (1 - k) });
