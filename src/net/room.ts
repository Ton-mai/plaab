import type { DataConnection, Peer } from 'peerjs';
import { CONFIG } from '../config';
import type { GunId } from '../core/guns';
import { isPublic, Match, type JoinRefusal, type MatchEvent, type Phase, type Snapshot } from '../core/match';
import { parseToGuest, parseToHost, PROTOCOL, type ToGuest, type ToHost } from '../core/messages';
import { newRoomCode } from '../core/room-code';
import type { Sense } from '../core/recognizer';
import { DEFAULT_RULES, type Rules, type Team } from '../core/rules';
import type { Zone } from '../core/shooting';
import type { SkillId } from '../core/skills';

export type JoinProblem = JoinRefusal | 'version' | 'not-found' | 'network' | 'unsupported';

export class RoomError extends Error {
  constructor(
    readonly problem: JoinProblem,
    detail = '',
  ) {
    super(`${problem} ${detail}`.trim());
  }
}

export interface RoomListener {
  /** สถานะห้องหรือสถานะการเชื่อมต่อเปลี่ยน */
  changed(): void;
  event(event: MatchEvent): void;
  /** เซนเซอร์ของเพื่อนคนหนึ่ง */
  sense(id: number, sense: Sense): void;
  /** ห้องปิด: เจ้าของห้องกดออก หรือหลุดนานจนเลิกรอ */
  closed(reason: 'host-left' | 'lost'): void;
}

/** ห้องในมุมของเครื่องนี้ เจ้าของห้องกับคนเข้าร่วมใช้เหมือนกัน */
export interface Room {
  readonly code: string;
  readonly isHost: boolean;
  readonly me: number;
  readonly state: Snapshot;
  /** ได้สถานะนี้มาตอนไหน ตามนาฬิกาเครื่องนี้ บวกกับเวลาที่เหลือในสถานะแล้วเป็นเวลาจริง */
  readonly stateAt: number;
  /** false คือหลุดอยู่ กำลังต่อใหม่ */
  readonly connected: boolean;
  listener: RoomListener | null;
  /** เครื่องนี้มีเซนเซอร์บอกทิศที่ใช้ได้ไหม */
  setCompass(works: boolean): void;
  /** เลือกปืน ได้เฉพาะตอนอยู่ในห้องรอ */
  setGun(gun: GunId): void;
  /** เลือกสกิลติดตัว ได้เฉพาะตอนอยู่ในห้องรอ */
  setSkill(skill: SkillId): void;
  /** บอกเพื่อนว่าเราเลเวลอะไร */
  setLevel(level: number): void;
  /** ย้ายทีม ได้เฉพาะตอนอยู่ในห้องรอ */
  setTeam(team: Team): void;
  /** ใช้ได้เฉพาะเจ้าของห้อง */
  setRules(rules: Rules): void;
  tellSense(sense: Sense): void;
  start(): void;
  fire(shot: number, target: number | null, zone: Zone): void;
  /** นัดที่ยิงไปแล้วเพิ่งรู้ว่าโดนใคร */
  claim(shot: number, target: number, zone: Zone): void;
  reload(): void;
  /** ยิงโดนกล่องยา */
  heal(): void;
  /** กดใช้สกิล */
  cast(): void;
  /** เครื่องนี้ทำขั้นนั้นเสร็จแล้ว */
  ready(phase: Phase): void;
  leave(): void;
}

/** ชื่อบนเซิร์ฟเวอร์จับคู่สาธารณะ เติมคำนำหน้ากันชนกับเว็บอื่น */
const hostId = (code: string) => `plaab-room-${code}`;

