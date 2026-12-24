import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import type { Rect } from './core/geometry';
import type { GunSpec } from './core/guns';
import type { MatchEvent, Phase, PlayerView } from './core/match';
import { focalLength } from './core/orientation';
import type { Sense } from './core/recognizer';
import type { ShotResult, Zone } from './core/shooting';
import { Spotter } from './core/spotter';
import type { Track } from './core/tracker';
import type { Sound } from './fx/audio';
import { vibrate } from './fx/haptics';
import type { Game } from './game';
import type { Room } from './net/room';
import { describeShot, isMiss, PeopleWatcher, SecondLook, type Person } from './people-watcher';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';
import { SEATS } from './ui/pictures';
import type { BodySense } from './vision/body-sense';
import type { Detector } from './vision/detector';

/**
 * ห้องหลายเครื่อง: เครื่องนี้บอกว่าเล็งโดนใคร เจ้าของห้องตัดสินว่านับไหม
 * รู้ว่าใครเป็นใครจากการเทียบภาพในกล้องกับเซนเซอร์ของทุกเครื่อง คนนอกจึงไม่นับ
 */
export class RoomBooth implements Booth {
  private readonly watcher: PeopleWatcher;
  private readonly rivals: readonly number[];
  private readonly spotter: Spotter;
  /** นัดที่ยังไม่เห็นใครตรงเป้า */
  private readonly late: SecondLook;
  /** นัดที่ยิงแล้วแต่ยังไม่รู้ว่าโดนใคร รอหลักฐานอยู่ */
  private waiting: { shot: number; trackId: number; zone: Zone; until: number }[] = [];
  private shots = 0;
  private game: Game | null = null;
  private lastCount = 0;
  private readyToldAt = -Infinity;
  private senseToldAt = -Infinity;

