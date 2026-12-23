import { CONFIG } from '../config';
import type { GunView } from '../gun/view';
import { ammoRing, crosshair, ICONS, ringDash, rotateIcon } from './art';

export interface HudState {
  ammo: number;
  reloading: boolean;
  /** 0-1 */
  reloadProgress: number;
  onTarget: 'head' | 'body' | null;
}

/** ปุ่ม ตัวเลข และปืนบนจอ ไม่มีกติกาเกมอยู่ในนี้ */
export class Hud {
  readonly root: HTMLElement;
  readonly video: HTMLVideoElement;
  readonly canvas: HTMLCanvasElement;
  readonly fireButton: HTMLButtonElement;
  readonly reloadButton: HTMLButtonElement;
  readonly aimButton: HTMLButtonElement;
  readonly pauseButton: HTMLButtonElement;
  readonly debugPanel: HTMLElement;

  private readonly stage: HTMLElement;
  private readonly gunLayer: HTMLElement;
  private readonly crossEl: SVGElement;
  private readonly ammoEl: HTMLElement;
  private readonly ammoText: HTMLElement;
  private readonly rounds: HTMLElement[];
  private readonly ring: SVGElement;
  private readonly hitMark: SVGElement;
  private readonly message: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly score: HTMLElement;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private messageTimer: ReturnType<typeof setTimeout> | undefined;
  private shownLit = -1;
  private shownNotice = '';

  constructor(private readonly gun: GunView | null) {
    this.root = document.createElement('main');
    this.root.className = 'game';
    this.root.innerHTML = `
      <div class="stage">
        <video playsinline muted autoplay disablepictureinpicture></video>
        <canvas></canvas>
      </div>
      <div class="vignette"></div>
      <div class="gun-layer"></div>
      ${crosshair()}
      <p class="message" role="status"></p>
      <p class="notice" role="status" hidden></p>
      <pre class="debug" hidden></pre>
      <button class="round-button pause" data-id="pause" type="button" aria-label="พัก">${ICONS.pause}</button>
      <p class="score" hidden><strong></strong><span></span></p>
      <div class="ammo" role="img">
        <span class="ammo-count">${ICONS.bolt}<strong></strong></span>
        <div class="rounds">${'<i></i>'.repeat(CONFIG.weapon.magazine)}</div>
      </div>
      <button class="side-button reload" data-id="reload" type="button">${ICONS.reload}<span>รีโหลด</span></button>
      <button class="side-button aim" data-id="aim" type="button" aria-pressed="false">${ICONS.scope}<span>เล็ง</span></button>
      <button class="fire" data-id="fire" type="button">${ammoRing(CONFIG.weapon.magazine)}<span class="fire-core">ยิง</span></button>
      <div class="rotate">${rotateIcon}<p>หมุนเครื่องเป็นแนวนอนเพื่อเล่น</p></div>`;

    const get = <T extends Element>(selector: string) => this.root.querySelector<T>(selector)!;
    this.stage = get('.stage');
    this.stage.style.inset = `${-CONFIG.fx.stageBleed}px`;
    this.root.style.setProperty('--aim-ms', `${CONFIG.aim.transitionMs}ms`);
    this.root.style.setProperty('--cooldown', `${CONFIG.weapon.cooldownMs}ms`);
    this.video = get('video');
    this.canvas = get('.stage canvas');
    this.fireButton = get('[data-id=fire]');
    this.reloadButton = get('[data-id=reload]');
    this.aimButton = get('[data-id=aim]');
    this.pauseButton = get('[data-id=pause]');
    this.debugPanel = get('.debug');
    this.gunLayer = get('.gun-layer');
    this.crossEl = get('.crosshair');
    this.ammoEl = get('.ammo');
    this.ammoText = get('.ammo strong');
    this.rounds = [...this.root.querySelectorAll<HTMLElement>('.rounds i')];
    this.ring = get('.ring-lit');
    this.hitMark = get('.cross-hit');
    this.message = get('.message');
    this.notice = get('.notice');
    this.score = get('.score');
  }

  /** ใส่ภาพ 3D ไว้เหนือวิดีโอ แต่ใต้หลอดเลือดและลำแสง */
  mountScene(scene: HTMLCanvasElement): void {
    this.canvas.before(scene);
  }