/** โหลด PeerJS เมื่อเข้าห้องเท่านั้น โหมดอื่นไม่ต้องต่อเน็ต */
async function openPeer(id: string): Promise<Peer> {
  const { Peer, util } = await import('peerjs').catch(() => {
    throw new RoomError('network', 'โหลดตัวเชื่อมต่อไม่สำเร็จ');
  });
  if (!util.supports.data) throw new RoomError('unsupported');
  const peer = new Peer(id, { debug: 0 });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail('network', 'timeout'), CONFIG.room.joinTimeoutMs);
    const fail = (problem: JoinProblem, detail: string) => {
      clearTimeout(timer);
      peer.destroy();
      reject(new RoomError(problem, detail));
    };
    peer.once('open', () => {
      clearTimeout(timer);
      // หลังจากนี้ error ของแต่ละการเชื่อมต่อจัดการแยก ไม่ให้หลุดเป็น error ของหน้าเว็บ
      peer.on('error', (e) => console.warn('PeerJS', e.type));
      // หลุดจากเซิร์ฟเวอร์จับคู่ไม่กระทบคนที่ต่ออยู่ แต่ต้องกลับไปรอคนใหม่
      peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), CONFIG.room.retryMs));
      resolve(peer);
    });
    peer.once('error', (e) => fail(e.type === 'browser-incompatible' ? 'unsupported' : 'network', e.type));
  });
}

// ---- เจ้าของห้อง ----

export async function createRoom(name: string): Promise<Room> {
  let lastError: unknown;
  // รหัสอาจชนกับห้องอื่นที่เปิดอยู่ สุ่มใหม่ได้สองสามครั้ง
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = newRoomCode();
    try {
      return new HostRoom(await openPeer(hostId(code)), code, name);
    } catch (error) {
      lastError = error;
      if (!(error instanceof RoomError) || !error.message.includes('unavailable-id')) break;
    }
  }
  throw lastError;
}

class HostRoom implements Room {
  readonly isHost = true;
  readonly connected = true;
  readonly me: number;
  listener: RoomListener | null = null;
  state: Snapshot;
  stateAt = 0;

  private readonly match = new Match();
  private readonly guests = new Map<number, { conn: DataConnection; heardAt: number }>();
  private readonly timer: ReturnType<typeof setInterval>;
  private lastBeat = 0;

  constructor(
    private readonly peer: Peer,
    readonly code: string,
    name: string,
  ) {
    const joined = this.match.join(crypto.randomUUID(), name, performance.now());
    if ('refused' in joined) throw new RoomError(joined.refused);
    this.me = joined.id;
    this.state = this.match.snapshot(performance.now());
    peer.on('connection', (conn) => this.greet(conn));
    this.timer = setInterval(() => this.tick(), 100);
  }

  setCompass(works: boolean): void {
    this.match.setCompass(this.me, works);
    this.publish();
  }

  setGun(gun: GunId): void {
    this.match.setGun(this.me, gun);
    this.publish();
  }

  setSkill(skill: SkillId): void {
    this.match.setSkill(this.me, skill);
    this.publish();
  }

  setLevel(level: number): void {
    this.match.setLevel(this.me, level);
    this.publish();
  }

  setTeam(team: Team): void {
    this.match.setTeam(this.me, team);
    this.publish();
  }

  setRules(rules: Rules): void {
    this.match.setRules(rules);
    this.publish();
  }

  tellSense(sense: Sense): void {
    this.broadcast({ type: 'sense', id: this.me, sense });
  }

  start(): void {
    if (this.match.start(performance.now())) this.publish();
  }

  fire(shot: number, target: number | null, zone: Zone): void {
    this.match.fire(this.me, shot, target, zone, performance.now());
    this.publish();
  }

  claim(shot: number, target: number, zone: Zone): void {
    this.match.claim(this.me, shot, target, zone, performance.now());
    this.publish();
  }

  reload(): void {
    this.match.reload(this.me, performance.now());
  }

  heal(): void {
    this.match.heal(this.me, performance.now());
    this.publish();
  }

  cast(): void {
    this.match.cast(this.me, performance.now());
    this.publish();
  }

