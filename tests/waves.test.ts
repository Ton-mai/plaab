import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import type { Airspace, Drone, Vec3 } from '../src/core/drones';
import { isBossWave, KINDS, planWave, WaveGame, type WaveEvent, type WaveKind } from '../src/core/waves';

const { waves: W, damage: { maxHp } } = CONFIG;
const air: Airspace = { heading: 0, spread: 48, pitch: [-6, 20], anchored: true, turnRate: 0 };
function seeded(seed = 7): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
/** ปืนทดสอบ: นัดเดียวตกทุกลำ และเบามาก */
const KILL = { body: 1e6, head: 1e6 };
const TAP = { body: 2, head: 2 };

class Player {
  readonly game = new WaveGame(seeded());
  readonly events: WaveEvent[] = [];
  readonly waited: number[] = [];

  /** เดินเกมจนเงื่อนไขเป็นจริง คืน false ถ้านานเกินไป */
  run(until: () => boolean, each: () => void = () => {}, limitMs = 120_000): boolean {
    for (let t = 0; t < limitMs; t += 16) {
      this.game.update(16, air);
      this.events.push(...this.game.takeEvents());
      each();
      if (until()) return true;
    }
    return false;
  }

  get up(): Drone[] {
    return this.game.field.drones.filter((d) => d.state === 'flying');
  }

  hit(drone: Drone, gun = KILL): void {
    this.game.shoot(aim(drone.position), gun);
  }

  of<T extends WaveEvent['type']>(type: T): Extract<WaveEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<WaveEvent, { type: T }> => e.type === type);
  }
}
const aim = ({ x, y, z }: Vec3): Vec3 => {
  const n = Math.hypot(x, y, z);
  return { x: x / n, y: y / n, z: z / n };
};

describe('แผนของแต่ละด่าน', () => {
  it('ด่านแรกมีแต่ลาดตระเวน ด่านหลังเยอะขึ้นแต่ไม่เกินเพดาน', () => {
    expect(new Set(planWave(1, seeded()))).toEqual(new Set(['scout']));
    const counts = [1, 2, 3, 4, 6, 9, 14, 33].map((wave) => planWave(wave, seeded(wave)).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[0]).toBe(W.first);
    expect(counts.at(-1)).toBe(W.limit);
  });

  it('แบบใหม่ได้เจอแน่ในด่านที่เริ่มมา และไม่มาก่อนนั้น', () => {
    for (let seed = 1; seed < 60; seed++) {
      expect(planWave(W.swiftFrom, seeded(seed))).toContain('swift');
      expect(planWave(W.heavyFrom, seeded(seed))).toContain('heavy');
      expect(planWave(W.heavyFrom - 1, seeded(seed))).not.toContain('heavy');
    }
  });

  it('บอสมาทุก 5 ด่าน ลำเดียว พร้อมลูกน้องที่มากขึ้น', () => {
    for (let wave = 1; wave <= 20; wave++) {
      const plan = planWave(wave, seeded(wave));
      expect(plan.filter((kind) => kind === 'boss')).toHaveLength(wave % 5 === 0 ? 1 : 0);
      expect(isBossWave(wave)).toBe(wave % 5 === 0);
    }
    expect(planWave(10, seeded()).length).toBeGreaterThan(planWave(5, seeded()).length);
  });
});

