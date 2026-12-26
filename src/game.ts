import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import { GUNS, type GunId, type GunSpec } from './core/guns';
import type { EffectId } from './core/looks';
import { Governor } from './core/governor';
import { Weapon } from './core/weapon';
import type { Sound } from './fx/audio';
import { EFFECT_LOOKS } from './fx/effects';
import { vibrate } from './fx/haptics';
import { quality } from './quality';
import type { Hud } from './ui/hud';
import { Impact, type ImpactKind } from './ui/impact';
import { Trail } from './ui/trail';
import { COLORS, type Overlay, type Popup } from './ui/overlay';

const SAVER_TIP = 'จอช้า ลองปิดโหมดประหยัดแบต';

/** ปืน ปุ่ม และลูปเกมที่ทุกโหมดใช้ร่วมกัน เป้าเป็นหน้าที่ของ Booth */
export class Game {
  private weapon: Weapon;
  private spec: GunSpec;
  private readonly listeners = new AbortController();

  private raf = 0;
  private running = false;
  private lastFrame = 0;
  private lastStamp = 0;
  private fps = 0;

  private popups: Popup[] = [];
  /** ดาเมจรวมของนัดที่โดนต่อกัน */
  private streak = { total: 0, hits: 0, at: -Infinity };
  /** นัดที่ขึ้นกากบาทไปแล้วแต่ยังไม่รู้ดาเมจ */
  private felt: number[] = [];
  private flashUntil = 0;
  /** ทางกระสุนที่ยังค้างบนจอ */
  private trails: Trail[] = [];
  /** จุดที่กระสุนลง ลูกซองมีหลายจุด */
  private impacts: Impact[] = [];
  private debug = false;
  private aiming = false;
  /** นิ้วยังกดปุ่มยิงอยู่ ปืนอัตโนมัติจะยิงต่อเอง */
  private held = false;
  private zoom = 1;
  private lastDebugAt = 0;
  private readonly governor = new Governor();
  private tip = { text: '', until: 0 };
  private lastShot = 'ยังไม่ได้ยิง';
  /** เรียกทุกครั้งที่จอวาด หลังเกมวาดเสร็จหรือข้ามเฟรมนั้น aim: 0-1 เล็งอยู่แค่ไหน */
  onScreen: ((now: number, zoom: number, aim: number) => void) | null = null;