  ready(phase: Phase): void {
    this.match.ready(this.me, phase, performance.now());
    this.publish();
  }

  leave(): void {
    this.listener = null;
    clearInterval(this.timer);
    this.broadcast({ type: 'closed' });
    // ให้ข้อความสุดท้ายออกไปก่อนปิด
    setTimeout(() => this.peer.destroy(), 300);
  }

  private greet(conn: DataConnection): void {
    let id: number | null = null;
    // ต่อมาแล้วไม่แนะนำตัว ปิดทิ้ง
    const timer = setTimeout(() => id === null && conn.close(), CONFIG.room.silentMs);
    conn.on('data', (raw) => {
      const message = parseToHost(raw);
      if (!message) return;
      if (id !== null) {
        this.hear(id, conn, message);
        return;
      }
      if (message.type !== 'hello') return;
      clearTimeout(timer);
      if (message.version !== PROTOCOL) return refuse(conn, 'version');
      const now = performance.now();
      const joined = this.match.join(message.token, message.name, now);
      if ('refused' in joined) return refuse(conn, joined.refused);
      id = joined.id;
      // กลับมาด้วยการเชื่อมต่อใหม่ก่อนที่อันเก่าจะรู้ตัวว่าหลุด
      const old = this.guests.get(id);
      this.guests.set(id, { conn, heardAt: now });
      old?.conn.close();
      send(conn, { type: 'welcome', you: id });
      this.publish();
    });
    conn.on('close', () => id !== null && this.lose(id, conn));
    conn.on('error', () => conn.close());
  }

  private hear(id: number, conn: DataConnection, message: ToHost): void {
    const guest = this.guests.get(id);
    if (guest?.conn !== conn) return;
    const now = performance.now();
    guest.heardAt = now;
    switch (message.type) {
      case 'compass':
        this.match.setCompass(id, message.works);
        break;
      case 'gun':
        this.match.setGun(id, message.gun);
        break;
      case 'skill':
        this.match.setSkill(id, message.skill);
        break;
      case 'level':
        this.match.setLevel(id, message.level);
        break;
      case 'cast':
        this.match.cast(id, now);
        break;
      case 'team':
        this.match.setTeam(id, message.team);
        break;
      case 'sense':
        // ส่งต่อทันที ไม่ต้องส่งสถานะห้องตาม
        for (const [other, { conn: to }] of this.guests) if (other !== id) send(to, { type: 'sense', id, sense: message.sense });
        this.listener?.sense(id, message.sense);
        return;
      case 'claim':
        this.match.claim(id, message.shot, message.target, message.zone, now);
        break;
      case 'fire':
        this.match.fire(id, message.shot, message.target, message.zone, now);
        break;
      case 'reload':
        this.match.reload(id, now);
        return;
      case 'heal':
        this.match.heal(id, now);
        break;
      case 'ready':
        this.match.ready(id, message.phase, now);
        break;
      case 'leave':
        this.match.leave(id);
        this.guests.delete(id);
        conn.close();
        break;
      default:
        return;
    }
    this.publish();
  }

  private lose(id: number, conn: DataConnection): void {
    if (this.guests.get(id)?.conn !== conn) return;
    this.guests.delete(id);
    this.match.setOffline(id, performance.now());
    this.publish();
  }

  private tick(): void {
    const now = performance.now();
    for (const [id, { conn, heardAt }] of this.guests) {
      if (now - heardAt <= CONFIG.room.silentMs) continue;
      this.lose(id, conn);
      conn.close();
    }
    if (this.match.tick(now) || now - this.lastBeat >= CONFIG.room.beatMs) this.publish();
  }

  private publish(): void {
    const now = performance.now();
    this.lastBeat = now;
    this.state = this.match.snapshot(now);
    this.stateAt = now;
    const events = this.match.takeEvents();
    for (const event of events) {
      if (isPublic(event)) {
        this.broadcast({ type: 'event', event });
        continue;
      }
      const guest = this.guests.get(event.by);
      if (guest) send(guest.conn, { type: 'event', event });
    }
    this.broadcast({ type: 'state', state: this.state });
    for (const event of events) if (isPublic(event) || event.by === this.me) this.listener?.event(event);
    this.listener?.changed();
  }

