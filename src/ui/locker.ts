import { levelOf, type Career } from '../core/career';
import { EFFECT_IDS, EFFECTS, lookLevel, SKIN_IDS, SKINS, type EffectId, type Look, type Skin } from '../core/looks';
import type { Sound } from '../fx/audio';
import type { GunView } from '../gun/view';
import { swatch } from '../gun/skins';
import { quality } from '../quality';
import { saveSettings, settings } from '../settings';
import { ICONS } from './art';
import { Impact } from './impact';
import { effectPicture } from './look-picture';
import { Overlay } from './overlay';
import { on, screen } from './screens';
import { Trail } from './trail';

/** ยิงซ้ำให้ดูเอฟเฟกต์ที่เลือกทุกเท่านี้ */
const REPLAY_MS = 1700;

/** เลือกสกินและเอฟเฟกต์ ที่ยังไม่ปลดล็อกลองดูบนปืนได้ แต่ไม่บันทึก */
export function lockerScreen(gun: GunView | null, career: Career, sound: Sound, onBack: () => void): HTMLElement {
  const { level } = levelOf(career.xp);
  const locked = (look: Look) => (lookLevel(look) > level ? lookLevel(look) : 0);
  const tag = (look: Look) => (locked(look) ? `<em>${ICONS.lock}${locked(look)}</em>` : '');
  const el = screen(
    'locker',
    `<div class="gun-stand"></div>
     <canvas class="locker-fx" aria-hidden="true"></canvas>
     <header class="modes-head">
       <button class="round-button" data-id="back" type="button" aria-label="กลับ">${ICONS.back}</button>
       <h1>แต่งปืน</h1>
     </header>
     <p class="locker-note" role="status"></p>
     <section class="panel locker">
       <fieldset class="skin-grid"><legend>สกิน <b></b></legend><div>
         ${SKIN_IDS.map((id) => `<label><input type="radio" name="skin" value="${id}" aria-label="${SKINS[id]}" /><i style="background:${swatch(id).replaceAll('"', "'")}"></i>${tag({ kind: 'skin', id })}</label>`).join('')}
       </div></fieldset>
       <fieldset class="effect-grid"><legend>เอฟเฟกต์ยิง <b></b></legend><div>
         ${EFFECT_IDS.map((id) => `<label><input type="radio" name="effect" value="${id}" aria-label="${EFFECTS[id]}" /><i><img src="${effectPicture(id)}" alt="" /></i>${tag({ kind: 'effect', id })}</label>`).join('')}
       </div></fieldset>
     </section>`,
  );
  let effect = settings.effect;
  const chosen: { skin: Skin; effect: EffectId } = { skin: settings.skin, effect };
  const names = el.querySelectorAll('legend b');
  const note = el.querySelector('.locker-note')!;
  const describe = () => {
    names[0]!.textContent = SKINS[chosen.skin];
    names[1]!.textContent = EFFECTS[chosen.effect];
    const waiting = ([{ kind: 'skin', id: chosen.skin }, { kind: 'effect', id: chosen.effect }] as Look[]).filter(locked);
    note.textContent = waiting.map((look) => `${look.kind === 'skin' ? SKINS[look.id] : EFFECTS[look.id]} ปลดล็อกที่เลเวล ${lookLevel(look)}`).join(' / ');
  };

  // ---- ยิงให้ดู: ปืนบนแท่นยิงใส่ผนังหน้าแผ่นเลือก ----
  const overlay = new Overlay(el.querySelector('canvas')!);
  let [trails, impacts]: [Trail[], Impact[]] = [[], []];
  let [raf, nextAt, target] = [0, performance.now() + 700, { x: 0, y: 0 }];
  const shoot = (now: number, loud: boolean) => {
    if (!gun) return;
    // นัดแรกมาก่อนเฟรมที่วาด ยังไม่รู้ขนาดจอ
    overlay.resize();
    gun.fire();
    const muzzle = gun.muzzle();
    const panel = el.querySelector('.locker')!.getBoundingClientRect();
    // ให้โดนตรงที่ว่างหน้าปืน ไม่ทับแผ่น จอตั้งแผ่นอยู่ข้างล่าง ที่ว่างสุดที่ขอบขวา
    const wall = panel.left > muzzle.x + 40 ? Math.max(muzzle.x + 40, panel.left - 52) : overlay.width - 56;
    target = { x: wall, y: muzzle.y - (wall - muzzle.x) * 0.07 };
    trails = [...trails.slice(-2), new Trail(effect, settings.gun === 'laser', now, quality.detail)];
    impacts.push(new Impact(target, 'down', now + 53, 0.8, effect, quality.detail));
    if (loud) sound.fire(settings.gun);
    nextAt = now + REPLAY_MS;
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const frame = () => {
    if (!el.isConnected) {
      overlay.end();
      gun?.setSkin(settings.skin);
      gun?.setEffect(settings.effect);
      return;
    }
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    if (now >= nextAt && !still.matches) shoot(now, false);
    trails = trails.filter((trail) => !trail.done(now));
    impacts = impacts.filter((impact) => !impact.done(now));
    if (trails.length + impacts.length === 0 && overlay.blank) return;
    overlay.resize();
    overlay.clear();
    if (gun) for (const trail of trails) overlay.trail(trail, gun.muzzle(), now, target);
    for (const impact of impacts) overlay.impact(impact, now);
  };

  for (const input of el.querySelectorAll<HTMLInputElement>('input')) {
    input.checked = input.value === (input.name === 'skin' ? chosen.skin : chosen.effect);
    input.addEventListener('change', () => {
      if (input.name === 'skin') {
        chosen.skin = input.value as Skin;
        gun?.setSkin(chosen.skin);
        if (!locked({ kind: 'skin', id: chosen.skin })) saveSettings({ skin: chosen.skin });
      } else {
        chosen.effect = effect = input.value as EffectId;
        gun?.setEffect(effect);
        if (!locked({ kind: 'effect', id: effect })) saveSettings({ effect });
        shoot(performance.now(), true);
      }
      describe();
    });
  }
  describe();
  on(el, 'back', () => {
    cancelAnimationFrame(raf);
    overlay.end();
    gun?.setSkin(settings.skin);
    gun?.setEffect(settings.effect);
    onBack();
  });
  void sound.prepare(settings.gun);
  gun?.setGun(settings.gun);
  gun?.mount(el.querySelector('.gun-stand')!, 'locker');
  raf = requestAnimationFrame(frame);
  return el;
}

/** ปุ่มไปหน้าแต่งปืน โชว์สกินที่ใช้อยู่ */
export const lockerButton = (): string =>
  `<button class="locker-button" data-id="locker" type="button"><i style="background:${swatch(settings.skin).replaceAll('"', "'")}"></i><span>แต่งปืน<small>${SKINS[settings.skin]} / ${EFFECTS[settings.effect]}</small></span></button>`;
