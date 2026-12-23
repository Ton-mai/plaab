import { CONFIG } from '../config';
import type { Zone } from './shooting';
import { Weapon } from './weapon';

/** loading: รอทุกเครื่องเปิดกล้อง aligning: รอทุกคนตั้งทิศกลางให้ตรงกัน (3 คนขึ้นไป) */
export type Phase = 'lobby' | 'loading' | 'aligning' | 'countdown' | 'playing';

export interface PlayerView {
  id: number;
  name: string;
  /** เครื่องบอกทิศได้ จำเป็นเมื่อเล่น 3 คนขึ้นไป */
  compass: boolean;
  hp: number;
  online: boolean;
  /** เปิดกล้องหรือตั้งทิศเสร็จแล้ว แล้วแต่ขั้น */
  ready: boolean;
}

/** สถานะห้องที่ทุกเครื่องเห็นตรงกัน */
export interface Snapshot {
  phase: Phase;
  /** เวลาที่เหลือก่อนเริ่ม ใช้เฉพาะตอนนับถอยหลัง */
  startsInMs: number;
  /** นับขึ้นทุกครั้งที่เริ่มเกมใหม่ */
  round: number;
  /** ผลของเกมล่าสุด 0 คือเสมอ null คือยังไม่เคยเล่นจบ */
  winner: number | null;
  players: PlayerView[];
}

export type MatchEvent =
  | { type: 'shot'; by: number; target: number; zone: Zone; damage: number; hp: number }
  /** นัดนี้ไม่นับ ส่งให้คนยิงคนเดียวเพื่อปรับกระสุนให้ตรง */
  | { type: 'rejected'; by: number; ammo: number };

export type JoinRefusal = 'full' | 'playing';
export type StartProblem = 'few' | 'compass' | null;

interface Player extends PlayerView {
  /** กุญแจกลับเข้าห้องหลังหลุด รู้เฉพาะเจ้าตัวกับเจ้าของห้อง */
  token: string;
  weapon: Weapon;
  /** นัดที่ยิงแล้วแต่เครื่องคนยิงยังไม่รู้ว่าโดนใคร: เลขนัดกับเวลายิง */
  open: Map<number, number>;
  offlineSince: number;
  left: boolean;
}

/** กติกาทั้งหมดของห้อง ทำงานบนเครื่องเจ้าของห้องเท่านั้น รับเวลาจากภายนอก */
export class Match {
  private players: Player[] = [];
  private phase: Phase = 'lobby';
  private startsAt = 0;
  private round = 0;
  private winner: number | null = null;
  private nextId = 1;
  private events: MatchEvent[] = [];

  constructor(private readonly cfg: typeof CONFIG.room = CONFIG.room) {}

  /** เข้าห้อง หรือกลับเข้ามาด้วยกุญแจเดิม */
  join(token: string, name: string, now: number): { id: number } | { refused: JoinRefusal } {
    const known = this.players.find((p) => p.token === token && !p.left);
    if (known) {
      known.online = true;
      return { id: known.id };
    }
    if (this.phase !== 'lobby') return { refused: 'playing' };
    if (this.players.length >= this.cfg.maxPlayers) return { refused: 'full' };
    const id = this.nextId++;
    this.players.push({
      id, token, name: this.freeName(name, id), compass: false, hp: CONFIG.damage.maxHp, online: true, ready: false, weapon: this.newWeapon(), open: new Map(), offlineSince: now, left: false,
    });
    return { id };
  }

  setCompass(id: number, works: boolean): void {
    const p = this.find(id);
    if (p) p.compass = works;
  }

  setOffline(id: number, now: number): void {
    const p = this.find(id);
    if (!p?.online) return;
    p.online = false;
    p.offlineSince = now;
  }

  /** ออกเอง กลับเข้ามาเป็นคนเดิมไม่ได้ */
  leave(id: number): void {
    const p = this.find(id);
    if (!p) return;
    p.left = true;
    p.online = false;
    p.hp = 0;
    if (this.phase === 'lobby') this.players = this.players.filter((q) => q !== p);
    this.settle();
  }

  startProblem(): StartProblem {
    return startProblem(this.players, this.cfg.minPlayers);
  }

  start(now: number): boolean {
    if (this.phase !== 'lobby' || this.startProblem()) return false;
    this.players = this.players.filter((p) => p.online);
    for (const p of this.players) {
      p.hp = CONFIG.damage.maxHp;
      p.weapon = this.newWeapon();
      p.ready = false;
      p.open.clear();
    }
    this.round += 1;
    this.winner = null;
    this.phase = 'loading';
    this.startsAt = now + this.cfg.readyMs;
    return true;
  }

  /** เครื่องนี้ทำขั้นนั้นเสร็จแล้ว ครบทุกคนจึงไปต่อ */
  ready(id: number, phase: Phase, now: number): void {
    const p = this.find(id);
    if (!p || this.phase !== phase) return;
    p.ready = true;
    this.tick(now);
  }

