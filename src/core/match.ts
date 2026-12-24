import { CONFIG } from '../config';
import { GUNS, type GunId } from './guns';
import { leader, newScore, sideOf, smallerTeam, type Rules, type Score, type Team } from './rules';
import type { Zone } from './shooting';
import { Weapon } from './weapon';

/** loading: รอทุกเครื่องเปิดกล้อง */
export type Phase = 'lobby' | 'loading' | 'countdown' | 'playing';

export interface PlayerView {
  id: number;
  name: string;
  /** ปืนที่เลือก เปลี่ยนได้เฉพาะในห้องรอ */
  gun: GunId;
  /** ใช้เฉพาะตอนเล่นเป็นทีม */
  team: Team;
  /** เครื่องบอกทิศได้ ต้องมีทุกเครื่องจึงเริ่มเกมได้ */
  compass: boolean;
  hp: number;
  /** อีกนานเท่าไรจึงเกิดใหม่ และเพิ่งเกิดใหม่ยังยิงไม่เข้าอีกนานเท่าไร */
  backInMs: number;
  safeInMs: number;
  /** มีกล่องยาให้เก็บ */
  kit: boolean;
  score: Score;
  online: boolean;
  /** เปิดกล้องเสร็จแล้ว */
  ready: boolean;
}

/** สถานะห้องที่ทุกเครื่องเห็นตรงกัน */
export interface Snapshot {
  phase: Phase;
  rules: Rules;
  /** เวลาที่เหลือก่อนเริ่ม ใช้เฉพาะตอนนับถอยหลัง */
  startsInMs: number;
  /** เวลาที่เหลือก่อนจบ ใช้เฉพาะตอนเล่นแบบจับเวลา */
  endsInMs: number;
  /** นับขึ้นทุกครั้งที่เริ่มเกมใหม่ */
  round: number;
  /** คนที่ชนะเกมล่าสุด ว่างคือเสมอ null คือยังไม่เคยเล่นจบ */
  winners: number[] | null;
  /** แต้มของแต่ละทีม นับรวมคนที่ออกไปแล้ว */
  teamKills: [number, number];
  players: PlayerView[];
}

export type MatchEvent =
  /** agoMs: เหนี่ยวไกไปนานเท่านี้แล้วก่อนรู้ว่าโดนใคร */
  | { type: 'shot'; by: number; target: number; zone: Zone; damage: number; hp: number; agoMs: number }
  /** เก็บกล่องยาได้ ส่งให้คนเก็บคนเดียว */
  | { type: 'healed'; by: number; amount: number }
  /** นัดนี้ไม่นับ ส่งให้คนยิงคนเดียวเพื่อปรับกระสุนให้ตรง */
  | { type: 'rejected'; by: number; ammo: number };

export type JoinRefusal = 'full' | 'playing';
export type StartProblem = 'few' | 'compass' | 'teams' | null;

/** ใช้ก่อนที่ผู้เล่นจะบอกว่าเลือกอะไร */
const DEFAULT_GUN: GunId = 'rifle';

interface Player extends Omit<PlayerView, 'backInMs' | 'safeInMs'> {
  /** กุญแจกลับเข้าห้องหลังหลุด รู้เฉพาะเจ้าตัวกับเจ้าของห้อง */
  token: string;
  weapon: Weapon;
  /** นัดที่ยิงแล้วแต่เครื่องคนยิงยังไม่รู้ว่าโดนใคร: เลขนัดกับเวลายิง */
  open: Map<number, number>;
  backAt: number;
  safeUntil: number;
  /** กล่องยาใบถัดไปมาได้ตั้งแต่เวลานี้ */
  kitAt: number;
  offlineSince: number;
  left: boolean;
}

/** กติกาทั้งหมดของห้อง ทำงานบนเครื่องเจ้าของห้องเท่านั้น รับเวลาจากภายนอก */
export class Match {
  private players: Player[] = [];
  private phase: Phase = 'lobby';
  private rules: Rules = { minutes: 0, teams: false };
  private startsAt = 0;
  private endsAt = 0;
  private round = 0;
  private winners: number[] | null = null;
  private teamKills: [number, number] = [0, 0];
  private nextId = 1;
  private events: MatchEvent[] = [];

  constructor(private readonly cfg: typeof CONFIG.room = CONFIG.room) {}