  constructor(
    private gun: GunId,
    private readonly hud: Hud,
    private readonly overlay: Overlay,
    private readonly booth: Booth,
    private readonly sound: Sound,
    private readonly effect: EffectId,
    private readonly onPause: () => void,
    /** ลดภาพแล้วจอยังกระตุก เรียกซ้ำได้ถ้ายังไม่หาย */
    private readonly onSlow: () => void = () => {},
  ) {
    this.spec = GUNS[gun];
    this.weapon = new Weapon(this.spec);
    const { signal } = this.listeners;
    // pointerdown ตอบสนองทันที ไม่ต้องรอยกนิ้วแบบ click
    hud.fireButton.addEventListener(
      'pointerdown',
      (e) =>
        press(e, () => {
          this.pull();
          hud.fireButton.setPointerCapture(e.pointerId);
        }),
      { signal },
    );
    hud.reloadButton.addEventListener('pointerdown', (e) => press(e, () => this.reload()), { signal });
    hud.skillButton.addEventListener('pointerdown', (e) => press(e, () => this.cast()), { signal });
    // กดค้างเพื่อเล็ง จับนิ้วไว้กับปุ่ม นิ้วเลื่อนออกนอกปุ่มก็ยังเล็งอยู่จนกว่าจะปล่อย
    hud.aimButton.addEventListener(
      'pointerdown',
      (e) =>
        press(e, () => {
          if (!this.running) return;
          hud.aimButton.setPointerCapture(e.pointerId);
          this.setAiming(true);
        }),
      { signal },
    );
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      hud.aimButton.addEventListener(type, () => this.setAiming(false), { signal });
      hud.fireButton.addEventListener(type, () => (this.held = false), { signal });
    }
    hud.pauseButton.addEventListener('click', onPause, { signal });
    hud.root.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    window.addEventListener('keydown', (e) => this.onKey(e), { signal });
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.code === 'KeyQ') this.setAiming(false);
        else if (e.code === 'Space') this.held = false;
      },
      { signal },
    );
    window.addEventListener('blur', () => this.letGo(), { signal });
  }

  /** เริ่มหรือเล่นต่อหลังพัก */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.governor.reset();
    this.booth.start(this.lastFrame);
    this.raf = requestAnimationFrame(this.frame);
  }

  pause(): void {
    this.running = false;
    this.letGo();
    cancelAnimationFrame(this.raf);
  }

  stop(): void {
    this.pause();
    this.booth.stop();
    this.listeners.abort();
  }

  setDebug(on: boolean): void {
    this.debug = on;
    this.hud.debugPanel.hidden = !on;
  }

  private letGo(): void {
    this.held = false;
    this.setAiming(false);
  }

  private setAiming(on: boolean): void {
    if (on === this.aiming) return;
    this.aiming = on;
    this.hud.setAiming(on);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || !this.running) return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.pull();
    } else if (e.code === 'KeyR') this.reload();
    else if (e.code === 'KeyE') this.cast();
    else if (e.code === 'KeyQ') this.setAiming(true);
    else if (e.code === 'Escape') this.onPause();
  }

  // ---- ลูปหลัก ----

  private readonly frame = (stamp: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    if (stamp - this.lastStamp < CONFIG.pacing.minFrameMs) return this.tellScreen(performance.now());
    this.lastStamp = stamp;
    // ใช้ performance.now() แทนค่าที่ rAF ส่งมา เพื่อเทียบกับเวลาในตัวตรวจจับและปุ่มยิงได้ตรง
    const now = performance.now();
    const delta = now - this.lastFrame;
    this.lastFrame = now;
    this.watchSpeed(delta);
    if (delta > 0 && delta < 1000) this.fps += (1000 / delta - this.fps) * 0.1;

    this.updateZoom(delta);
    this.booth.update(now, delta, this.zoom, this.aiming);
    if (this.held) this.fire();
    if (this.weapon.update(now)) {
      this.sound.reloadDone();
      vibrate('reloaded');
    }
    this.draw(now);
  };

  private watchSpeed(delta: number): void {
    const { capped } = this.governor;
    for (const relief of this.governor.update(delta, { ...quality.can, detector: this.booth.watches === true && quality.can.detector })) {
      if (relief === 'camera-down') this.onSlow();
      else quality.apply(relief);
    }
    if (this.governor.capped && !capped) this.remind(SAVER_TIP);
  }

  /** ข้อความค้างด้านบนครู่หนึ่ง */
  remind(text: string): void {
    this.tip = { text, until: performance.now() + CONFIG.fx.tipMs };
  }

  private updateZoom(delta: number): void {
    const goal = this.aiming ? this.spec.zoom : 1;
    if (this.zoom === goal) return;
    const step = ((this.spec.zoom - 1) * delta) / CONFIG.aim.transitionMs;
    this.zoom = goal > this.zoom ? Math.min(goal, this.zoom + step) : Math.max(goal, this.zoom - step);
    this.hud.setZoom(this.zoom);
  }

  // ---- ยิง ----

  private pull(): void {
    if (!this.running) return;
    this.held = this.spec.auto;
    this.fire();
  }

  private fire(): void {
    if (!this.running) return;
    const now = performance.now();
    const hold = this.booth.hold?.(now);
    if (hold) {
      this.held = false;
      this.hud.say(hold);
      return;
    }
    switch (this.weapon.trigger(now)) {
      case 'cooldown':
      case 'reloading':
        return;
      case 'empty':
        this.held = false;
        this.sound.empty();
        vibrate('empty');
        this.hud.say('กระสุนหมด แตะรีโหลด', 'bad');
        return;
      case 'fired':
        break;
    }

    // ตัดสินก่อนเล่นแรงถีบ เพื่อให้ตรงกับสิ่งที่ผู้เล่นเห็นตอนกด
    const zone = this.booth.aimedAt(now);
    const outcome = this.booth.shoot(now);
    this.lastShot = outcome.log;
    this.sound.fire(this.gun);
    this.flashUntil = now + CONFIG.fx.beamMs;
    // ปืนรัวไม่ต้องวาดร่องรอยเก่าทุกเส้น
    this.trails = [...this.trails.slice(-2), new Trail(this.effect, this.gun === 'laser', now, quality.detail)];
    this.land(this.gun === 'laser' ? 'laser' : (zone ?? 'wall'), now);
    this.hud.recoil();
    if (outcome.felt) {
      this.felt.push(now);
      this.hud.hit(outcome.felt);
    }
    if (!outcome.damage) vibrate(outcome.felt ? 'hit' : 'fire');
    if (outcome.text) this.report(outcome);
  }

  /** ประกายและฝุ่นตรงจุดที่กระสุนลง */
  private land(kind: ImpactKind, now: number): void {
    const { centre } = this.overlay;
    const scale = Math.sqrt(this.zoom);
    const pellets = this.gun === 'shotgun' ? Math.ceil(6 * quality.detail) : 1;
    const wide = pellets > 1 ? 34 * scale : 0;
    for (let i = 0; i < pellets; i++) {
      const [angle, far] = [Math.random() * Math.PI * 2, wide * Math.sqrt(Math.random())];
      const at = { x: centre.x + Math.cos(angle) * far, y: centre.y + Math.sin(angle) * far };
      this.impacts.push(new Impact(at, kind, now + CONFIG.fx.beamMs * 0.5, scale * (pellets > 1 ? 0.6 : 1), this.effect, quality.detail));
    }
  }

  /** ผลของนัดที่ยิงไปแล้ว โหมดห้องเรียกเมื่อเจ้าของห้องตัดสินเสร็จ */
  report({ text, tone, damage, sound, log }: ShotOutcome): void {
    this.lastShot = log;
    this.hud.say(text, tone);
    if (sound) this.sound[sound]();
    if (!damage) return;
    const now = performance.now();
    if (sound === 'knockOut' || sound === 'droneDown') this.impacts.push(new Impact(this.overlay.centre, 'down', now, Math.sqrt(this.zoom), this.effect, quality.detail));
    this.felt = this.felt.filter((at) => now - at < CONFIG.fx.feltMs);
    if (this.felt.shift() === undefined) {
      vibrate('hit');
      this.hud.hit(damage.zone);
    }
    const { streak } = this;
    const running = now - streak.at < CONFIG.fx.streakMs;
    this.streak = { total: damage.amount + (running ? streak.total : 0), hits: running ? streak.hits + 1 : 1, at: now };
    this.popups.push({
      text: `-${damage.amount}`,
      color: damage.zone === 'head' ? COLORS.accent : COLORS.white,
      // เลื่อนตำแหน่งนิดหน่อย ยิงรัวแล้วตัวเลขไม่ทับกัน
      at: { x: this.overlay.centre.x + Math.random() * 44 - 14, y: this.overlay.centre.y + Math.random() * 28 - 14 },
      bornAt: now,
    });
  }

  /** เจ้าของห้องนับกระสุนได้ไม่ตรงกัน ยึดตามเจ้าของห้อง */
  syncAmmo(ammo: number): void {
    this.weapon.sync(ammo);
  }

  /** เกิดใหม่ */
  refill(): void {
    this.weapon.refill();
  }

  /** ไต่ปืน: ได้กระบอกใหม่กระสุนเต็ม ต้องปล่อยไกแล้วกดใหม่ */
  setGun(gun: GunId): void {
    this.gun = gun;
    this.spec = GUNS[gun];
    this.weapon = new Weapon(this.spec);
    this.held = false;
    this.hud.setGun(gun);
    this.sound.cue('rack', 120, gun);
    this.sound.cue('charge', 260, gun);
  }

  private cast(): void {
    if (this.running) this.booth.cast?.();
  }

  private reload(): void {
    const missing = this.spec.magazine - this.weapon.ammo;
    if (!this.running || !this.weapon.reload(performance.now())) return;
    for (const [delay, cue] of this.hud.reload(this.spec.reloadMs, missing)) this.sound.cue(cue, delay, this.gun);
    this.booth.reloaded?.();
  }

  // ---- วาด ----

  /** ทุกอย่างที่ทับภาพกล้อง ตอนอัดคลิปเรียกซ้ำกับผืนของคลิป */
  readonly paint = (overlay: Overlay, now: number): void => {
    overlay.resize();
    overlay.clear();
    this.booth.draw(now, overlay, this.debug);
    if (this.trails.length > 0) {
      const muzzle = this.hud.muzzle();
      const left = (this.flashUntil - now) / CONFIG.fx.beamMs;
      if (left > 0 && this.gun !== 'laser') overlay.muzzleLight(muzzle, left ** 2, EFFECT_LOOKS[this.effect].light);
      for (const trail of this.trails) overlay.trail(trail, muzzle, now);
    }
    for (const impact of this.impacts) overlay.impact(impact, now);
    for (const p of this.popups) overlay.popup(p, now);
    if (this.streak.hits > 1) overlay.tally(this.streak.total, now - this.streak.at);
  };

  private draw(now: number): void {
    const { hud } = this;
    this.impacts = this.impacts.filter((impact) => !impact.done(now));
    this.trails = this.trails.filter((trail) => !trail.done(now));
    this.popups = this.popups.filter((p) => now - p.bornAt < CONFIG.fx.popupMs);
    this.booth.show?.(now);
    this.paint(this.overlay, now);
    if (this.debug) this.writeDebug(now);

    hud.update({
      ammo: this.weapon.ammo,
      reloading: this.weapon.reloading,
      reloadProgress: this.weapon.reloadProgress(now),
      onTarget: this.booth.aimedAt(now),
    });
    hud.setNotice(now < this.tip.until ? this.tip.text : this.booth.notice(now));
    this.tellScreen(now);
  }

  private tellScreen(now: number): void {
    this.onScreen?.(now, this.zoom, Math.min(1, (this.zoom - 1) / (this.spec.zoom - 1)));
  }

  /** สรุปสั้น ๆ ในหน้าพัก ผู้เล่นแคปจอมาถามได้ */
  status(now: number): string {
    return [this.governor.capped && SAVER_TIP, `จอ ${this.fps.toFixed(0)} ภาพ/วินาที ${quality.summary}`, this.booth.status?.(now)].filter(Boolean).join('\n');
  }

  private writeDebug(now: number): void {
    if (now - this.lastDebugAt < 200) return;
    this.lastDebugAt = now;
    const { video, debugPanel } = this.hud;
    debugPanel.textContent = [
      `จอ ${this.fps.toFixed(0)} FPS`,
      ...this.booth.debugLines(now),
      `วิดีโอ ${video.videoWidth}x${video.videoHeight} จอ ${this.overlay.width}x${this.overlay.height} ซูม ${this.zoom.toFixed(1)} ภาพ ${quality.ratio}x ${quality.summary}`,
      `นัดล่าสุด: ${this.lastShot}`,
    ].join('\n');
  }
}

function press(e: PointerEvent, action: () => void): void {
  e.preventDefault();
  if (e.button === 0) action();
}
