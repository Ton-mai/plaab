import { CONFIG } from '../config';
import { GUNS, type GunId, type GunSpec } from '../core/guns';
import { SKILLS, type SkillId } from '../core/skills';
import type { ReloadCue } from '../gun/model';
import type { GunView } from '../gun/view';
import type { Shot } from '../three/studio';
import { ammoRing, crosshair, gaugeRing, ICONS, ringDash, rotateIcon } from './art';

export interface HudState {
  ammo: number;
  reloading: boolean;
  /** 0-1 */
  reloadProgress: number;
  onTarget: 'head' | 'body' | null;
}

/** ผู้เล่นคนอื่นในห้อง */
export interface SquadMate {
  name: string;
  color: string;
  hp: number;
  online: boolean;
  /** ทีมเดียวกับเรา */
  ally: boolean;
  /** แต้มหรือกระบอกที่ไต่ถึง แสดงเฉพาะแบบจับเวลา */
  points: string;
  /** มีค่าหัว */
  wanted: boolean;
  /** เลือดหมดแล้วแต่กำลังจะเกิดใหม่ */
  returning: boolean;
}

/** เวลาและแต้มกลางจอด้านบน */
export interface Clock {
  left: string;
  /** ใกล้หมดเวลา */
  urgent: boolean;
  /** เรากับฝั่งที่แต้มมากสุดในบรรดาที่เหลือ */
  ours: readonly [label: string, points: string];
  theirs: readonly [label: string, points: string];
}

/** ปุ่มสกิล */
export interface SkillState {
  id: SkillId;
  /** เกจ 0-1 */
  charge: number;
  /** กำลังได้ผล เหลืออีกกี่ส่วน 0 คือไม่ได้ใช้อยู่ */
  active: number;
}

/** เสียงรีโหลดเมื่อเครื่องแสดงปืน 3D ไม่ได้ (สัดส่วนของเวลารีโหลด) */
const PLAIN_CUES: readonly (readonly [at: number, cue: ReloadCue])[] = [[0.15, 'out'], [0.55, 'in'], [0.75, 'rack'], [0.82, 'charge']];

/** ปุ่ม ตัวเลข และปืนบนจอ ไม่มีกติกาเกมอยู่ในนี้ */
export class Hud {
  readonly root: HTMLElement;
  readonly video: HTMLVideoElement;
  readonly canvas: HTMLCanvasElement;
  readonly fireButton: HTMLButtonElement;
  readonly reloadButton: HTMLButtonElement;
  readonly aimButton: HTMLButtonElement;
  readonly skillButton: HTMLButtonElement;
  readonly pauseButton: HTMLButtonElement;
  readonly recordButton: HTMLButtonElement;
  /** ฉาก 3D ที่ลอยอยู่ในห้อง มีเฉพาะโหมดโดรน */
  scene: Shot | null = null;
  /** เวลาของจังหวะล่าสุด คลิปที่อัดใช้วาดให้ตรงกับบนจอ */
  readonly moments = { kick: -Infinity, hit: -Infinity, hurt: -Infinity, zone: 'body' as 'head' | 'body' };
  aimed: HudState['onTarget'] = null;
  readonly debugPanel: HTMLElement;

  private readonly stage: HTMLElement;
  private readonly gunLayer: HTMLElement;
  private readonly crossEl: SVGElement;
  private readonly ammoEl: HTMLElement;
  private readonly ammoText: HTMLElement;
  private rounds: HTMLElement[] = [];
  private ring!: SVGElement;
  private readonly hitMark: SVGElement;
  private readonly message: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly score: HTMLElement;
  private readonly hurtEl: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly self: HTMLElement;
  private readonly squad: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private messageTimer: ReturnType<typeof setTimeout> | undefined;
  private shownLit = -1;
  private shownNotice = '';
  private shownBanner = '';
  private shownSquad = '';
  private shownClock = '';
  private shownSkill = '';
  private spec!: GunSpec;

