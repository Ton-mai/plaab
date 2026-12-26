import { CONFIG } from '../config';
import { DroneField, type Airspace, type DroneShot, type DroneSpec, type Vec3 } from './drones';
import type { GunSpec } from './guns';

export type WaveKind = keyof typeof CONFIG.waves.kinds;

export interface KindSpec {
  name: string;
  hp: number;
  scale: number;
  pace: number;
  armor: number;
  score: number;
  damage: number;
  chargeMs: number;
  everyMs: readonly [number, number];
  stagger: number;
  most: number;
}
export const KINDS: Readonly<Record<WaveKind, KindSpec>> = CONFIG.waves.kinds;
export const WAVE_KINDS = Object.keys(KINDS) as WaveKind[];

export type WaveEvent =
  /** ด่านใหม่กำลังจะเริ่ม */
  | { type: 'wave'; wave: number; count: number; boss: boolean }
  | { type: 'cleared'; wave: number; bonus: number }
  /** โดรนเริ่มชาร์จ โดนขัดจังหวะ ยิงออกมา และกระสุนถึงตัวเรา */
  | { type: 'charge'; slot: number }
  | { type: 'stopped'; slot: number }
  | { type: 'fired'; slot: number }
  | { type: 'hurt'; from: Vec3; damage: number; hp: number }
  | { type: 'over' };

export interface WaveResult {
  /** ผ่านไปกี่ด่าน */
  waves: number;
  score: number;
  downed: number;
  shots: number;
  hits: number;
  heads: number;
  damage: number;
}

/** กระสุนโดรนที่กำลังพุ่งมา ยิงโดรนตกแล้วก็ยังมาถึง */
export interface Bolt {
  slot: number;
  from: Vec3;
  damage: number;
  age: number;
}

/** จังหวะโจมตีของโดรนแต่ละช่อง */
interface Attack {
  charging: boolean;
  /** เหลืออีกเท่าไรจึงเปลี่ยนจังหวะ Infinity คือยังไม่เข้าที่ */
  left: number;
  /** ความยาวของการชาร์จครั้งนี้ */
  full: number;
  /** โดนยิงไปเท่าไรระหว่างชาร์จ */
  taken: number;
}

const { waves: W } = CONFIG;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const isBossWave = (wave: number): boolean => wave % W.bossEvery === 0;

/** โดรนทั้งหมดของด่านนี้ตามลำดับที่ปล่อย */
export function planWave(wave: number, random: () => number = Math.random): WaveKind[] {
  if (isBossWave(wave)) return ['boss', ...Array.from({ length: W.escorts + wave / W.bossEvery }, (_, i): WaveKind => (i % 2 ? 'swift' : 'scout'))];
  const count = Math.min(W.limit, Math.round(W.first + (wave - 1) * W.more));
  const plan = Array.from({ length: count }, (): WaveKind => {
    const roll = random();
    if (wave >= W.heavyFrom && roll < W.heavyShare) return 'heavy';
    return wave >= W.swiftFrom && roll > 1 - W.swiftShare ? 'swift' : 'scout';
  });
  // ด่านแรกที่แบบใหม่มา ต้องได้เจอแน่
  if (wave === W.swiftFrom && !plan.includes('swift')) plan[1] = 'swift';
  if (wave === W.heavyFrom && !plan.includes('heavy')) plan[1] = 'heavy';
  return plan;
}

const togetherIn = (wave: number) => Math.min(W.slots, W.together + Math.floor((wave - 1) / W.togetherEvery));
const attackersIn = (wave: number) => W.attackers + Math.floor((wave - 1) / W.attackersEvery);
const hasteIn = (wave: number) => Math.max(W.fastest, 1 - (wave - 1) * W.haste);

function specOf(kind: WaveKind, wave: number): DroneSpec {
  const { hp, scale, pace, armor } = KINDS[kind];
  const grown = kind === 'boss' ? 1 + (wave / W.bossEvery - 1) * W.bossGrow : 1 + (wave - 1) * W.hpGrow;
  return { look: kind, hp: Math.round(hp * grown), scale, pace: pace * hasteIn(wave), armor };
}

/** โดรนบุกเป็นด่าน เดินเวลาด้วย delta จึงพักได้ */
export class WaveGame {
  readonly field: DroneField;
  wave = 0;
  score = 0;
  hp: number = CONFIG.damage.maxHp;
  phase: 'break' | 'fight' | 'over' = 'break';
  bolts: Bolt[] = [];
  /** พักอีกนานเท่าไร */
  private left = 0;
  /** ปล่อยลำถัดไปได้เมื่อครบ */
  private gate = 0;
  private queue: WaveKind[] = [];
  private readonly attacks: Attack[];
  private events: WaveEvent[] = [];
  private shots = 0;
  private hits = 0;
  private heads = 0;
  private damage = 0;

  constructor(private readonly random: () => number = Math.random) {
    const { slots: count, respawnMs, hoverMs } = W;
    this.field = new DroneField({ ...CONFIG.drones, count, respawnMs, hoverMs, staggerMs: 0, paceStep: 0 }, random, () => this.release());
    this.attacks = Array.from({ length: count }, () => ({ charging: false, left: Infinity, full: 1, taken: 0 }));
    this.prepare();
  }

  get result(): WaveResult {
    const { score, shots, hits, heads, damage } = this;
    return { waves: this.wave - 1, score, downed: this.field.downed, shots, hits, heads, damage };
  }

