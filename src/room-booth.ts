import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import { Identifier } from './core/identity';
import type { MatchEvent, PlayerView } from './core/match';
import { shirtLooks } from './core/shirts';
import type { Sound } from './fx/audio';
import { vibrate } from './fx/haptics';
import type { Game } from './game';
import type { Room } from './net/room';
import { describeShot, PeopleWatcher, type Person } from './people-watcher';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';
import type { Detector } from './vision/detector';

/**
 * ห้องหลายเครื่อง: เครื่องนี้บอกว่าเล็งโดนใคร เจ้าของห้องตัดสินว่านับไหม
 * สองคน: คนในภาพคือคู่แข่ง สามคนขึ้นไป: แยกจากสีเสื้อที่แต่ละคนเลือก
 */
export class RoomBooth implements Booth {
  private readonly watcher: PeopleWatcher;
  private readonly rivals: readonly number[];
  private readonly identifier: Identifier | null;
  private game: Game | null = null;
  private lastCount = 0;
  private readyToldAt = -Infinity;

  constructor(
    private readonly hud: Hud,
    view: Overlay,
    detector: Detector,
    private readonly room: Room,
    private readonly sound: Sound,
  ) {
    const others = room.state.players.filter((p) => p.id !== room.me);
    this.rivals = others.map((p) => p.id);
    this.identifier =
      others.length > 1 ? new Identifier(others.map(({ id, shirt }) => ({ id, looks: shirt ? shirtLooks(shirt) : [] }))) : null;
    this.watcher = new PeopleWatcher(hud.video, view, detector, {
      readLooks: this.identifier !== null,
      personOf: (track, now) => this.personOf(track.id, now),
      onDetect: (_, now) => this.identifier?.observe(this.watcher.clearLooks(now), now),
      onForget: (ids) => this.identifier?.forget(ids),
    });
  }

  /** ใช้แสดงผลที่เจ้าของห้องตัดสินกลับมา */
  attach(game: Game): void {
    this.game = game;
  }

  private player(id: number): PlayerView | undefined {
    return this.room.state.players.find((p) => p.id === id);
  }

  private get myHp(): number {
    return this.player(this.room.me)?.hp ?? 0;
  }

  private personOf(trackId: number, now: number): Person {
    const id = this.identifier ? this.identifier.who(trackId, now) : (this.rivals[0] ?? null);
    const player = id === null ? undefined : this.player(id);
    if (!player) return { id: -trackId, hp: 0, out: false, unsure: true, reviving: null };
    const out = player.hp <= 0;
    return { id: player.id, name: player.name, hp: player.hp, out, reviving: out ? 0 : null };
  }

  start(now: number): void {
    this.watcher.start(now);
  }