  private broadcast(message: ToGuest): void {
    for (const { conn } of this.guests.values()) send(conn, message);
  }
}

function send(conn: DataConnection, message: ToGuest | ToHost): void {
  if (conn.open) void conn.send(message);
}

function refuse(conn: DataConnection, reason: JoinRefusal | 'version'): void {
  send(conn, { type: 'refused', reason });
  setTimeout(() => conn.close(), 500);
}

// ---- คนเข้าร่วม ----

export async function joinRoom(code: string, name: string): Promise<Room> {
  const peer = await openPeer(`plaab-guest-${crypto.randomUUID()}`);
  const room = new GuestRoom(peer, code, name);
  try {
    await room.connect();
    return room;
  } catch (error) {
    peer.destroy();
    throw error;
  }
}

/** จำกุญแจไว้ในแท็บนี้ เผื่อหน้าเว็บโหลดใหม่กลางเกม ปิดแท็บแล้วหาย */
function tokenFor(code: string): string {
  const key = `plaab.room.${code}`;
  try {
    const saved = sessionStorage.getItem(key) ?? crypto.randomUUID();
    sessionStorage.setItem(key, saved);
    return saved;
  } catch {
    return crypto.randomUUID();
  }
}

class GuestRoom implements Room {
  readonly isHost = false;
  me = 0;
  connected = false;
  listener: RoomListener | null = null;
  state: Snapshot = { phase: 'lobby', rules: DEFAULT_RULES, startsInMs: 0, endsInMs: 0, round: 0, winners: null, wanted: null, teamKills: [0, 0], players: [] };
  stateAt = 0;

  private readonly token: string;
  private conn: DataConnection | null = null;
  private heardAt = 0;
  private lostAt = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private over = false;
  private compass = false;
  private gun: GunId | null = null;
  private skill: SkillId | null = null;
  private level = 1;

  constructor(
    private readonly peer: Peer,
    readonly code: string,
    private readonly name: string,
  ) {
    this.token = tokenFor(code);
  }

  /** ต่อครั้งแรกหรือต่อใหม่ สำเร็จเมื่อเจ้าของห้องรับและส่งสถานะมาแล้ว */
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      let conn: DataConnection | undefined;
      const finish = (error?: RoomError) => {
        clearTimeout(timer);
        this.peer.off('error', onPeerError);
        if (!error) return resolve();
        conn?.close();
        reject(error);
      };
      const timer = setTimeout(() => finish(new RoomError('network', 'timeout')), CONFIG.room.joinTimeoutMs);
      const onPeerError = (e: { type: string }) =>
        finish(new RoomError(e.type === 'peer-unavailable' ? 'not-found' : 'network', e.type));
      this.peer.on('error', onPeerError);