  setScore(main: string, detail: string): void {
    this.score.hidden = false;
    this.score.querySelector('strong')!.textContent = main;
    this.score.querySelector('span')!.textContent = detail;
  }

  /** เรียกหลังใส่ root ลงหน้าเว็บแล้ว */
  mountGun(): void {
    this.gun?.mount(this.gunLayer, 'hand');
  }

  update(s: HudState): void {
    const lit = s.reloading ? Math.floor(s.reloadProgress * CONFIG.weapon.magazine) : s.ammo;
    if (lit !== this.shownLit) {
      this.shownLit = lit;
      this.ammoText.textContent = String(lit);
      this.ammoEl.setAttribute('aria-label', `กระสุน ${lit} จาก ${CONFIG.weapon.magazine}`);
      this.rounds.forEach((el, i) => el.classList.toggle('lit', i < lit));
      this.ring.style.strokeDasharray = ringDash(lit, this.rounds.length);
      this.gun?.setCharge(lit);
    }
    this.root.classList.toggle('is-reloading', s.reloading);
    this.root.classList.toggle('is-empty', !s.reloading && s.ammo === 0);
    this.crossEl.dataset.on = s.onTarget ?? '';
  }

  setAiming(on: boolean): void {
    this.root.classList.toggle('is-aiming', on);
    this.aimButton.setAttribute('aria-pressed', String(on));
    this.gun?.setAiming(on);
  }

  /** ซูมเฉพาะวิดีโอ ส่วนกรอบวาดเองตามพิกัดที่ซูมแล้ว เส้นจึงไม่หนาขึ้น */
  setZoom(zoom: number): void {
    this.video.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
  }

  /** แรงถีบ แสงปากกระบอกปืน และภาพกระตุก */
  recoil(): void {
    this.gun?.fire();
    if (this.reducedMotion.matches) return;
    const duration = CONFIG.fx.recoilMs;
    this.crossEl.animate(
      [{ transform: 'translate(-50%, -50%)' }, { transform: 'translate(-50%, -50%) scale(1.35)', offset: 0.2 }, { transform: 'translate(-50%, -50%)' }],
      { duration },
    );
    this.stage.animate(
      [{ transform: 'none' }, { transform: `translateY(${CONFIG.fx.kickPx}px)`, offset: 0.2 }, { transform: 'none' }],
      { duration },
    );
  }

  /** กากบาทแวบเดียวกลางเป้าเมื่อยิงโดน */
  hit(zone: 'head' | 'body'): void {
    this.crossEl.dataset.hit = zone;
    this.hitMark.animate(
      [{ opacity: 1, transform: 'scale(1.3)' }, { opacity: 1, transform: 'scale(1)', offset: 0.35 }, { opacity: 0, transform: 'scale(1)' }],
      { duration: CONFIG.fx.hitMarkMs },
    );
  }

  /** ตำแหน่งปากกระบอกปืนในพิกัดของ stage */
  muzzle(): { x: number; y: number } {
    const bleed = CONFIG.fx.stageBleed;
    const p = this.gun?.muzzle() ?? { x: this.root.clientWidth * 0.7, y: this.root.clientHeight };
    return { x: p.x + bleed, y: p.y + bleed };
  }

  /** ข้อความสั้นใต้เป้า หายเอง */
  say(text: string, tone: 'plain' | 'good' | 'bad' = 'plain'): void {
    clearTimeout(this.messageTimer);
    this.message.textContent = text;
    this.message.dataset.tone = tone;
    this.message.classList.add('show');
    this.messageTimer = setTimeout(() => this.message.classList.remove('show'), CONFIG.fx.messageMs);
  }

  /** ข้อความค้างด้านบน ส่งสตริงว่างเพื่อซ่อน */
  setNotice(text: string): void {
    if (text === this.shownNotice) return;
    this.shownNotice = text;
    this.notice.textContent = text;
    this.notice.hidden = text === '';
  }

  destroy(): void {
    clearTimeout(this.messageTimer);
    this.gun?.unmount();
    this.root.remove();
  }
}