  constructor(
    private readonly gun: GunView | null,
    holding: GunId,
  ) {
    this.root = document.createElement('main');
    this.root.className = 'game';
    this.root.innerHTML = `
      <div class="stage">
        <video playsinline muted autoplay disablepictureinpicture></video>
        <canvas></canvas>
      </div>
      <div class="vignette"></div>
      <div class="hurt"></div>
      <div class="skill-frame"></div>
      <div class="gun-layer"></div>
      ${crosshair()}
      <p class="message" role="status"></p>
      <p class="notice" role="status" hidden></p>
      <p class="banner" role="status" hidden><strong></strong><span></span></p>
      <pre class="debug" hidden></pre>
      <button class="round-button pause" data-id="pause" type="button" aria-label="พัก">${ICONS.pause}</button>
      <button class="round-button record" data-id="record" type="button" aria-label="อัดคลิป">${ICONS.record}</button>
      <div class="self" role="img" hidden><span class="self-count">${ICONS.heart}<strong></strong></span><div class="self-life"><span>เลือดคุณ</span><div class="self-bar"><b></b><i></i></div></div></div>
      <ul class="squad" hidden></ul>
      <div class="clock" hidden><p class="ours"><strong></strong><span></span></p><time role="timer"></time><p class="theirs"><strong></strong><span></span></p></div>
      <p class="score" hidden><strong></strong><span></span></p>
      <div class="ammo" role="img">
        <span class="ammo-count">${ICONS.bolt}<strong></strong></span>
        <div class="rounds"></div>
      </div>
      <button class="skill" data-id="skill" type="button" hidden>${gaugeRing()}<span class="skill-core"></span></button>
      <button class="side-button reload" data-id="reload" type="button">${ICONS.reload}<span>รีโหลด</span></button>
      <button class="side-button aim" data-id="aim" type="button" aria-pressed="false">${ICONS.scope}<span>เล็ง</span></button>
      <button class="fire" data-id="fire" type="button"><span class="fire-core">ยิง</span></button>
      <div class="rotate">${rotateIcon}<p>หมุนเครื่องเป็นแนวนอนเพื่อเล่น</p></div>`;

    const get = <T extends Element>(selector: string) => this.root.querySelector<T>(selector)!;
    this.stage = get('.stage');
    this.stage.style.inset = `${-CONFIG.fx.stageBleed}px`;
    this.root.style.setProperty('--aim-ms', `${CONFIG.aim.transitionMs}ms`);
    this.video = get('video');
    this.canvas = get('.stage canvas');
    this.fireButton = get('[data-id=fire]');
    this.reloadButton = get('[data-id=reload]');
    this.aimButton = get('[data-id=aim]');
    this.skillButton = get('[data-id=skill]');
    this.pauseButton = get('[data-id=pause]');
    this.recordButton = get('[data-id=record]');
    this.debugPanel = get('.debug');
    this.gunLayer = get('.gun-layer');
    this.crossEl = get('.crosshair');
    this.ammoEl = get('.ammo');
    this.ammoText = get('.ammo strong');
    this.hitMark = get('.cross-hit');
    this.message = get('.message');
    this.notice = get('.notice');
    this.score = get('.score');
    this.hurtEl = get('.hurt');
    this.banner = get('.banner');
    this.self = get('.self');
    this.squad = get('.squad');
    this.clock = get('.clock');
    this.setSpec(GUNS[holding]);
  }

  private setSpec(spec: GunSpec): void {
    this.spec = spec;
    this.shownLit = -1;
    this.root.classList.toggle('many-rounds', spec.magazine > 20);
    this.root.querySelector('.rounds')!.innerHTML = '<i></i>'.repeat(spec.magazine);
    this.fireButton.querySelector('.ammo-ring')?.remove();
    this.fireButton.insertAdjacentHTML('afterbegin', ammoRing(spec.magazine));
    this.rounds = [...this.root.querySelectorAll<HTMLElement>('.rounds i')];
    this.ring = this.root.querySelector('.ring-lit')!;
  }

  /** ไต่ปืน: เปลี่ยนกระบอกกลางเกม */
  setGun(id: GunId): void {
    this.setSpec(GUNS[id]);
    this.gun?.setGun(id);
  }

  /** ใส่ภาพ 3D ไว้เหนือวิดีโอ แต่ใต้หลอดเลือดและลำแสง */
  mountScene({ canvas, shot }: { canvas: HTMLCanvasElement; shot: Shot }): void {
    this.canvas.before(canvas);
    this.scene = shot;
  }

