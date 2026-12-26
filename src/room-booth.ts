import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import { turnBetween } from './core/geometry';
import { GUNS, type GunId } from './core/guns';
import type { MatchEvent, Phase, PlayerView } from './core/match';
import { OpenShots } from './core/open-shots';
import { focalLength } from './core/orientation';
import type { Sense } from './core/recognizer';
import { byScore, sideOf, type Mode } from './core/rules';
import type { ShotResult, Zone } from './core/shooting';
import { SKILLS } from './core/skills';
import { Spotter, type Eye } from './core/spotter';
import type { FirstAid } from './first-aid';
import type { Sound } from './fx/audio';
import { vibrate } from './fx/haptics';
import type { Game } from './game';
import type { Room } from './net/room';
import { describeShot, isFaint, isMiss, PeopleWatcher, SecondLook, type Person } from './people-watcher';
import type { Hud } from './ui/hud';
import type { Overlay } from './ui/overlay';
import { SEATS, TEAMS } from './ui/pictures';
import { verdict } from './ui/results';
import type { BodySense } from './vision/body-sense';
import type { Detector } from './vision/detector';

/**
 * ห้องหลายเครื่อง: เครื่องนี้บอกว่าเล็งโดนใคร เจ้าของห้องตัดสินว่านับไหม
 * รู้ว่าใครเป็นใครจากการเทียบภาพในกล้องกับเซนเซอร์ของทุกเครื่อง คนนอกจึงไม่นับ
 */
export class RoomBooth implements Booth {
  readonly watches = true;
  private readonly watcher: PeopleWatcher;
  /** ทุกคนนอกจากเรา รวมเพื่อนร่วมทีม เพราะต้องแยกให้ออกว่าใครเป็นใคร */
  private readonly others: readonly number[];
  private readonly spotter: Spotter;
  /** นัดที่ยังไม่เห็นใครตรงเป้า */
  private readonly late: SecondLook;
  /** นัดที่ยิงแล้วแต่ยังไม่รู้ว่าโดนใคร รอหลักฐานอยู่ */
  private readonly waiting = new OpenShots();
  private shots = 0;
  private game: Game | null = null;
  private lastCount = 0;
  private readyToldAt = -Infinity;
  private lastSecond = 0;
  private alive = true;
  /** คนที่เก็บเราล่าสุด */
  private beatenBy = '';
  /** โดนยิงมาจากทางไหน นับจากศูนย์ของเครื่องเรา */
  private threats: { from: number; at: number; bearing: number }[] = [];
  private senseToldAt = -Infinity;
  /** ปืนที่ถืออยู่ ระหว่างไต่ปืนเปลี่ยนตามที่เจ้าของห้องบอก */
  private holding: GunId;
  private wanted: number | null = null;
  private charged = false;

