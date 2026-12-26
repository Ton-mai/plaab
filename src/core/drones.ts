import { CONFIG } from '../config';
import type { GunSpec } from './guns';

/** พิกัดห้อง หน่วยเมตร ผู้เล่นอยู่ที่ (0,0,0)  +x ขวา  +y บน  -z ข้างหน้าตอนเริ่ม */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** ทิศและระยะจากผู้เล่น มุมเป็นเรเดียน yaw บวกคือซ้าย */
interface Spot {
  yaw: number;
  pitch: number;
  distance: number;
}

export type DroneState = 'flying' | 'falling' | 'waiting';

/** แบบของโดรน look บอกว่าใช้โมเดลไหน ที่เหลือดูใน CONFIG.waves.kinds */
export interface DroneSpec {
  look: string;
  hp: number;
  scale: number;
  pace: number;
  armor: number;
}

export interface Drone {
  readonly slot: number;
  spec: DroneSpec;
  state: DroneState;
  hp: number;
  position: Vec3;
  /** ความเร็วด้านข้างเมื่อมองจากผู้เล่น (บวกคือไปทางขวา) เมตรต่อวินาที ใช้เอียงตัวโดรน */
  drift: number;
  /** เวลาตั้งแต่เข้าสถานะนี้ */
  stateMs: number;
  /** เวลาตั้งแต่โดนยิงครั้งล่าสุด */
  sinceHitMs: number;
}

export type DroneShot =
  | { hit: true; slot: number; zone: 'head' | 'body'; damage: number; left: number }
  | { hit: false; /** องศาที่พลาดจากลำที่ใกล้ที่สุด null ถ้าไม่มีโดรนบิน */ offBy: number | null };

interface Flight {
  from: Spot;
  to: Spot;
  legMs: number;
  /** ลอยนิ่งที่ปลายทางก่อนไปต่อ */
  hoverMs: number;
  elapsed: number;
  entering: boolean;
}

/** บริเวณที่โดรนบิน */
export interface Airspace {
  /** ทิศที่ผู้เล่นหันอยู่ เรเดียน */
  heading: number;
  /** กระจายซ้ายขวาได้กี่องศาจากทิศนั้น และช่วงก้มเงย */
  spread: number;
  pitch: readonly [number, number];
  /** true: ลอยอยู่กับที่ในห้อง ขยับทีละน้อย  false: บินข้ามจอไปมา ใช้เมื่อหันกล้องหาโดรนไม่ได้ */
  anchored: boolean;
  /** ความเร็วที่กล้องหัน องศาต่อวินาที หันเร็วโดรนจะหยุดนิ่งให้เล็งตามได้ */
  turnRate: number;
}

type Tuned = 'count' | 'respawnMs' | 'staggerMs' | 'paceStep';
export type DroneConfig = Omit<typeof CONFIG.drones, Tuned | 'hoverMs'> & Readonly<Record<Tuned, number>> & { readonly hoverMs: readonly [number, number] };

const RAD = Math.PI / 180;

/** ฝูงโดรนซ้อมยิง เดินเวลาด้วย delta จึงหยุดพักได้โดยโดรนไม่กระโดด */
export class DroneField {
  readonly drones: Drone[];
  /** ยิงตกแล้วกี่ลำ */
  downed = 0;
  private readonly flights: Flight[];
  private clock = 0;
  private readonly plain: DroneSpec;

  /** @param supply ลำถัดไปเป็นแบบไหน คืน null ถ้ายังไม่ปล่อย ไม่ใส่คือโดรนซ้อมมาเรื่อย ๆ */
  constructor(
    private readonly cfg: DroneConfig = CONFIG.drones,
    private readonly random: () => number = Math.random,
    private readonly supply: (() => DroneSpec | null) | null = null,
  ) {
    const plain: DroneSpec = { look: 'practice', hp: cfg.hp, scale: 1, pace: 1, armor: 1 };
    this.plain = plain;
    this.drones = Array.from({ length: cfg.count }, (_, slot) => ({
      slot,
      spec: plain,
      state: 'waiting' as const,
      hp: cfg.hp,
      position: { x: 0, y: 0, z: -cfg.distance[1] },
      drift: 0,
      // ทยอยเข้ามาทีละลำ
      stateMs: cfg.respawnMs - slot * cfg.staggerMs,
      sinceHitMs: Infinity,
    }));
    const idle: Spot = { yaw: 0, pitch: 0, distance: cfg.distance[1] };
    this.flights = this.drones.map(() => ({ from: idle, to: idle, legMs: 1, hoverMs: 0, elapsed: 0, entering: false }));
  }