  /**
   * target คือคนที่เครื่องของคนยิงเห็นว่าโดน null คือพลาดหรือยังไม่รู้ว่าใคร
   * @param shot เลขนัด ใช้บอกชื่อคนที่โดนทีหลังด้วย claim
   */
  fire(id: number, shot: number, target: number | null, zone: Zone, now: number): void {
    this.tick(now);
    const shooter = this.find(id);
    if (!shooter) return;
    if (this.phase !== 'playing' || shooter.hp <= 0 || shooter.weapon.trigger(now) !== 'fired') {
      this.events.push({ type: 'rejected', by: id, ammo: shooter.weapon.ammo });
      return;
    }
    if (target === null) {
      for (const [n, at] of shooter.open) if (now - at > this.cfg.claimMs) shooter.open.delete(n);
      shooter.open.set(shot, now);
    } else this.hurt(id, target, zone);
  }

  /** นัดที่ยิงไปแล้วเพิ่งรู้ว่าโดนใคร ใช้ได้ครั้งเดียวต่อนัด */
  claim(id: number, shot: number, target: number, zone: Zone, now: number): void {
    this.tick(now);
    const shooter = this.find(id);
    const firedAt = shooter?.open.get(shot);
    if (!shooter || firedAt === undefined) return;
    shooter.open.delete(shot);
    if (this.phase === 'playing' && now - firedAt <= this.cfg.claimMs) this.hurt(id, target, zone);
  }

  private hurt(by: number, target: number, zone: Zone): void {
    const victim = target === by ? undefined : this.find(target);
    if (!victim || victim.hp <= 0) return;
    const damage = CONFIG.damage[zone];
    victim.hp = Math.max(0, victim.hp - damage);
    this.events.push({ type: 'shot', by, target: victim.id, zone, damage, hp: victim.hp });
    this.settle();
  }

  reload(id: number, now: number): void {
    this.find(id)?.weapon.reload(now);
  }

  /** เรียกเป็นระยะ คืน true ถ้ามีอะไรเปลี่ยน */
  tick(now: number): boolean {
    let changed = false;
    // คนที่หลุดอยู่ไม่ต้องรอ
    const waiting = this.phase === 'loading' || this.phase === 'aligning';
    if (waiting && (now >= this.startsAt || this.players.every((p) => p.ready || !p.online))) {
      const align = this.phase === 'loading' && this.players.length > 2;
      this.phase = align ? 'aligning' : 'countdown';
      this.startsAt = now + (align ? this.cfg.alignMs : this.cfg.countdownMs);
      for (const p of this.players) p.ready = false;
      changed = true;
    } else if (this.phase === 'countdown' && now >= this.startsAt) {
      this.phase = 'playing';
      changed = true;
    }
    for (const p of [...this.players]) {
      if (p.online || p.left) continue;
      const limit = this.phase === 'lobby' ? this.cfg.lobbyReturnMs : this.cfg.returnMs;
      if (now - p.offlineSince < limit) continue;
      this.leave(p.id);
      changed = true;
    }
    return changed;
  }

  takeEvents(): MatchEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  snapshot(now: number): Snapshot {
    return {
      phase: this.phase,
      startsInMs: this.phase === 'countdown' ? Math.max(0, this.startsAt - now) : 0,
      round: this.round,
      winner: this.winner,
      players: this.players.map(({ id, name, compass, hp, online, ready }) => ({ id, name, compass, hp, online, ready })),
    };
  }

  /** เหลือรอดคนเดียวหรือไม่เหลือใคร จบเกม */
  private settle(): void {
    if (this.phase === 'lobby') return;
    const alive = this.players.filter((p) => p.hp > 0);
    if (alive.length > 1) return;
    // ออกกันหมดก่อนเริ่มยิง ไม่นับผล
    this.winner = this.phase === 'playing' ? (alive[0]?.id ?? 0) : null;
    this.phase = 'lobby';
    this.players = this.players.filter((p) => !p.left);
  }

  private find(id: number): Player | undefined {
    return this.players.find((p) => p.id === id && !p.left);
  }

  private newWeapon(): Weapon {
    const { magazine, cooldownMs, reloadMs } = CONFIG.weapon;
    const slack = this.cfg.slackMs;
    return new Weapon({ magazine, cooldownMs: cooldownMs - slack, reloadMs: reloadMs - slack });
  }

  private freeName(wanted: string, id: number): string {
    const base = cleanName(wanted) || `ผู้เล่น ${id}`;
    if (!this.players.some((p) => p.name === base)) return base;
    return `${base.slice(0, this.cfg.maxNameLength - 2)} ${id}`;
  }
}

/** สามคนขึ้นไปแยกกันด้วยทิศของเครื่อง ทุกเครื่องจึงต้องมีเซนเซอร์ สองคนไม่ต้อง */
export function startProblem(players: readonly PlayerView[], minPlayers: number = CONFIG.room.minPlayers): StartProblem {
  const online = players.filter((p) => p.online);
  if (online.length < minPlayers) return 'few';
  return online.length > 2 && online.some((p) => !p.compass) ? 'compass' : null;
}

/** ตัดอักขระควบคุมและความยาวเกิน */
export function cleanName(name: string): string {
  return [...name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, CONFIG.room.maxNameLength).join('').trim();
}