  // ---- ห้องรอ ----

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
      id, token, name: this.freeName(name, id), gun: DEFAULT_GUN, team: smallerTeam(this.players), compass: false, online: true, ready: false, offlineSince: now, left: false, ...this.fresh(DEFAULT_GUN),
    });
    return { id };
  }

  setRules(rules: Rules): void {
    if (this.phase === 'lobby') this.rules = { ...rules };
  }

  setCompass(id: number, works: boolean): void {
    const p = this.find(id);
    if (p) p.compass = works;
  }

  setGun(id: number, gun: GunId): void {
    const p = this.find(id);
    if (p && this.phase === 'lobby') p.gun = gun;
  }

  setTeam(id: number, team: Team): void {
    const p = this.find(id);
    if (p && this.phase === 'lobby') p.team = team;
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
    p.kit = false;
    if (this.phase === 'lobby') this.players = this.players.filter((q) => q !== p);
    this.settle();
  }

  startProblem(): StartProblem {
    return startProblem(this.players, this.rules, this.cfg.minPlayers);
  }

  start(now: number): boolean {
    if (this.phase !== 'lobby' || this.startProblem()) return false;
    this.players = this.players.filter((p) => p.online);
    for (const p of this.players) Object.assign(p, this.fresh(p.gun), { ready: false });
    this.round += 1;
    this.winners = null;
    this.teamKills = [0, 0];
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

  // ---- ยิง ----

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
    shooter.score.shots += 1;
    // เริ่มยิงเมื่อไร เลิกกันยิงเมื่อนั้น
    shooter.safeUntil = 0;
    if (target === null) {
      for (const [n, at] of shooter.open) if (now - at > this.cfg.claimMs) shooter.open.delete(n);
      shooter.open.set(shot, now);
    } else this.hurt(shooter, target, zone, now, now);
  }

  /** นัดที่ยิงไปแล้วเพิ่งรู้ว่าโดนใคร ใช้ได้ครั้งเดียวต่อนัด */
  claim(id: number, shot: number, target: number, zone: Zone, now: number): void {
    this.tick(now);
    const shooter = this.find(id);
    const firedAt = shooter?.open.get(shot);
    if (!shooter || firedAt === undefined) return;
    shooter.open.delete(shot);
    if (this.phase === 'playing' && now - firedAt <= this.cfg.claimMs) this.hurt(shooter, target, zone, firedAt, now);
  }

  private hurt(shooter: Player, target: number, zone: Zone, firedAt: number, now: number): void {
    const victim = this.find(target);
    if (!victim || victim.hp <= 0 || now < victim.safeUntil || sideOf(victim, this.rules) === sideOf(shooter, this.rules)) return;
    const damage = GUNS[shooter.gun][zone];
    const { score } = shooter;
    score.hits += 1;
    if (zone === 'head') score.heads += 1;
    score.damage += Math.min(damage, victim.hp);
    victim.hp = Math.max(0, victim.hp - damage);
    this.events.push({ type: 'shot', by: shooter.id, target: victim.id, zone, damage, hp: victim.hp, agoMs: Math.round(now - firedAt) });
    if (victim.hp > 0) return;
    victim.score.outs += 1;
    victim.kit = false;
    victim.backAt = now + this.cfg.backMs;
    score.kills += 1;
    this.teamKills[shooter.team] += 1;
    const before = score.took.find(([who]) => who === victim.id);
    if (before) before[1] += 1;
    else score.took.push([victim.id, 1]);
    this.settle();
  }

  reload(id: number, now: number): void {
    this.find(id)?.weapon.reload(now);
  }

  /** ยิงโดนกล่องยาของตัวเอง */
  heal(id: number, now: number): void {
    const p = this.find(id);
    if (!p?.kit || this.phase !== 'playing' || p.hp <= 0) return;
    const { heal, everyMs } = this.cfg.kit;
    const amount = Math.min(heal, CONFIG.damage.maxHp - p.hp);
    p.kit = false;
    p.kitAt = now + everyMs;
    p.hp += amount;
    // นัดที่ใช้เก็บกล่องไม่นับเป็นพลาด
    p.score.shots = Math.max(p.score.hits, p.score.shots - 1);
    this.events.push({ type: 'healed', by: id, amount });
  }

  // ---- เวลา ----

  /** เรียกเป็นระยะ คืน true ถ้ามีอะไรเปลี่ยน */
  tick(now: number): boolean {
    let changed = false;
    // คนที่หลุดอยู่ไม่ต้องรอ
    if (this.phase === 'loading' && (now >= this.startsAt || this.players.every((p) => p.ready || !p.online))) {
      this.phase = 'countdown';
      this.startsAt = now + this.cfg.countdownMs;
      for (const p of this.players) p.ready = false;
      changed = true;
    } else if (this.phase === 'countdown' && now >= this.startsAt) {
      this.phase = 'playing';
      this.endsAt = now + this.rules.minutes * 60_000;
      changed = true;
    } else if (this.phase === 'playing') changed = this.play(now);
    for (const p of [...this.players]) {
      if (p.online || p.left) continue;
      const limit = this.phase === 'lobby' ? this.cfg.lobbyReturnMs : this.cfg.returnMs;
      if (now - p.offlineSince < limit) continue;
      this.leave(p.id);
      changed = true;
    }
    return changed;
  }

  /** หมดเวลา เกิดใหม่ และกล่องยา */
  private play(now: number): boolean {
    if (this.timed && now >= this.endsAt) {
      // เล่นทีม แต้มของคนที่ออกไปแล้วยังเป็นของทีม
      this.finish(leader(this.rules.teams ? this.players : this.players.filter((p) => !p.left), this.rules));
      return true;
    }
    let changed = false;
    for (const p of this.players) {
      if (p.left) continue;
      if (p.hp <= 0) {
        if (!this.timed || now < p.backAt) continue;
        p.hp = CONFIG.damage.maxHp;
        p.weapon = this.newWeapon(p.gun);
        p.safeUntil = now + this.cfg.safeMs;
        changed = true;
      } else if (!p.kit && p.hp <= this.cfg.kit.below && now >= p.kitAt) {
        p.kit = true;
        changed = true;
      }
    }
    return changed;
  }

  takeEvents(): MatchEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  snapshot(now: number): Snapshot {
    const { phase, rules, round, winners, teamKills } = this;
    const until = (time: number, when: boolean) => (when ? Math.max(0, time - now) : 0);
    return {
      phase, rules, round, winners,
      teamKills: [...teamKills],
      startsInMs: until(this.startsAt, phase === 'countdown'),
      endsInMs: until(this.endsAt, phase === 'playing' && this.timed),
      players: this.players.map(({ id, name, gun, team, compass, hp, kit, score, online, ready, left, backAt, safeUntil }) => ({
        id, name, gun, team, compass, hp, kit, online, ready,
        backInMs: until(backAt, phase === 'playing' && this.timed && hp <= 0 && !left),
        safeInMs: until(safeUntil, phase === 'playing'),
        score: { ...score, took: score.took.map(([who, count]) => [who, count]) },
      })),
    };
  }

  // ---- จบเกม ----

  private get timed(): boolean {
    return this.rules.minutes > 0;
  }

  /** เหลือฝั่งเดียวหรือไม่เหลือใคร จบเกม แบบจับเวลานับเฉพาะคนที่ออกจากห้อง เพราะเลือดหมดแล้วยังเกิดใหม่ได้ */
  private settle(): void {
    if (this.phase === 'lobby') return;
    const standing = this.players.filter((p) => !p.left && (this.timed || p.hp > 0));
    const sides = new Set(standing.map((p) => sideOf(p, this.rules)));
    if (sides.size <= 1) this.finish([...sides][0] ?? null);
  }

  private finish(side: number | null): void {
    const here = this.players.filter((p) => !p.left);
    // ออกกันหมดก่อนเริ่มยิง ไม่นับผล
    this.winners = this.phase === 'playing' ? here.filter((p) => sideOf(p, this.rules) === side).map((p) => p.id) : null;
    this.phase = 'lobby';
    this.players = here;
  }

  private find(id: number): Player | undefined {
    return this.players.find((p) => p.id === id && !p.left);
  }

  /** ทุกอย่างที่เริ่มใหม่ทุกรอบ */
  private fresh(gun: GunId): Pick<Player, 'hp' | 'weapon' | 'open' | 'backAt' | 'safeUntil' | 'kit' | 'kitAt' | 'score'> {
    return { hp: CONFIG.damage.maxHp, weapon: this.newWeapon(gun), open: new Map(), backAt: 0, safeUntil: 0, kit: false, kitAt: 0, score: newScore() };
  }

  private newWeapon(gun: GunId): Weapon {
    return new Weapon(GUNS[gun], this.cfg.slackMs);
  }

  private freeName(wanted: string, id: number): string {
    const base = cleanName(wanted) || `ผู้เล่น ${id}`;
    if (!this.players.some((p) => p.name === base)) return base;
    return `${base.slice(0, this.cfg.maxNameLength - 2)} ${id}`;
  }
}

/** รู้ว่าใครเป็นใครจากทิศของเครื่อง ทุกเครื่องจึงต้องมีเซนเซอร์ */
export function startProblem(players: readonly PlayerLike[], rules: Rules, minPlayers: number = CONFIG.room.minPlayers): StartProblem {
  const online = players.filter((p) => p.online);
  if (online.length < minPlayers) return 'few';
  if (online.some((p) => !p.compass)) return 'compass';
  return rules.teams && new Set(online.map((p) => p.team)).size < 2 ? 'teams' : null;
}
type PlayerLike = Pick<PlayerView, 'online' | 'compass' | 'team'>;

/** ตัดอักขระควบคุมและความยาวเกิน */
export function cleanName(name: string): string {
  return [...name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, CONFIG.room.maxNameLength).join('').trim();
}