  stop(): void {}

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.watcher.update(now, delta, zoom, aiming);
    this.countDown(now);
  }

  private countDown(now: number): void {
    const { state, startsAt } = this.room;
    if (state.phase === 'loading') {
      // บอกซ้ำจนเจ้าของห้องรับรู้ เผื่อหลุดพอดี
      if (!this.player(this.room.me)?.ready && now - this.readyToldAt > CONFIG.room.beatMs) {
        this.readyToldAt = now;
        this.room.ready();
      }
      const waiting = state.players.filter((p) => p.online && !p.ready && p.id !== this.room.me);
      this.hud.setBanner('รอเพื่อน', waiting.length ? `${waiting.map((p) => p.name).join(', ')} กำลังเปิดกล้อง` : 'กำลังจะเริ่ม');
    } else if (state.phase === 'countdown') {
      const left = Math.max(1, Math.ceil((startsAt - now) / 1000));
      if (left !== this.lastCount) {
        this.sound.count(false);
        this.lastCount = left;
      }
      this.hud.setBanner(String(left), 'กระจายกันออกไป แล้วหันหน้าหากัน');
    } else if (state.phase === 'playing' && this.lastCount !== -1) {
      this.lastCount = -1;
      this.sound.count(true);
      this.hud.setBanner('');
      this.hud.say('เริ่ม!', 'good');
    }
  }

  // ---- ยิง ----

  hold(): string {
    if (!this.room.connected) return 'สัญญาณหลุด';
    if (this.room.state.phase !== 'playing') return this.room.state.phase === 'lobby' ? 'จบเกมแล้ว' : 'รอเริ่มก่อน';
    return this.myHp > 0 ? '' : 'คุณออกแล้ว';
  }

  reloaded(): void {
    this.room.reload();
  }

  aimedAt(now: number): 'head' | 'body' | null {
    return this.watcher.aimedAt(now);
  }

  shoot(now: number): ShotOutcome {
    const result = this.watcher.judge(now);
    const log = describeShot(result);
    if (result.hit) {
      this.room.fire(result.targetId, result.zone);
      return { text: '', tone: 'plain', log };
    }
    this.room.fire(null, 'body');
    const text =
      result.reason === 'unsure'
        ? 'เล็งไม่ชัด'
        : result.reason === 'already-out'
          ? `${this.player(result.targetId ?? 0)?.name ?? 'คนนี้'} ออกแล้ว`
          : 'พลาด';
    return { text, tone: 'plain', log };
  }

  /** ผลที่เจ้าของห้องตัดสินแล้ว */
  onEvent(event: MatchEvent): void {
    if (event.type === 'rejected') {
      this.game?.syncAmmo(event.ammo);
      return;
    }
    const { me } = this.room;
    const name = (id: number) => this.player(id)?.name ?? 'ผู้เล่น';
    const { by, target, zone, damage: amount, hp } = event;
    if (by === me) {
      const text = hp === 0 ? `เก็บ ${name(target)} ได้แล้ว` : zone === 'head' ? `โดนหัว ${name(target)}` : `โดน ${name(target)}`;
      const sound = hp === 0 ? 'knockOut' : zone === 'head' ? 'headHit' : 'bodyHit';
      this.game?.report({ text, tone: 'good', damage: { amount, zone }, sound, log: `เจ้าของห้องยืนยัน: ${name(target)} -${amount} เหลือ ${hp}` });
    } else if (target === me) {
      this.hud.hurt();
      this.sound.hurt();
      vibrate('hurt');
      this.hud.say(hp === 0 ? `${name(by)} เก็บคุณได้` : `โดน ${name(by)} ยิง`, 'bad');
    } else if (hp === 0) this.hud.say(`${name(by)} เก็บ ${name(target)} ได้`);
  }

  /** จบเกม โชว์ผลค้างไว้จนกลับห้องรอ */
  finish(): void {
    const { winner } = this.room.state;
    const won = winner === this.room.me;
    if (won) this.sound.victory();
    this.hud.setBanner(won ? 'คุณชนะ!' : winner ? `${this.player(winner)?.name ?? 'ผู้เล่น'} ชนะ` : 'จบเกม', 'กำลังกลับห้องรอ');
  }

  // ---- วาด ----

  draw(now: number, overlay: Overlay, debug: boolean): void {
    this.watcher.draw(now, overlay, debug);
    this.hud.setHealth(this.myHp, this.room.state.players.filter((p) => p.id !== this.room.me));
  }

  notice(now: number): string {
    if (!this.room.connected) return 'สัญญาณหลุด กำลังต่อใหม่';
    if (this.room.state.phase !== 'playing') return '';
    return this.myHp > 0 ? this.watcher.notice(now) : 'คุณออกแล้ว รอดูจนจบเกม';
  }

  debugLines(now: number): string[] {
    const lines = this.watcher.debugLines(now);
    if (!this.identifier) return lines;
    for (const { trackId } of this.watcher.seen(now)) {
      const scores = this.identifier.scores(trackId).map((s, i) => `${this.player(this.rivals[i]!)?.name ?? '-'} ${s.toFixed(2)}`);
      const who = this.identifier.who(trackId, now);
      lines.push(`คน ${trackId}: ${scores.join(' ')} = ${who === null ? 'ไม่แน่ใจ' : (this.player(who)?.name ?? '-')}`);
    }
    return lines.concat(`เกณฑ์ ${CONFIG.identity.minScore} ห่างคนที่สอง ${CONFIG.identity.minMargin}`);
  }
}