  constructor(
    private readonly hud: Hud,
    view: Overlay,
    detector: Detector,
    private readonly room: Room,
    private readonly body: BodySense,
    private readonly sound: Sound,
    gun: GunId,
    private readonly aid: FirstAid,
  ) {
    this.holding = gun;
    this.others = room.state.players.filter((p) => p.id !== room.me).map((p) => p.id);
    this.spotter = new Spotter(this.others, body.shifts, room.me);
    this.watcher = new PeopleWatcher(hud.video, view, detector, {
      gun: GUNS[gun],
      lookEveryMs: CONFIG.scan.lookEveryMs,
      personOf: (track, now) => this.personOf(track.id, now),
      onFind: (tracker, at, region) => this.spotter.see(tracker, this.eyeAt(at), { centreX: hud.video.videoWidth / 2, left: region.x, right: region.x + region.width }, at),
      onStudy: (tracker, at, studied) => this.spotter.study(tracker, studied, this.eyeAt(at), at),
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

  private get mode(): Mode {
    return this.room.state.rules.mode;
  }

  /** สกิลของคนนี้เหลืออีกกี่ส่วน 0 คือไม่ได้ใช้อยู่ */
  private powered(player: PlayerView | undefined, now: number): number {
    return player ? Math.max(0, this.room.stateAt + player.skillInMs - now) / SKILLS[player.skill].ms : 0;
  }

  /** แต้มที่โชว์ ไต่ปืนโชว์ว่าถึงกระบอกไหน */
  private pointsOf(player: PlayerView): string {
    const { points } = player.score;
    const { ladder } = CONFIG.room;
    return this.mode === 'ladder' ? `${Math.min(points + 1, ladder.length)}/${ladder.length}` : String(points);
  }

  private get timed(): boolean {
    return this.room.state.rules.minutes > 0;
  }

  private ally(player: PlayerView): boolean {
    const me = this.player(this.room.me);
    return me !== undefined && player.id !== me.id && sideOf(player, this.room.state.rules) === sideOf(me, this.room.state.rules);
  }

  private safe(player: PlayerView | undefined, now: number): boolean {
    return player !== undefined && now < this.room.stateAt + player.safeInMs;
  }

  /** ยิงคนนี้ไม่เข้าเพราะอะไร ว่างคือยิงเข้า */
  private shielded(player: PlayerView, now: number): string {
    if (this.ally(player)) return 'ทีมเรา';
    if (player.hp <= 0) return this.timed ? 'รอเกิด' : 'ออก';
    return this.safe(player, now) ? 'กันยิง' : '';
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
    if (!player) return { id: -trackId, hp: 0, out: false, unsure: true, outsider: this.spotter.outsider(trackId, now), reviving: null };
    const note = this.shielded(player, now);
    const power = !note && this.powered(player, now) > 0 ? player.skill : undefined;
    const wanted = player.id === this.room.state.wanted;
    return {
      id: player.id, name: wanted ? `${player.name} มีค่าหัว` : player.name, hp: player.hp, out: note !== '', reviving: player.hp <= 0 ? 0 : null, power,
      // เปิดโล่อยู่ยังยิงได้ ให้เจ้าของห้องตัดสิน ทั้งสองฝั่งจะได้เห็นว่ากระสุนชนโล่
      note: note || (power === 'shield' ? 'โล่' : undefined),
    };
  }

  start(now: number): void {
    this.watcher.start(now);
    this.aid.start();
  }

  stop(): void {
    this.aid.stop();
  }

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.watcher.update(now, delta, zoom, aiming);
    this.guide(now);
    this.tellSense(now);
    this.late.update(now);
    this.settleShots(now);
    this.watchSelf();
    this.watchRules(now);
    this.aid.update(now, this.phase === 'playing' && this.myHp > 0 && (this.player(this.room.me)?.kit ?? false));
  }

  // ---- จังหวะเกม ----

  private guide(now: number): void {
    const { state, stateAt } = this.room;
    if (state.phase === 'loading') {
      this.tellReady(now);
      const names = this.unready();
      this.hud.setBanner('รอเพื่อน', names ? `${names} กำลังเปิดกล้อง` : 'กำลังจะเริ่ม');
    } else if (state.phase === 'countdown') {
      const left = Math.max(1, Math.ceil((stateAt + state.startsInMs - now) / 1000));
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
      const me = this.player(this.room.me);
      if (me && me.hp <= 0 && this.timed) {
        const wait = Math.max(1, Math.ceil((stateAt + me.backInMs - now) / 1000));
        this.hud.setBanner(String(wait), `${this.beatenBy ? `${this.beatenBy} เก็บคุณ ` : ''}กำลังเกิดใหม่`);
      } else this.hud.setBanner('');
      this.showClock(now);
    }
  }

  private showClock(now: number): void {
    const { state, stateAt, me } = this.room;
    const mine = this.player(me);
    if (!this.timed || !mine) return;
    const seconds = Math.max(0, Math.ceil((stateAt + state.endsInMs - now) / 1000));
    if (seconds !== this.lastSecond && seconds <= 5 && seconds > 0) this.sound.count(false);
    this.lastSecond = seconds;
    const best = state.players.filter((p) => p.id !== me).sort(byScore)[0];
    this.hud.setClock({
      left: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      urgent: seconds <= 10,
      ours: state.rules.teams ? ['ทีมคุณ', String(state.teamKills[mine.team])] : ['คุณ', this.pointsOf(mine)],
      theirs: state.rules.teams ? [TEAMS[mine.team === 0 ? 1 : 0].name, String(state.teamKills[mine.team === 0 ? 1 : 0])] : [best?.name ?? '-', best ? this.pointsOf(best) : '0'],
    });
  }

  /** เจ้าของห้องให้เกิดใหม่แล้ว */
  private watchSelf(): void {
    if (this.phase !== 'playing') return;
    const alive = this.myHp > 0;
    if (alive && !this.alive) {
      this.game?.refill();
      this.sound.back();
      vibrate('back');
      this.threats = [];
      this.hud.say('กลับมาแล้ว กันยิงอยู่ครู่เดียว', 'good');
    }
    this.alive = alive;
  }

  /** ปืน ค่าหัว และเกจสกิล เปลี่ยนตามที่เจ้าของห้องบอก */
  private watchRules(now: number): void {
    const me = this.player(this.room.me);
    if (this.phase !== 'playing' || !me) return;
    if (me.gun !== this.holding) {
      this.holding = me.gun;
      this.watcher.setGun(GUNS[me.gun]);
      this.game?.setGun(me.gun);
      this.hud.say(`กระบอกที่ ${this.pointsOf(me).replace('/', ' จาก ')}: ${GUNS[me.gun].name}`, 'good');
    }
    const { wanted } = this.room.state;
    if (wanted !== this.wanted) {
      this.wanted = wanted;
      if (wanted === me.id) this.hud.say('คุณมีค่าหัวแล้ว ระวังโดนล่า', 'bad');
      else if (wanted !== null) this.hud.say(`${this.player(wanted)?.name ?? 'ผู้เล่น'} มีค่าหัว เก็บได้ ${CONFIG.room.bountyPoints} แต้ม`);
    }
    const charged = me.charge >= 1;
    if (charged && !this.charged) {
      this.sound.charged();
      this.hud.say(`${SKILLS[me.skill].name}พร้อมใช้`, 'good');
    }
    this.charged = charged;
    this.hud.setSkill({ id: me.skill, charge: me.charge, active: this.powered(me, now) });
  }

  cast(): void {
    const me = this.player(this.room.me);
    const hold = this.hold();
    if (hold) this.hud.say(hold);
    else if (me && this.powered(me, performance.now()) > 0) this.hud.say('กำลังใช้อยู่');
    else if (me && me.charge < 1) this.hud.say('เกจยังไม่เต็ม ยิงโดนเพื่อเติม');
    else this.room.cast();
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

  /** กล้องของเราตอนถ่ายเฟรมนั้น */
  private eyeAt(capturedAt: number): Eye {
    const { videoWidth: width, videoHeight: height } = this.hud.video;
    const { heading } = this.body;
    return {
      yaw: heading.gaze(capturedAt - CONFIG.recognition.cameraLagMs)?.yaw ?? null,
      north: heading.north,
      zero: heading.zero,
      focalPx: focalLength({ width, height }, CONFIG.camera.longSideFov),
    };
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
    return this.myHp > 0 ? '' : this.timed ? 'รอเกิดใหม่ก่อน' : 'คุณออกแล้ว';
  }

  reloaded(): void {
    this.room.reload();
  }

  aimedAt(now: number): Zone | null {
    return this.aid.aimed() ? 'body' : this.watcher.aimedAt(now);
  }

  shoot(now: number): ShotOutcome {
    const shot = ++this.shots;
    if (this.aid.aimed()) {
      this.aid.take(now);
      this.room.fire(shot, null, 'body');
      this.room.heal();
      return { text: '', tone: 'plain', log: 'โดน: กล่องยา' };
    }
    const result = this.watcher.judge(now);
    const log = describeShot(result);
    if (result.hit && result.clear) {
      this.room.fire(shot, result.targetId, result.zone);
      return { text: '', tone: 'plain', felt: result.zone, log };
    }
    this.room.fire(shot, null, 'body');
    if (isMiss(result) || isFaint(result)) this.late.add(now, (later) => this.settle(shot, later, now));
    else this.settle(shot, result, now);
    return { text: '', tone: 'plain', log };
  }

  /** นัดที่บอกเจ้าของห้องไปแล้วว่ายังไม่รู้ผล */
  private settle(shot: number, result: ShotResult, firedAt: number): void {
    if (result.hit) this.room.claim(shot, result.targetId, result.zone);
    else if (result.reason === 'unsure' && result.zone) {
      this.waiting.add({ shot, trackId: -result.targetId!, zone: result.zone, firedAt }, performance.now(), this.watcher.gapMs);
    } else {
      const player = result.reason === 'already-out' ? this.player(result.targetId ?? 0) : undefined;
      this.hud.say(player ? this.refusal(player) : 'พลาด');
    }
  }

  /** ยิงโดนคนที่ยิงไม่เข้า */
  private refusal(player: PlayerView): string {
    if (this.ally(player)) return `${player.name} ทีมเดียวกัน`;
    if (player.hp <= 0) return this.timed ? `${player.name} รอเกิดอยู่` : `${player.name} ออกแล้ว`;
    return `${player.name} กันยิงอยู่`;
  }

  /** นัดที่ค้างอยู่: รู้ผลแล้วแจ้งเจ้าของห้อง */
  private settleShots(now: number): void {
    const naming = {
      sure: (trackId: number) => this.whoIs(trackId, now)?.id ?? null,
      likely: (trackId: number) => this.spotter.likely(trackId, now),
    };
    for (const { shot, zone, who } of this.waiting.close(now, naming)) {
      const player = who === null ? undefined : this.player(who);
      if (!player) this.hud.say('เล็งไม่ชัด');
      else if (this.shielded(player, now)) this.hud.say(this.refusal(player));
      else this.room.claim(shot, player.id, zone);
    }
  }

  /** ผลที่เจ้าของห้องตัดสินแล้ว */
  onEvent(event: MatchEvent): void {
    if (event.type === 'rejected') {
      this.game?.syncAmmo(event.ammo);
      return;
    }
    if (event.type === 'healed') {
      this.sound.heal();
      vibrate('healed');
      this.hud.say(`เลือด +${event.amount}`, 'good');
      return;
    }
    const { me } = this.room;
    const name = (id: number) => this.player(id)?.name ?? 'ผู้เล่น';
    if (event.type === 'skill') {
      const { name: skill, about } = SKILLS[event.skill];
      const mine = event.by === me;
      this.sound.skill(event.skill, mine);
      if (mine) vibrate('skill');
      this.hud.say(mine ? about : `${name(event.by)} ใช้${skill}`, mine ? 'good' : 'plain');
      return;
    }
    if (event.type === 'blocked') {
      if (event.by !== me && event.target !== me) return;
      this.sound.blocked();
      this.hud.say(event.by === me ? `ติดโล่ของ ${name(event.target)}` : `โล่กันนัดของ ${name(event.by)}`, event.by === me ? 'plain' : 'good');
      return;
    }
    const { by, target, zone, damage: amount, hp, agoMs, points } = event;
    if (by === me) {
      const text = hp === 0 ? `เก็บ ${name(target)} ได้แล้ว${points > 1 ? ` ได้ค่าหัว ${points} แต้ม` : ''}` : zone === 'head' ? `โดนหัว ${name(target)}` : `โดน ${name(target)}`;
      const sound = hp === 0 ? 'knockOut' : zone === 'head' ? 'headHit' : 'bodyHit';
      this.game?.report({ text, tone: 'good', damage: { amount, zone }, sound, log: `เจ้าของห้องยืนยัน: ${name(target)} -${amount} เหลือ ${hp}` });
    } else if (target === me) {
      if (hp === 0) this.beatenBy = name(by);
      this.markThreat(by, agoMs);
      this.hud.hurt();
      this.sound.hurt();
      vibrate('hurt');
      this.hud.say(hp === 0 ? `${name(by)} เก็บคุณได้` : `โดน ${name(by)} ยิง`, 'bad');
    } else if (hp === 0) this.hud.say(`${name(by)} เก็บ ${name(target)} ได้`);
  }

  /** คนเดิมยิงซ้ำ ใช้ทิศล่าสุด */
  private markThreat(from: number, agoMs: number): void {
    const now = performance.now();
    const bearing = this.spotter.attackerAt(from, now - agoMs - CONFIG.recognition.travelMs, now);
    if (bearing === null) return;
    this.threats = [...this.threats.filter((t) => t.from !== from), { from, at: now, bearing }];
  }

  /** จบเกม โชว์ผลค้างไว้จนเปลี่ยนหน้า */
  finish(): void {
    const { state, me } = this.room;
    if (state.winners?.includes(me)) this.sound.victory();
    this.hud.setBanner(verdict(state, me), state.winners ? 'กำลังสรุปผล' : 'กำลังกลับห้องรอ');
  }

  // ---- วาด ----

  draw(now: number, overlay: Overlay, debug: boolean): void {
    // แบบจับเวลามีนาฬิกาอยู่กลางจอด้านบน
    overlay.headroom = this.timed ? 98 : 40;
    const named = this.watcher.draw(now, overlay, debug);
    if (this.phase === 'playing') {
      this.aid.draw(now, overlay, this.watcher.focalPx);
      this.drawRadar(now, overlay, named);
      this.drawThreats(now, overlay);
    }
  }

  show(now: number): void {
    const { players, rules } = this.room.state;
    const squad = players.map((p, i) => ({
      id: p.id, name: p.name, hp: p.hp, online: p.online, ally: this.ally(p),
      color: SEATS[rules.teams ? TEAMS[p.team].seat : i % SEATS.length]!.color,
      points: this.timed ? this.pointsOf(p) : '',
      wanted: p.id === this.room.state.wanted,
      returning: p.backInMs > 0,
    }));
    const { me, state } = this.room;
    const mine = this.player(me);
    const guard = this.myHp <= 0 ? '' : this.safe(mine, now) ? 'กันยิงอยู่' : mine?.skill === 'shield' && this.powered(mine, now) > 0 ? 'โล่กันอยู่' : '';
    this.hud.setHealth(this.myHp, squad.filter((p) => p.id !== me), guard, state.wanted === me);
  }

  /** คนที่เรดาร์ต้องหา */
  private get prey(): PlayerView[] {
    return this.room.state.players.filter((p) => p.id !== this.room.me && p.hp > 0 && !this.ally(p));
  }

  private radarOn(now: number): boolean {
    const me = this.player(this.room.me);
    return me?.skill === 'radar' && me.hp > 0 && this.powered(me, now) > 0;
  }

  private drawRadar(now: number, overlay: Overlay, named: ReadonlySet<number>): void {
    const yaw = this.body.heading.gaze(now)?.yaw;
    if (yaw === undefined || !this.radarOn(now)) return;
    for (const { id, name } of this.prey) {
      // เห็นตัวพร้อมป้ายชื่ออยู่แล้ว
      if (named.has(id)) continue;
      const bearing = this.spotter.whereIs(id, now);
      if (bearing !== null) overlay.blip(turnBetween(bearing, yaw), this.watcher.focalPx, name, id === this.room.state.wanted);
    }
  }

  private drawThreats(now: number, overlay: Overlay): void {
    const { threatMs } = CONFIG.fx;
    this.threats = this.threats.filter((t) => now - t.at < threatMs);
    const yaw = this.body.heading.gaze(now)?.yaw;
    if (yaw === undefined) return;
    // หันกล้องแล้วแถบหมุนตาม จนคนยิงมาอยู่ข้างหน้า
    for (const { at, bearing } of this.threats) overlay.threat(turnBetween(bearing, yaw), Math.min(1, 2.5 * (1 - (now - at) / threatMs)));
  }

  notice(now: number): string {
    if (!this.room.connected) return 'สัญญาณหลุด กำลังต่อใหม่';
    if (this.phase !== 'playing') return '';
    if (this.myHp <= 0) return this.timed ? '' : 'คุณออกแล้ว รอดูจนจบเกม';
    if (this.radarOn(now)) {
      const lost = this.prey.filter((p) => this.spotter.whereIs(p.id, now) === null);
      if (lost.length > 0) return `เรดาร์ยังไม่รู้ทิศ ${lost.map((p) => p.name).join(', ')}`;
    }
    return this.watcher.notice(now) || (this.spotter.oriented ? '' : 'หันกล้องหาเพื่อน เกมกำลังหาทิศ');
  }

  status(now: number): string {
    return this.watcher.status(now);
  }

  debugLines(now: number): string[] {
    const lines = this.watcher.debugLines(now);
    const degrees = (x: number | null) => (x === null ? '-' : `${Math.round((x * 180) / Math.PI)}°`);
    const yaws = this.others.map((id) => {
      const known = this.spotter.yawOf(id, now);
      return `${this.player(id)?.name ?? '-'} ${degrees(known?.yaw ?? null)} แน่ ${Math.round((known?.sure ?? 0) * 100)}%`;
    });
    const { heading, steps } = this.body;
    lines.push(`ทิศ เรา ${degrees(heading.gaze(now)?.yaw ?? null)} ${yaws.join(' ')} เข็มทิศ ${degrees(heading.north)} เดิน ${steps.read(now)?.toFixed(1) ?? '-'}`);
    for (const { trackId } of this.watcher.seen(now)) {
      const { id, odds } = this.spotter.verdict(trackId, now);
      const shares = odds.map((o, i) => `${this.player(this.others[i]!)?.name ?? '-'} ${Math.round(o * 100)}%`);
      lines.push(`คน ${trackId}: ${shares.join(' ')} = ${id === null ? 'ไม่แน่ใจ' : (this.player(id)?.name ?? '-')}`);
    }
    const kit = this.aid.offset;
    if (kit) lines.push(`กล่องยา ซ้าย ${kit.left.toFixed(0)}° เงย ${kit.up.toFixed(0)}°`);
    return lines.concat(`เกณฑ์มั่นใจ ${CONFIG.recognition.sure * 100}%`);
  }
}
