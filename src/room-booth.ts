import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import type { Rect } from './core/geometry';
import type { MatchEvent, Phase, PlayerView } from './core/match';
import { focalLength } from './core/orientation';
import type { Sense } from './core/recognizer';
import type { AlignProblem } from './core/senses';
import type { Zone } from './core/shooting';
import { Spotter } from './core/spotter';
import type { Track } from './core/tracker';
import type { Sound } from './fx/audio';
import { vibrate } from './fx/haptics';
import type { Game } from './game';
import type { Room } from './net/room';
import { describeShot, PeopleWatcher, type Person } from './people-watcher';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';
import { SEATS } from './ui/pictures';
import { BodySense } from './vision/body-sense';
import type { Detector } from './vision/detector';

const ALIGN_HELP: Record<AlignProblem, string> = {
  silent: 'เซนเซอร์ยังไม่ส่งค่า ขยับเครื่องแล้วกดใหม่',
  tilted: 'ตั้งเครื่องขึ้น ให้กล้องมองตรงไปข้างหน้า',
  moving: 'ถือนิ่ง ๆ ก่อน แล้วกดใหม่',
};

/**
 * ห้องหลายเครื่อง: เครื่องนี้บอกว่าเล็งโดนใคร เจ้าของห้องตัดสินว่านับไหม
 * สองคน: คนในภาพคือคู่แข่ง สามคนขึ้นไป: ระบุจากเซนเซอร์ของทุกเครื่อง
 */
export class RoomBooth implements Booth {
  private readonly watcher: PeopleWatcher;
  private readonly rivals: readonly number[];
  private readonly spotter: Spotter | null;
  private readonly body = new BodySense();
  /** นัดที่ยิงแล้วแต่ยังไม่รู้ว่าโดนใคร รอหลักฐานอยู่ */
  private waiting: { shot: number; trackId: number; zone: Zone; until: number }[] = [];
  private shots = 0;
  private guideId: number | null = null;
  private game: Game | null = null;
  private lastCount = 0;
  private readyToldAt = -Infinity;
  private senseToldAt = -Infinity;