  update(deltaMs: number, air: Airspace): void {
    const [slow, fast] = this.cfg.freezeTurn;
    const pace = air.anchored ? 1 - clamp((air.turnRate - slow) / (fast - slow)) : 1;
    this.clock += deltaMs * pace;
    for (const drone of this.drones) {
      drone.stateMs += deltaMs;
      drone.sinceHitMs += deltaMs;
      if (drone.state === 'waiting') {
        if (drone.stateMs < this.cfg.respawnMs) continue;
        const spec = this.supply ? this.supply() : this.plain;
        if (spec) this.launch(drone, spec, air);
      } else if (drone.state === 'falling') {
        const seconds = drone.stateMs / 1000;
        drone.position.y -= 2 * this.cfg.fallSpeed * seconds * (deltaMs / 1000);
        if (drone.stateMs >= this.cfg.fallMs) enter(drone, 'waiting');
      } else {
        this.fly(drone, deltaMs, pace, air);
      }
    }
  }

  /** ยิงจากตัวผู้เล่นไปตามเวกเตอร์หนึ่งหน่วย โดนลำที่ใกล้ผู้เล่นที่สุดในแนวยิง */
  shoot(direction: Vec3, gun: Pick<GunSpec, 'body' | 'head'>): DroneShot {
    const found = this.find(direction);
    if (!found) return { hit: false, offBy: this.offBy(direction) };
    const { drone, zone } = found;
    const damage = zone === 'head' ? gun.head : Math.max(1, Math.round(gun.body * drone.spec.armor));
    drone.hp = Math.max(0, drone.hp - damage);
    drone.sinceHitMs = 0;
    if (drone.hp === 0) {
      this.downed += 1;
      enter(drone, 'falling');
    }
    return { hit: true, slot: drone.slot, zone, damage, left: drone.hp };
  }

  /** เป้าทับโดรนลำไหนอยู่ ไม่ลดเลือด */
  find(direction: Vec3): { drone: Drone; zone: 'head' | 'body' } | null {
    let best: { drone: Drone; zone: 'head' | 'body' } | null = null;
    let nearest = Infinity;
    for (const drone of this.drones) {
      if (drone.state !== 'flying') continue;
      const p = drone.position;
      const along = dot(p, direction);
      if (along <= 0 || along >= nearest) continue;
      // ระยะจากแนวยิงถึงกลางโดรน แยกแนวตั้งกับแนวนอน เพราะโดรนแบนกว่ากว้าง
      const dy = p.y - direction.y * along;
      const side = Math.hypot(p.x - direction.x * along, p.z - direction.z * along);
      const { halfWidth, halfHeight, coreRadius } = this.cfg;
      const { scale } = drone.spec;
      // กำลังสามทำให้วงรีเหลี่ยมขึ้น คลุมใบพัดและปืนตรงมุม
      if ((side / halfWidth) ** 3 + Math.abs(dy / halfHeight) ** 3 > scale ** 3) continue;
      nearest = along;
      best = { drone, zone: Math.hypot(side, dy) <= coreRadius * scale ? 'head' : 'body' };
    }
    return best;
  }

  /** เข้าที่แล้ว ไม่ใช่กำลังบินเข้ามา */
  settled({ slot, state }: Drone): boolean {
    return state === 'flying' && !this.flights[slot]!.entering;
  }

  private offBy(direction: Vec3): number | null {
    let least: number | null = null;
    for (const { state, position } of this.drones) {
      if (state !== 'flying') continue;
      const cos = dot(position, direction) / Math.hypot(position.x, position.y, position.z);
      const angle = Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
      if (least === null || angle < least) least = angle;
    }
    return least;
  }

  private launch(drone: Drone, spec: DroneSpec, air: Airspace): void {
    drone.spec = spec;
    const to = this.pickSpot(drone, air, null);
    // โผล่มาจากด้านบนไกล ๆ แล้วบินเข้าหา
    const from = { yaw: to.yaw, pitch: to.pitch + 40 * RAD, distance: this.cfg.distance[1] * 1.8 };
    this.flights[drone.slot] = { from, to, legMs: this.cfg.enterMs, hoverMs: this.hoverMs(air), elapsed: 0, entering: true };
    drone.hp = spec.hp;
    drone.drift = 0;
    drone.sinceHitMs = Infinity;
    drone.position = toVec(from);
    enter(drone, 'flying');
  }