  /** เวลาที่อัดไปแล้ว ส่ง null เมื่อไม่ได้อัด */
  setRecording(time: string | null): void {
    const { recordButton } = this;
    recordButton.classList.toggle('on', time !== null);
    recordButton.setAttribute('aria-label', time === null ? 'อัดคลิป' : 'หยุดอัด');
    const shown = recordButton.querySelector('time');
    if (time !== null && shown) shown.textContent = time;
    else recordButton.innerHTML = time === null ? ICONS.record : `${ICONS.stop}<time>${time}</time>`;
  }

  /** ภาพกระตุกกี่พิกเซลต่อนัด */
  get kickPx(): number {
    return Math.min(CONFIG.fx.stageBleed, CONFIG.fx.kickPx * this.spec.kick);
  }

  setScore(main: string, detail: string): void {
    this.score.hidden = false;
    this.score.querySelector('strong')!.textContent = main;
    this.score.querySelector('span')!.textContent = detail;
  }

  /** เลือดของเรา และของทุกคนในห้อง guard: ยิงเราไม่เข้าเพราะอะไร wanted: เรามีค่าหัว */
  setHealth(hp: number, squad: readonly SquadMate[], guard = '', wanted = false): void {
    const key = JSON.stringify([hp, squad, guard, wanted]);
    if (key === this.shownSquad) return;
    this.shownSquad = key;
    const { maxHp } = CONFIG.damage;
    this.root.classList.add('in-room');
    this.root.classList.toggle('is-out', hp <= 0);
    this.self.hidden = false;
    this.self.classList.toggle('low', hp <= maxHp * 0.34);
    this.self.setAttribute('aria-label', `เลือดของคุณ ${hp}`);
    this.self.classList.toggle('safe', guard !== '');
    this.self.querySelector('.self-life span')!.textContent = guard || (wanted ? 'คุณมีค่าหัว' : 'เลือดคุณ');
    const count = this.self.querySelector('strong')!;
    const lost = Number(count.textContent) > hp;
    count.textContent = String(hp);
    if (lost && !this.reducedMotion.matches) this.self.animate([{ transform: 'scale(1.14)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    this.self.style.setProperty('--hp', String(hp / maxHp));
    this.squad.hidden = false;
    this.squad.replaceChildren(
      ...squad.map((mate) => {
        const row = document.createElement('li');
        row.classList.toggle('out', mate.hp <= 0 && !mate.returning);
        row.classList.toggle('ally', mate.ally);
        row.classList.toggle('wanted', mate.wanted);
        row.style.setProperty('--hp', String(mate.hp / maxHp));
        row.style.setProperty('--seat', mate.color);
        const name = document.createElement('span');
        name.textContent = mate.name;
        const state = document.createElement('b');
        state.textContent = !mate.online ? 'หลุด' : mate.hp > 0 ? String(mate.hp) : mate.returning ? 'รอเกิด' : 'ออก';
        if (mate.points) {
          const points = document.createElement('em');
          points.textContent = mate.points;
          points.setAttribute('aria-label', `แต้ม ${mate.points}`);
          row.append(points);
        }
        row.append(name, state);
        return row;
      }),
    );
  }

  setClock(clock: Clock | null): void {
    const key = JSON.stringify(clock);
    if (key === this.shownClock) return;
    this.shownClock = key;
    this.root.classList.toggle('timed', clock !== null);
    this.clock.hidden = clock === null;
    if (!clock) return;
    this.clock.classList.toggle('urgent', clock.urgent);
    this.clock.querySelector('time')!.textContent = clock.left;
    for (const [side, [label, points]] of [['ours', clock.ours], ['theirs', clock.theirs]] as const) {
      this.clock.querySelector(`.${side} strong`)!.textContent = points;
      this.clock.querySelector(`.${side} span`)!.textContent = label;
    }
  }

  /** เกจและผลของสกิล ส่ง null เพื่อซ่อนปุ่ม */
  setSkill(skill: SkillState | null): void {
    // ปัดเป็นร้อยละ ไม่ต้องแก้หน้าเว็บทุกเฟรม
    const percent = skill && Math.round((skill.active || skill.charge) * 100);
    const key = skill ? `${skill.id} ${percent} ${skill.active > 0}` : '';
    if (key === this.shownSkill) return;
    const [before] = this.shownSkill.split(' ');
    this.shownSkill = key;
    const { skillButton, root } = this;
    skillButton.hidden = skill === null;
    root.dataset.skill = skill && skill.active > 0 ? skill.id : '';
    if (!skill) return;
    if (before !== skill.id) skillButton.querySelector('.skill-core')!.innerHTML = `${ICONS[skill.id]}<span>${SKILLS[skill.id].name}</span>`;
    const ready = skill.active === 0 && skill.charge >= 1;
    skillButton.classList.toggle('ready', ready);
    skillButton.classList.toggle('active', skill.active > 0);
    skillButton.setAttribute('aria-label', `สกิล${SKILLS[skill.id].name} ${ready ? 'พร้อมใช้' : `เกจ ${percent}%`}`);
    skillButton.querySelector<SVGElement>('.gauge-lit')!.style.strokeDasharray = `${percent} 100`;
  }

  /** ตัวใหญ่กลางจอ: นับถอยหลังและผลแพ้ชนะ ส่งว่างเพื่อซ่อน */
  setBanner(main: string, detail = ''): void {
    const key = `${main}|${detail}`;
    if (key === this.shownBanner) return;
    this.shownBanner = key;
    this.banner.hidden = main === '';
    this.banner.classList.toggle('long', main.length > 10);
    this.banner.querySelector('strong')!.textContent = main;
    this.banner.querySelector('span')!.textContent = detail;
    if (main && !this.reducedMotion.matches) {
      this.banner.animate([{ transform: 'translate(-50%, -50%) scale(1.25)', opacity: 0.4 }, { transform: 'translate(-50%, -50%)', opacity: 1 }], { duration: 160, easing: 'ease-out' });
    }
  }

  /** จอแดงแวบเดียวเมื่อเราโดนยิง */
  hurt(): void {
    this.moments.hurt = performance.now();
    this.hurtEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CONFIG.fx.hurtMs, easing: 'ease-in' });
  }

  /** เรียกหลังใส่ root ลงหน้าเว็บแล้ว */
  mountGun(): void {
    this.gun?.mount(this.gunLayer, 'hand');
  }

  update(s: HudState): void {
    const lit = s.reloading ? Math.floor(s.reloadProgress * this.spec.magazine) : s.ammo;
    this.gun?.setCharge(s.ammo);
    if (lit !== this.shownLit) {
      this.shownLit = lit;
      this.ammoText.textContent = String(lit);
      this.ammoEl.setAttribute('aria-label', `กระสุน ${lit} จาก ${this.spec.magazine}`);
      this.rounds.forEach((el, i) => el.classList.toggle('lit', i < lit));
      this.ring.style.strokeDasharray = ringDash(lit, this.rounds.length);
    }
    this.root.classList.toggle('is-reloading', s.reloading);
    this.root.classList.toggle('is-empty', !s.reloading && s.ammo === 0);
    this.crossEl.dataset.on = s.onTarget ?? '';
    this.aimed = s.onTarget;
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
    this.moments.kick = performance.now();
    const duration = CONFIG.fx.recoilMs;
    this.crossEl.animate(
      [{ transform: 'translate(-50%, -50%)' }, { transform: 'translate(-50%, -50%) scale(1.35)', offset: 0.2 }, { transform: 'translate(-50%, -50%)' }],
      { duration },
    );
    this.stage.animate(
      [{ transform: 'none' }, { transform: `translateY(${this.kickPx}px)`, offset: 0.2 }, { transform: 'none' }],
      { duration },
    );
  }

  /** เล่นท่ารีโหลด คืนเวลาของเสียงแต่ละจังหวะ */
  reload(ms: number, missing: number): [delayMs: number, cue: ReloadCue][] {
    return this.gun?.reload(ms, missing) ?? PLAIN_CUES.map(([at, cue]) => [at * ms, cue]);
  }

  /** กากบาทแวบเดียวกลางเป้าเมื่อยิงโดน */
  hit(zone: 'head' | 'body'): void {
    this.crossEl.dataset.hit = zone;
    this.moments.hit = performance.now();
    this.moments.zone = zone;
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