  constructor(
    private readonly hud: Hud,
    view: Overlay,
    detector: Detector,
    private readonly room: Room,
    private readonly sound: Sound,
  ) {
    this.rivals = room.state.players.filter((p) => p.id !== room.me).map((p) => p.id);
    this.spotter = this.rivals.length > 1 ? new Spotter(this.rivals) : null;
    this.watcher = new PeopleWatcher(hud.video, view, detector, {
      personOf: (track, now) => this.personOf(track.id, now),
      onDetect: (tracks, capturedAt, region) => this.look(tracks, capturedAt, region),
      onForget: (ids) => this.spotter?.forget(ids),
      gazeAt: (time) => this.body.heading.gaze(time),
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

  private get phase(): Phase {
    return this.room.state.phase;
  }

  private whoIs(trackId: number, now: number): PlayerView | undefined {
    const id = this.spotter ? this.spotter.verdict(trackId, now).id : (this.rivals[0] ?? null);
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
    this.body.start();
  }

  stop(): void {
    this.body.stop();
  }

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.watcher.update(now, delta, zoom, aiming);
    this.guide(now);
    this.tellSense(now);
    this.settleShots(now);
  }

  // ---- ขั้นตอนก่อนเริ่ม ----

  private guide(now: number): void {
    const { state, startsAt } = this.room;
    if (state.phase === 'loading') {
      this.tellReady(now);
      const names = this.unready();
      this.hud.setBanner('รอเพื่อน', names ? `${names} กำลังเปิดกล้อง` : 'กำลังจะเริ่ม');
    } else if (state.phase === 'aligning') {
      if (this.body.heading.aligned) this.tellReady(now);
      const names = this.unready();
      if (this.body.heading.aligned) this.hud.setBanner('ตั้งทิศแล้ว', names ? `ถือค้างไว้ก่อน รอ ${names}` : 'กำลังจะเริ่ม');
      else this.hud.setBanner('เอาเครื่องมาชิดกัน', 'ทุกคนหันกล้องไปทางเดียวกัน ถือนิ่ง แล้วกดตั้งทิศ');
    } else if (state.phase === 'countdown') {
      const left = Math.max(1, Math.ceil((startsAt - now) / 1000));
      if (left !== this.lastCount) {
        this.sound.count(false);
        this.lastCount = left;
      }
      this.hud.setBanner(String(left), 'กระจายกันออกไป แล้วหันหน้าหากัน');
    } else if (state.phase === 'playing') {
      if (this.lastCount !== -1) {
        this.lastCount = -1;
        this.sound.count(true);
        this.hud.say('เริ่ม!', 'good');
      }
      if (this.pressAligns()) this.hud.setBanner(`ยืนข้าง ${this.guideFriend()?.name ?? 'เพื่อน'}`, 'ทิศหายไป หันกล้องไปทางเดียวกับเขา แล้วกดตั้งทิศ');
      else this.hud.setBanner('');
    }
    this.hud.setFireLabel(!this.pressAligns() ? 'ยิง' : this.body.heading.aligned ? 'ตั้งใหม่' : 'ตั้งทิศ');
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

  /** ปุ่มยิงเป็นปุ่มตั้งทิศ: ก่อนเริ่ม และเมื่อทิศหายกลางเกม เช่น โหลดหน้าใหม่ */
  private pressAligns(): boolean {
    if (!this.spotter || this.phase === 'lobby' || this.phase === 'loading') return false;
    return this.phase === 'aligning' || (!this.body.heading.aligned && this.myHp > 0);
  }

  /** เพื่อนที่ใช้เทียบทิศเมื่อเกมเริ่มไปแล้ว เลือกแล้วไม่เปลี่ยน เพราะผู้เล่นเดินไปยืนข้างเขา */
  private guideFriend(): PlayerView | undefined {
    const usable = (id: number) => this.spotter!.hasAligned(id) && this.player(id)?.online;
    if (this.guideId === null || !usable(this.guideId)) this.guideId = this.rivals.find(usable) ?? null;
    return this.guideId === null ? undefined : this.player(this.guideId);
  }

  press(now: number): boolean {
    if (!this.spotter || !this.pressAligns()) return false;
    const friend = this.phase === 'aligning' ? undefined : this.guideFriend();
    const yaw = friend ? this.spotter.yawOf(friend.id, now) : 0;
    if (friend && yaw === null) {
      this.hud.say(`ให้ ${friend.name} ยกเครื่องขึ้นก่อน`, 'bad');
      return true;
    }
    const problem = this.body.heading.align(now, yaw ?? 0);
    if (problem) this.hud.say(ALIGN_HELP[problem], 'bad');
    else {
      this.guideId = null;
      this.sound.count(false);
      vibrate('reloaded');
      if (this.phase !== 'aligning') this.hud.say('ตั้งทิศแล้ว', 'good');
    }
    return true;
  }

  // ---- เซนเซอร์ ----

  private look(tracks: readonly Track[], capturedAt: number, region: Rect): void {
    if (!this.spotter) return;
    const { videoWidth: width, videoHeight: height } = this.hud.video;
    this.spotter.see(
      tracks,
      {
        yaw: this.body.heading.at(capturedAt - CONFIG.recognition.cameraLagMs),
        focalPx: focalLength({ width, height }, CONFIG.camera.longSideFov),
        centreX: width / 2,
        width: region.width,
      },
      capturedAt,
    );
  }

  private tellSense(now: number): void {
    if (!this.spotter || now - this.senseToldAt < CONFIG.room.senseMs) return;
    if (this.phase !== 'countdown' && this.phase !== 'playing') return;
    this.senseToldAt = now;
    this.room.tellSense(this.spotter.report(this.body.heading.at(now), this.body.steps.read(now), now));
  }

  onSense(id: number, sense: Sense): void {
    this.spotter?.hear(id, sense, performance.now());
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
    if (result.reason === 'unsure' && result.zone) {
      // ยังไม่รู้ว่าใคร ดูต่ออีกครู่เดียว หลักฐานหลังยิงก็ใช้ได้
      this.waiting.push({ shot, trackId: -result.targetId!, zone: result.zone, until: now + CONFIG.room.claimWaitMs });
      return { text: '', tone: 'plain', log };
    }
    const text = result.reason === 'already-out' ? `${this.player(result.targetId ?? 0)?.name ?? 'คนนี้'} ออกแล้ว` : 'พลาด';
    return { text, tone: 'plain', log };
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
    return this.pressAligns() ? '' : this.watcher.notice(now);
  }

  debugLines(now: number): string[] {
    const lines = this.watcher.debugLines(now);
    if (!this.spotter) return lines;
    const degrees = (x: number | null) => (x === null ? '-' : `${Math.round((x * 180) / Math.PI)}°`);
    const yaws = this.rivals.map((id) => `${this.player(id)?.name ?? '-'} ${degrees(this.spotter!.yawOf(id, now))}`);
    lines.push(`ทิศ เรา ${degrees(this.body.heading.at(now))} ${yaws.join(' ')} เดิน ${this.body.steps.read(now)?.toFixed(1) ?? '-'}`);
    for (const { trackId } of this.watcher.seen(now)) {
      const { id, odds } = this.spotter.verdict(trackId, now);
      const shares = odds.map((o, i) => `${this.player(this.rivals[i]!)?.name ?? '-'} ${Math.round(o * 100)}%`);
      lines.push(`คน ${trackId}: ${shares.join(' ')} = ${id === null ? 'ไม่แน่ใจ' : (this.player(id)?.name ?? '-')}`);
    }
    return lines.concat(`เกณฑ์มั่นใจ ${CONFIG.recognition.sure * 100}%`);
  }
}