  /** เหลืออีกกี่ลำในด่านนี้ */
  get remaining(): number {
    return this.queue.length + this.field.drones.filter((d) => d.state === 'flying').length;
  }

  /** โดรนลำนี้ชาร์จไปแค่ไหน 0-1 */
  charge(slot: number): number {
    const { charging, left, full } = this.attacks[slot]!;
    return charging ? 1 - left / full : 0;
  }

  takeEvents(): WaveEvent[] {
    const { events } = this;
    this.events = [];
    return events;
  }

  update(deltaMs: number, air: Airspace): void {
    this.gate -= deltaMs;
    this.field.update(deltaMs, air);
    if (this.phase === 'over') return;
    this.flyBolts(deltaMs);
    if (this.phase === 'break') {
      this.left -= deltaMs;
      if (this.left <= 0) this.phase = 'fight';
    } else if (this.phase === 'fight') {
      for (const { slot } of this.field.drones) this.attack(slot, deltaMs);
      if (this.queue.length === 0 && this.field.drones.every((d) => d.state === 'waiting')) this.clear();
    }
  }

  shoot(direction: Vec3, gun: Pick<GunSpec, 'body' | 'head'>): DroneShot {
    const shot = this.field.shoot(direction, gun);
    if (this.phase === 'over') return shot;
    this.shots += 1;
    if (!shot.hit) return shot;
    const { slot, zone, damage, left } = shot;
    this.hits += 1;
    if (zone === 'head') this.heads += 1;
    this.damage += damage;
    const attack = this.attacks[slot]!;
    const kind = this.kindOf(slot);
    attack.taken += damage;
    if (left === 0) {
      this.score += kind.score + (zone === 'head' ? W.eyeBonus : 0);
      attack.charging = false;
    } else if (attack.charging && attack.taken >= kind.stagger) {
      this.rest(slot);
      this.events.push({ type: 'stopped', slot });
    }
    return shot;
  }

  /** เตรียมด่านถัดไป */
  private prepare(): void {
    this.wave += 1;
    this.phase = 'break';
    this.left = W.breakMs;
    this.queue = planWave(this.wave, this.random);
    this.events.push({ type: 'wave', wave: this.wave, count: this.queue.length, boss: isBossWave(this.wave) });
  }

  private clear(): void {
    const bonus = W.clearBonus * this.wave;
    this.score += bonus;
    this.hp = Math.min(CONFIG.damage.maxHp, this.hp + W.heal);
    this.events.push({ type: 'cleared', wave: this.wave, bonus });
    this.prepare();
  }

  /** ลำถัดไปที่ปล่อยได้ตอนนี้ */
  private release(): DroneSpec | null {
    if (this.phase !== 'fight' || this.gate > 0) return null;
    const up = this.field.drones.filter((d) => d.state === 'flying');
    if (up.length >= togetherIn(this.wave)) return null;
    // ลำที่กำลังร่วงยังใช้โมเดลอยู่ ต้องนับด้วย
    const out = this.field.drones.filter((d) => d.state !== 'waiting');
    const next = this.queue.findIndex((kind) => out.filter((d) => d.spec.look === kind).length < KINDS[kind].most);
    if (next < 0) return null;
    this.gate = W.gateMs;
    return specOf(this.queue.splice(next, 1)[0]!, this.wave);
  }

  // ---- โดรนยิงสวน ----

  private kindOf(slot: number): KindSpec {
    return KINDS[this.field.drones[slot]!.spec.look as WaveKind];
  }

  private attack(slot: number, deltaMs: number): void {
    const attack = this.attacks[slot]!;
    const drone = this.field.drones[slot]!;
    if (!this.field.settled(drone)) {
      attack.charging = false;
      attack.left = Infinity;
      return;
    }
    // เพิ่งเข้าที่
    if (attack.left === Infinity) this.rest(slot);
    attack.left -= deltaMs;
    if (attack.left > 0) return;
    const kind = this.kindOf(slot);
    if (attack.charging) {
      this.bolts.push({ slot, from: { ...drone.position }, damage: kind.damage, age: 0 });
      this.events.push({ type: 'fired', slot });
      this.rest(slot);
    } else if (this.attacks.filter((other) => other.charging).length < attackersIn(this.wave)) {
      // เต็มแล้วรอคิว ไม่รุมชาร์จพร้อมกันเกินไป
      const full = kind.chargeMs * hasteIn(this.wave);
      Object.assign(attack, { charging: true, left: full, full, taken: 0 });
      this.events.push({ type: 'charge', slot });
    }
  }

  private flyBolts(deltaMs: number): void {
    for (const bolt of this.bolts) {
      bolt.age += deltaMs / W.boltMs;
      if (bolt.age < 1 || this.phase === 'over') continue;
      this.hp = Math.max(0, this.hp - bolt.damage);
      this.events.push({ type: 'hurt', from: bolt.from, damage: bolt.damage, hp: this.hp });
      if (this.hp === 0) {
        this.phase = 'over';
        for (const attack of this.attacks) attack.charging = false;
        this.events.push({ type: 'over' });
      }
    }
    this.bolts = this.phase === 'over' ? [] : this.bolts.filter((bolt) => bolt.age < 1);
  }

  /** เว้นก่อนยิงครั้งต่อไป */
  private rest(slot: number): void {
    const { everyMs } = this.kindOf(slot);
    Object.assign(this.attacks[slot]!, { charging: false, left: mix(everyMs[0], everyMs[1], this.random()) * hasteIn(this.wave), taken: 0 });
  }
}