      conn = this.peer.connect(hostId(this.code), { reliable: true, serialization: 'json' });
      if (!conn) return finish(new RoomError('network', 'offline'));
      const current = conn;
      let welcomed = false;
      current.on('open', () => send(current, { type: 'hello', version: PROTOCOL, token: this.token, name: this.name }));
      current.on('data', (raw) => {
        const message = parseToGuest(raw);
        if (!message || this.over) return;
        this.heardAt = performance.now();
        if (message.type === 'refused') return finish(new RoomError(message.reason));
        if (message.type === 'welcome') {
          this.me = message.you;
          welcomed = true;
          return;
        }
        if (!welcomed) return;
        if (message.type === 'state' && this.conn !== current) {
          this.conn = current;
          this.connected = true;
          this.beat();
          this.tell({ type: 'compass', works: this.compass });
          if (this.gun) this.tell({ type: 'gun', gun: this.gun });
          if (this.skill) this.tell({ type: 'skill', skill: this.skill });
          this.tell({ type: 'level', level: this.level });
          this.receive(message);
          return finish();
        }
        if (this.conn === current) this.receive(message);
      });
      current.on('close', () => {
        finish(new RoomError('network', 'closed'));
        this.lose(current);
      });
      current.on('error', () => current.close());
    });
  }

  setCompass(works: boolean): void {
    this.compass = works;
    this.tell({ type: 'compass', works });
  }

  setGun(gun: GunId): void {
    this.gun = gun;
    this.tell({ type: 'gun', gun });
  }

  setSkill(skill: SkillId): void {
    this.skill = skill;
    this.tell({ type: 'skill', skill });
  }

  setLevel(level: number): void {
    this.level = level;
    this.tell({ type: 'level', level });
  }

  setTeam(team: Team): void {
    this.tell({ type: 'team', team });
  }

  setRules(): void {}

  tellSense(sense: Sense): void {
    this.tell({ type: 'sense', sense });
  }

  start(): void {}

  fire(shot: number, target: number | null, zone: Zone): void {
    this.tell({ type: 'fire', shot, target, zone });
  }

  claim(shot: number, target: number, zone: Zone): void {
    this.tell({ type: 'claim', shot, target, zone });
  }

  reload(): void {
    this.tell({ type: 'reload' });
  }

  heal(): void {
    this.tell({ type: 'heal' });
  }

  cast(): void {
    this.tell({ type: 'cast' });
  }

  ready(phase: Phase): void {
    this.tell({ type: 'ready', phase });
  }

  leave(): void {
    this.tell({ type: 'leave' });
    this.listener = null;
    this.end();
  }

  private receive(message: ToGuest): void {
    if (message.type === 'state') {
      this.state = message.state;
      this.stateAt = performance.now();
      this.listener?.changed();
    } else if (message.type === 'event') this.listener?.event(message.event);
    else if (message.type === 'sense') this.listener?.sense(message.id, message.sense);
    else if (message.type === 'closed') this.close('host-left');
  }

  private tell(message: ToHost): void {
    if (this.conn && this.connected) send(this.conn, message);
  }

  private beat(): void {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.tell({ type: 'ping' });
      if (this.conn && this.connected && performance.now() - this.heardAt > CONFIG.room.silentMs) {
        const { conn } = this;
        this.lose(conn);
        conn.close();
      }
    }, CONFIG.room.beatMs);
  }

  private lose(conn: DataConnection): void {
    if (this.over || this.conn !== conn) return;
    this.conn = null;
    this.connected = false;
    this.lostAt = performance.now();
    this.listener?.changed();
    void this.retry();
  }

  private async retry(): Promise<void> {
    while (!this.over) {
      try {
        if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
        await this.connect();
        this.listener?.changed();
        return;
      } catch (error) {
        // กลับไปไม่ทันแล้ว เกมเริ่มรอบใหม่หรือห้องเต็ม
        const refused = error instanceof RoomError && ['full', 'playing', 'version'].includes(error.problem);
        if (refused || performance.now() - this.lostAt > CONFIG.room.returnMs) return this.close('lost');
      }
      await new Promise((resolve) => (this.retryTimer = setTimeout(resolve, CONFIG.room.retryMs)));
    }
  }

  private close(reason: 'host-left' | 'lost'): void {
    if (this.over) return;
    const { listener } = this;
    this.listener = null;
    this.end();
    listener?.closed(reason);
  }

  private end(): void {
    this.over = true;
    clearInterval(this.timer);
    clearTimeout(this.retryTimer);
    try {
      sessionStorage.removeItem(`plaab.room.${this.code}`);
    } catch {
      // ไม่มีที่เก็บก็ไม่มีอะไรให้ลบ
    }
    setTimeout(() => this.peer.destroy(), 300);
  }
}