  constructor(
    private readonly hud: Hud,
    view: Overlay,
    detector: Detector,
    private readonly room: Room,
    private readonly body: BodySense,
    private readonly sound: Sound,
    gun: GunSpec,
  ) {
    this.rivals = room.state.players.filter((p) => p.id !== room.me).map((p) => p.id);
    this.spotter = new Spotter(this.rivals, body.shifts);
    this.watcher = new PeopleWatcher(hud.video, view, detector, {
      gun,
      personOf: (track, now) => this.personOf(track.id, now),
      onDetect: (tracks, capturedAt, region) => this.look(tracks, capturedAt, region),
      onForget: (ids) => this.spotter.forget(ids),
      gazeAt: (time) => this.body.heading.gaze(time),
    });
    this.late = new SecondLook(this.watcher);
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

  private get phase(): Phase {
    return this.room.state.phase;
  }

  private whoIs(trackId: number, now: number): PlayerView | undefined {
    const id = this.spotter.verdict(trackId, now).id;
    return id === null ? undefined : this.player(id);
  }

  private personOf(trackId: number, now: number): Person {
    const player = this.whoIs(trackId, now);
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
    this.guide(now);
    this.tellSense(now);
    this.late.update(now);
    this.settleShots(now);
  }

  // ---- ขั้นตอนก่อนเริ่ม ----

  private guide(now: number): void {
    const { state, startsAt } = this.room;
    if (state.phase === 'loading') {
      this.tellReady(now);
      const names = this.unready();
      this.hud.setBanner('รอเพื่อน', names ? `${names} กำลังเปิดกล้อง` : 'กำลังจะเริ่ม');
    } else if (state.phase === 'countdown') {
      const left = Math.max(1, Math.ceil((startsAt - now) / 1000));
      if (left !== this.lastCount) {
        this.sound.count(false);
        this.lastCount = left;
      }
      this.hud.setBanner(String(left), 'กระจายกันออกไป แล้วหันกล้องหากัน');
    } else if (state.phase === 'playing') {
      if (this.lastCount !== -1) {
        this.lastCount = -1;
        this.sound.count(true);
        this.hud.say('เริ่ม!', 'good');
      }
      this.hud.setBanner('');
    }
  }

  /** บอกซ้ำจนเจ้าของห้องรับรู้ เผื่อหลุดพอดี */
  private tellReady(now: number): void {
    if (this.player(this.room.me)?.ready || now - this.readyToldAt <= CONFIG.room.beatMs / 2) return;
    this.readyToldAt = now;
    this.room.ready(this.phase);
  }

  private unready(): string {
    return this.room.state.players.filter((p) => p.online && !p.ready && p.id !== this.room.me).map((p) => p.name).join(', ');
  }

  // ---- เซนเซอร์ ----

  private look(tracks: readonly Track[], capturedAt: number, region: Rect): void {
    const { videoWidth: width, videoHeight: height } = this.hud.video;
    this.spotter.see(
      tracks,
      {
        yaw: this.body.heading.gaze(capturedAt - CONFIG.recognition.cameraLagMs)?.yaw ?? null,
        north: this.body.heading.north,
        zero: this.body.heading.zero,
        focalPx: focalLength({ width, height }, CONFIG.camera.longSideFov),
        centreX: width / 2,
        left: region.x,
        right: region.x + region.width,
      },
      capturedAt,
    );
  }

  private tellSense(now: number): void {
    if (now - this.senseToldAt < CONFIG.room.senseMs) return;
    if (this.phase !== 'countdown' && this.phase !== 'playing') return;
    this.senseToldAt = now;
    this.room.tellSense(this.spotter.report(this.body.heading.gaze(now)?.yaw ?? null, this.body.heading, this.body.steps.read(now), now));
  }

  onSense(id: number, sense: Sense): void {
    this.spotter.hear(id, sense, performance.now());
  }

  // ---- ยิง ----

  hold(): string {
    if (!this.room.connected) return 'สัญญาณหลุด';
    if (this.phase !== 'playing') return this.phase === 'lobby' ? 'จบเกมแล้ว' : 'รอเริ่มก่อน';
    return this.myHp > 0 ? '' : 'คุณออกแล้ว';
  }

  reloaded(): void {
    this.room.reload();
  }

  aimedAt(now: number): Zone | null {
    return this.watcher.aimedAt(now);
  }

  shoot(now: number): ShotOutcome {
    const result = this.watcher.judge(now);
    const log = describeShot(result);
    const shot = ++this.shots;
    if (result.hit) {
      this.room.fire(shot, result.targetId, result.zone);
      return { text: '', tone: 'plain', log };
    }
    this.room.fire(shot, null, 'body');
    if (isMiss(result)) this.late.add(now, (later) => this.settle(shot, later));
    else this.settle(shot, result);
    return { text: '', tone: 'plain', log };
  }

  /** นัดที่บอกเจ้าของห้องไปแล้วว่ายังไม่รู้ผล */
  private settle(shot: number, result: ShotResult): void {
    if (result.hit) this.room.claim(shot, result.targetId, result.zone);
    else if (result.reason === 'unsure' && result.zone) {
      // ยังไม่รู้ว่าใคร ดูต่ออีกครู่เดียว หลักฐานหลังยิงก็ใช้ได้
      this.waiting.push({ shot, trackId: -result.targetId!, zone: result.zone, until: performance.now() + CONFIG.room.claimWaitMs });
    } else this.hud.say(result.reason === 'already-out' ? `${this.player(result.targetId ?? 0)?.name ?? 'คนนี้'} ออกแล้ว` : 'พลาด');
  }

  /** นัดที่ค้างอยู่: รู้ตัวแล้วแจ้งเจ้าของห้อง หมดเวลาก็ไม่ลดเลือดใคร */
  private settleShots(now: number): void {
    this.waiting = this.waiting.filter(({ shot, trackId, zone, until }) => {
      const player = this.whoIs(trackId, now);
      if (player && player.hp > 0) this.room.claim(shot, player.id, zone);
      else if (player) this.hud.say(`${player.name} ออกแล้ว`);
      else if (now < until) return true;
      else this.hud.say('เล็งไม่ชัด');
      return false;
    });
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
    const squad = this.room.state.players.map(({ id, name, hp, online }, i) => ({ id, name, hp, online, color: SEATS[i % SEATS.length]!.color }));
    this.hud.setHealth(this.myHp, squad.filter((p) => p.id !== this.room.me));
  }

  notice(now: number): string {
    if (!this.room.connected) return 'สัญญาณหลุด กำลังต่อใหม่';
    if (this.phase !== 'playing') return '';
    if (this.myHp <= 0) return 'คุณออกแล้ว รอดูจนจบเกม';
    return this.watcher.notice(now) || (this.spotter.oriented ? '' : 'หันกล้องหาเพื่อน เกมกำลังหาทิศ');
  }

  status(now: number): string {
    return this.watcher.status(now);
  }

  debugLines(now: number): string[] {
    const lines = this.watcher.debugLines(now);
    const degrees = (x: number | null) => (x === null ? '-' : `${Math.round((x * 180) / Math.PI)}°`);
    const yaws = this.rivals.map((id) => {
      const known = this.spotter.yawOf(id, now);
      return `${this.player(id)?.name ?? '-'} ${degrees(known?.yaw ?? null)} แน่ ${Math.round((known?.sure ?? 0) * 100)}%`;
    });
    const { heading, steps } = this.body;
    lines.push(`ทิศ เรา ${degrees(heading.gaze(now)?.yaw ?? null)} ${yaws.join(' ')} เข็มทิศ ${degrees(heading.north)} เดิน ${steps.read(now)?.toFixed(1) ?? '-'}`);
    for (const { trackId } of this.watcher.seen(now)) {
      const { id, odds } = this.spotter.verdict(trackId, now);
      const shares = odds.map((o, i) => `${this.player(this.rivals[i]!)?.name ?? '-'} ${Math.round(o * 100)}%`);
      lines.push(`คน ${trackId}: ${shares.join(' ')} = ${id === null ? 'ไม่แน่ใจ' : (this.player(id)?.name ?? '-')}`);
    }
    return lines.concat(`เกณฑ์มั่นใจ ${CONFIG.recognition.sure * 100}%`);
  }
}