  private fly(drone: Drone, deltaMs: number, pace: number, air: Airspace): void {
    let flight = this.flights[drone.slot]!;
    // ลำที่กำลังเข้ามาบินต่อจนถึงที่ ไม่ค้างอยู่กลางทาง
    const speedUp = flight.entering ? 1 : pace;
    flight.elapsed += deltaMs * speedUp;
    if (flight.elapsed >= flight.legMs + flight.hoverMs) {
      flight = { from: flight.to, to: this.pickSpot(drone, air, flight.to), legMs: this.legMs() * drone.spec.pace, hoverMs: this.hoverMs(air) * drone.spec.pace, elapsed: 0, entering: false };
      this.flights[drone.slot] = flight;
    }
    if (flight.elapsed >= flight.legMs) flight.entering = false;
    const t = Math.min(1, flight.elapsed / flight.legMs);
    const eased = t * t * (3 - 2 * t);
    const { from, to } = flight;
    const distance = mix(from.distance, to.distance, eased);
    drone.position = toVec({ yaw: mix(from.yaw, to.yaw, eased), pitch: mix(from.pitch, to.pitch, eased), distance });
    // ลอยตัวเบา ๆ แต่ละลำคนละจังหวะ
    drone.position.y += Math.sin(this.clock / 520 + drone.slot * 2.1) * this.cfg.bob;
    const speed = ((6 * t * (1 - t)) / (flight.legMs / 1000)) * speedUp;
    drone.drift = (from.yaw - to.yaw) * distance * speed;
  }

  private hoverMs(air: Airspace): number {
    return air.anchored ? mix(this.cfg.hoverMs[0], this.cfg.hoverMs[1], this.random()) : 0;
  }

  /** ยิ่งยิงตกมาก โดรนยิ่งเร็วขึ้น จนถึงเพดาน */
  private legMs(): number {
    const [min, max] = this.cfg.legMs;
    const pace = Math.max(this.cfg.fastestPace, 1 - this.downed * this.cfg.paceStep);
    return mix(min, max, this.random()) * pace;
  }

  /**
   * สุ่มหลายจุดแล้วเลือกจุดที่ห่างจากลำอื่นที่สุด จะได้ไม่บินซ้อนกัน
   * @param near จุดเดิม โดรนที่ลอยอยู่กับที่ขยับแค่ใกล้จุดนี้ เว้นแต่ผู้เล่นหันไปไกลแล้ว
   */
  private pickSpot(drone: Drone, air: Airspace, near: Spot | null): Spot {
    const { leash, roam, distance } = this.cfg;
    const stay = air.anchored && near && Math.abs(turnBetween(near.yaw, air.heading)) <= leash * RAD ? near : null;
    const others = this.drones.filter((d) => d !== drone && d.state === 'flying').map((d) => this.flights[d.slot]!.to);
    const [low, high] = [air.pitch[0] * RAD, air.pitch[1] * RAD];
    let best: Spot | null = null;
    let bestGap = -1;
    for (let i = 0; i < 6; i++) {
      const spot: Spot = stay
        ? {
            yaw: stay.yaw + mix(-roam, roam, this.random()) * RAD,
            pitch: Math.min(high, Math.max(low, stay.pitch + mix(-roam, roam, this.random()) * 0.5 * RAD)),
            distance: Math.min(distance[1], Math.max(distance[0], stay.distance + mix(-0.6, 0.6, this.random()))),
          }
        : {
            // ต่อจากมุมเดิมทางที่สั้นกว่า ไม่บินอ้อมรอบตัวผู้เล่น
            yaw: (near ? near.yaw + turnBetween(near.yaw, air.heading) : air.heading) + mix(-air.spread, air.spread, this.random()) * RAD,
            pitch: mix(low, high, this.random()),
            distance: mix(distance[0], distance[1], this.random()),
          };
      const gap = Math.min(...others.map((o) => Math.hypot(turnBetween(o.yaw, spot.yaw), o.pitch - spot.pitch)), 9);
      if (gap > bestGap) [best, bestGap] = [spot, gap];
    }
    return best!;
  }
}

function enter(drone: Drone, state: DroneState): void {
  drone.state = state;
  drone.stateMs = 0;
}

function toVec({ yaw, pitch, distance }: Spot): Vec3 {
  const flat = Math.cos(pitch) * distance;
  return { x: -Math.sin(yaw) * flat, y: Math.sin(pitch) * distance, z: -Math.cos(yaw) * flat };
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
/** มุมที่ต้องหันจาก a ไป b ทางสั้นที่สุด เรเดียน */
const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