describe('WaveGame', () => {
  it('พักก่อนเริ่ม แล้วบินพร้อมกันไม่เกินที่กำหนด', () => {
    const p = new Player();
    expect(p.run(() => p.up.length > 0)).toBe(true);
    expect(p.events[0]).toEqual({ type: 'wave', wave: 1, count: W.first, boss: false });
    let most = 0;
    p.run(() => false, () => (most = Math.max(most, p.up.length)), 6000);
    expect(most).toBe(W.together);
    expect(p.game.remaining).toBe(W.first);
  });

  it('ยิงครบทุกลำแล้วผ่านด่าน ได้แต้มและเลือดคืน', () => {
    const p = new Player();
    p.run(() => p.game.hp < maxHp);
    const hurt = p.game.hp;
    expect(p.run(() => p.game.wave === 2, () => p.up.forEach((d) => p.hit(d)))).toBe(true);
    expect(p.of('cleared')).toEqual([{ type: 'cleared', wave: 1, bonus: W.clearBonus }]);
    // ยิงตาทุกลำ เพราะเล็งกลางลำ
    expect(p.game.score).toBe(W.first * (KINDS.scout.score + W.eyeBonus) + W.clearBonus);
    expect(p.game.hp).toBeGreaterThan(hurt);
    expect(p.game.hp).toBeLessThanOrEqual(maxHp);
    expect(p.game.result).toMatchObject({ waves: 1, downed: W.first, shots: W.first, hits: W.first, heads: W.first });
  });

  it('โดรนชาร์จให้เห็นก่อนยิงเสมอ แล้วกระสุนใช้เวลาเดินทาง', () => {
    const p = new Player();
    let [at, charged, fired, hurt] = [0, 0, 0, 0];
    p.run(() => hurt > 0, () => {
      at += 16;
      charged ||= p.of('charge').length ? at : 0;
      fired ||= p.of('fired').length ? at : 0;
      hurt ||= p.of('hurt').length ? at : 0;
      if (charged && at > charged && !fired) expect(p.up.some((d) => p.game.charge(d.slot) > 0)).toBe(true);
    });
    expect(fired - charged).toBeGreaterThanOrEqual(KINDS.scout.chargeMs - 32);
    expect(hurt - fired).toBeGreaterThanOrEqual(W.boltMs - 32);
    expect(p.game.hp).toBe(maxHp - KINDS.scout.damage);
  });

  it('ยิงโดนระหว่างชาร์จแล้วมันยิงไม่ออก', () => {
    const p = new Player();
    p.run(() => p.of('charge').length > 0);
    const slot = p.of('charge')[0]!.slot;
    p.hit(p.game.field.drones[slot]!, TAP);
    p.game.update(16, air);
    p.events.push(...p.game.takeEvents());
    expect(p.of('stopped')).toEqual([{ type: 'stopped', slot }]);
    expect(p.game.charge(slot)).toBe(0);
  });

  it('ยิงโดรนตกหลังกระสุนออกแล้ว กระสุนยังมาถึง', () => {
    const p = new Player();
    p.run(() => p.of('fired').length > 0);
    p.hit(p.game.field.drones[p.of('fired')[0]!.slot]!);
    p.run(() => p.of('hurt').length > 0, undefined, 1000);
    expect(p.game.hp).toBe(maxHp - KINDS.scout.damage);
  });

  it('ไม่ยิงเลยก็แพ้ แล้วไม่มีอะไรเปลี่ยนอีก', () => {
    const p = new Player();
    expect(p.run(() => p.game.phase === 'over', undefined, 600_000)).toBe(true);
    expect(p.game.hp).toBe(0);
    expect(p.of('over')).toHaveLength(1);
    const before = p.game.result;
    p.run(() => false, () => p.up.forEach((d) => p.hit(d)), 5000);
    expect(p.of('over')).toHaveLength(1);
    expect(p.game.score).toBe(before.score);
    expect(before.waves).toBe(0);
  });

  it('ชาร์จพร้อมกันไม่เกินที่กำหนด และเล่นไปได้จนผ่านบอสสองตัว', () => {
    const p = new Player();
    const seen = new Set<string>();
    let slow = 0;
    const reached = p.run(() => p.game.wave > 10, () => {
      for (const d of p.up) seen.add(d.spec.look);
      const charging = p.up.filter((d) => p.game.charge(d.slot) > 0).length;
      expect(charging).toBeLessThanOrEqual(W.attackers + Math.floor((p.game.wave - 1) / W.attackersEvery));
      for (const kind of Object.keys(KINDS) as WaveKind[]) expect(p.up.filter((d) => d.spec.look === kind).length).toBeLessThanOrEqual(KINDS[kind].most);
      if ((slow += 16) % 320 === 0 && p.up[0]) p.hit(p.up[0]);
    }, 900_000);
    expect(reached).toBe(true);
    expect(seen).toEqual(new Set(['scout', 'swift', 'heavy', 'boss']));
    expect(p.of('wave').filter((e) => e.boss).map((e) => e.wave)).toEqual([5, 10]);
  });

  it('ลำที่ยังร่วงอยู่นับเป็นลำที่ใช้โมเดล รวมแล้วไม่เกินที่เตรียมไว้', () => {
    const p = new Player();
    let t = 0;
    const reached = p.run(() => p.game.wave > 10, () => {
      const out = p.game.field.drones.filter((d) => d.state !== 'waiting');
      for (const kind of Object.keys(KINDS) as WaveKind[]) expect(out.filter((d) => d.spec.look === kind).length).toBeLessThanOrEqual(KINDS[kind].most);
      // ยิงตกทีละลำ ลำใหม่จะเข้ามาแทนตอนที่ลำเก่ายังร่วงอยู่
      if ((t += 16) % 480 === 0 && p.up[0]) p.hit(p.up[0]);
    }, 900_000);
    expect(reached).toBe(true);
  });

  it('เกราะลดดาเมจตัว แต่ตาเข้าเต็ม', () => {
    const p = new Player();
    p.run(() => p.game.wave > 3, () => p.up.forEach((d) => p.hit(d)), 600_000);
    p.run(() => p.up.some((d) => d.spec.look === 'heavy'), () => p.up.forEach((d) => d.spec.look !== 'heavy' && p.hit(d)), 600_000);
    const heavy = p.up.find((d) => d.spec.look === 'heavy')!;
    const { x, y, z } = heavy.position;
    const flat = Math.hypot(x, z);
    // ห่างจากตาไปทางข้าง
    const side = aim({ x: x + (-z / flat) * 0.45, y, z: z + (x / flat) * 0.45 });
    expect(p.game.shoot(side, { body: 30, head: 50 })).toMatchObject({ zone: 'body', damage: 15 });
    expect(p.game.shoot(aim(heavy.position), { body: 30, head: 50 })).toMatchObject({ zone: 'head', damage: 50 });
  });
});
