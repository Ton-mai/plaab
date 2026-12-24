import { GUNS } from '../core/guns';
import { SKIN_COLORS } from '../gun/skins';
import type { GunView } from '../gun/view';
import { installOffer, watchInstallOffer } from '../pwa/install';
import { CAMERA_NAMES, cameraChoices, saveSettings, settings, SKINS, type Skin } from '../settings';
import type { CameraProblem } from '../vision/camera';
import { ICONS, logo, TICKS } from './art';
import { gunStrip } from './gun-strip';
import { type ModePicture, modePictures } from './pictures';

export function screen(name: string, html: string): HTMLElement {
  const el = document.createElement('main');
  el.className = `screen screen-${name}`;
  el.innerHTML = html;
  return el;
}

export const button = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-id=${id}]`)!;
export const on = (root: HTMLElement, id: string, action: () => void) => button(root, id).addEventListener('click', action);

// ---- หน้าเปิดเกม ----

export function splashScreen(gun: GunView | null, onEnter: () => void): HTMLElement {
  const el = screen(
    'splash',
    `<div class="splash-gun"></div>
     <div class="splash-text">
       ${logo('stack')}
       <p>เลเซอร์แท็กผ่านกล้องมือถือ</p>
       <button class="main-button big" data-id="enter" type="button">เริ่ม</button>
     </div>`,
  );
  on(el, 'enter', onEnter);
  gun?.mount(el.querySelector('.splash-gun')!, 'splash');
  return el;
}

// ---- ข้อตกลง ----

export function safetyScreen(onAccept: () => void, onBack: () => void): HTMLElement {
  const el = screen(
    'safety',
    `<section class="panel">
     <h1>${TICKS}ก่อนเริ่มเล่น</h1>
     <ul class="rules">
       <li>${ICONS.person}<div><b>เล่นกับคนที่ยินยอมเท่านั้น</b> ทุกคนที่กล้องจะส่องต้องรู้และตกลงก่อน</div></li>
       <li>${ICONS.ban}<div><b>ห้ามเล็งคนแปลกหน้า</b> ถ้ามีคนอื่นเดินเข้ามา ให้ลดกล้องลง</div></li>
       <li>${ICONS.home}<div><b>เล่นในพื้นที่ส่วนตัว</b> เช่น บ้านหรือสนามที่ขออนุญาตแล้ว ไม่เล่นบนถนน</div></li>
       <li>${ICONS.warning}<div><b>ระวังสะดุด</b> มองทางก่อนขยับ อย่าวิ่งหรือเดินถอยหลังขณะมองจอ</div></li>
     </ul>
     <div class="foot">
       <label class="agree"><input type="checkbox" /> <span>ทุกคนที่จะเล่นตกลงตามนี้แล้ว</span></label>
       <button class="text-button" data-id="back" type="button">กลับ</button>
       <button class="main-button" data-id="accept" type="button" disabled>ไปต่อ</button>
     </div></section>`,
  );
  const box = el.querySelector('input')!;
  box.addEventListener('change', () => (button(el, 'accept').disabled = !box.checked));
  on(el, 'accept', onAccept);
  on(el, 'back', onBack);
  return el;
}

// ---- เตรียมเครื่อง ----

export type PassState = 'todo' | 'busy' | 'ready' | 'problem';

export interface PassesScreen {
  el: HTMLElement;
  setCamera(state: PassState, problem?: CameraProblem): void;
  setDetector(state: PassState): void;
}

export interface PassesActions {
  allowCamera: () => void;
  retryDetector: () => void;
  testSound: () => void;
  next: () => void;
}

export function passesScreen(actions: PassesActions): PassesScreen {
  const row = (id: string, icon: string, title: string, action: string) =>
    `<li class="check check-${id}" data-check="${id}" data-state="todo">
       <span class="check-icon">${icon}</span>
       <div><h2>${title}</h2><p></p></div>
       <button class="small-button" data-id="${id}" type="button">${action}</button>
       <span class="done" role="img" aria-label="พร้อม">${ICONS.check}</span>
     </li>`;
  const el = screen(
    'passes',
    `<section class="panel">
     <h1>${TICKS}เตรียมเครื่อง</h1>
     <ul class="checks">
       ${row('camera', ICONS.camera, 'กล้อง', 'อนุญาต')}
       ${row('detector', ICONS.person, 'ตัวตรวจจับคน', 'โหลดใหม่')}
       ${row('sound', ICONS.sound, 'เสียง', 'ลองเสียง')}
     </ul>
     <div class="foot">
       <p>ไม่ขอไมโครโฟน และไม่ขอตำแหน่ง</p>
       <button class="main-button" data-id="next" type="button" disabled>ไปต่อ</button>
     </div></section>`,
  );
  const set = (id: string, state: PassState, text: string) => {
    const item = el.querySelector<HTMLElement>(`[data-check=${id}]`)!;
    item.dataset.state = state;
    item.querySelector('p')!.textContent = text;
  };
  set('sound', 'todo', 'ถ้าไม่ได้ยิน ให้เพิ่มเสียงหรือปิดโหมดเงียบ');
  on(el, 'camera', actions.allowCamera);
  on(el, 'detector', actions.retryDetector);
  on(el, 'sound', () => {
    actions.testSound();
    set('sound', 'ready', 'ถ้าไม่ได้ยิน ให้เพิ่มเสียงหรือปิดโหมดเงียบ');
  });
  on(el, 'next', actions.next);
  return {
    el,
    setCamera(state, problem) {
      button(el, 'next').disabled = state !== 'ready';
      const text = {
        todo: 'ภาพอยู่ในเครื่องนี้เท่านั้น ไม่บันทึก ไม่ส่งออก',
        busy: 'กดอนุญาตเมื่อเบราว์เซอร์ถาม',
        ready: 'ภาพอยู่ในเครื่องนี้เท่านั้น ไม่บันทึก ไม่ส่งออก',
        problem: problem ? CAMERA_HELP[problem].join(' ') : '',
      }[state];
      set('camera', state, text);
      if (state === 'problem') button(el, 'camera').textContent = 'ลองอีกครั้ง';
    },
    setDetector(state) {
      set(
        'detector',
        state,
        {
          todo: '',
          busy: 'กำลังโหลดราว 20 MB ครั้งแรกครั้งเดียว',
          ready: 'ดูแค่ท่าทาง ไม่จดจำใบหน้า',
          problem: 'โหลดไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วโหลดใหม่',
        }[state],
      );
    },
  };
}

// ---- หน้าแรก ----

export interface HomeActions {
  play: () => void;
  settings: () => void;
  help: () => void;
  install: () => void;
}

export function homeScreen(gun: GunView | null, actions: HomeActions): HTMLElement {
  const skins = Object.keys(SKINS) as Skin[];
  const el = screen(
    'home',
    `<div class="gun-stand"></div>
     <header class="topbar">
       ${logo('row')}
       <nav>
         <button class="pill-button" data-id="install" type="button" hidden></button>
         <button class="round-button" data-id="help" type="button" aria-label="วิธีเล่น">${ICONS.help}</button>
         <button class="round-button" data-id="settings" type="button" aria-label="ตั้งค่า">${ICONS.gear}</button>
       </nav>
     </header>
     <section class="gun-info" aria-live="polite"><h1></h1><dl class="stats"></dl></section>
     <footer class="bottombar">
       <fieldset class="skins"><legend>สีปืน</legend>
         ${skins
           .map(
             (id) => `<label style="--shell:${SKIN_COLORS[id].shell};--frame:${SKIN_COLORS[id].frame};--glow:${SKIN_COLORS[id].glow}">
               <input type="radio" name="skin" value="${id}" aria-label="${SKINS[id]}" /><i></i></label>`,
           )
           .join('')}
       </fieldset>
       <button class="main-button big" data-id="play" type="button">เล่น</button>
     </footer>`,
  );
  const showInfo = () => {
    const { name, magazine, body, head, reloadMs, cooldownMs, auto } = GUNS[settings.gun];
    const stat = (label: string, value: string, unit = '') => `<div><dt>${label}</dt><dd>${value}<small>${unit}</small></dd></div>`;
    el.querySelector('.gun-info h1')!.textContent = name;
    el.querySelector('.stats')!.innerHTML =
      stat('โดนตัว', `-${body}`) + stat('โดนหัว', `-${head}`) + stat('กระสุน', String(magazine), 'นัด') +
      stat(auto ? 'ยิงรัว' : 'ยิงได้', (1000 / cooldownMs).toFixed(1), 'นัด/วิ') + stat('รีโหลด', (reloadMs / 1000).toFixed(1), 'วิ');
  };
  const strip = gunStrip(settings.gun, settings.skin, (id) => {
    saveSettings({ gun: id });
    showInfo();
    // ให้ปุ่มเปลี่ยนก่อน โมเดลที่ยังไม่เคยเปิดใช้เวลาสร้างครู่หนึ่ง
    requestAnimationFrame(() => setTimeout(() => el.isConnected && gun?.setGun(settings.gun)));
  });
  el.querySelector('.bottombar')!.prepend(strip.el);
  showInfo();
  for (const input of el.querySelectorAll<HTMLInputElement>('input[name=skin]')) {
    input.checked = input.value === settings.skin;
    input.addEventListener('change', () => {
      const skin = input.value as Skin;
      saveSettings({ skin });
      gun?.setSkin(skin);
      strip.setSkin(skin);
    });
  }
  on(el, 'play', actions.play);
  on(el, 'settings', actions.settings);
  on(el, 'help', actions.help);
  on(el, 'install', actions.install);
  const showInstall = () => {
    const offer = installOffer();
    const pill = button(el, 'install');
    pill.hidden = offer === null;
    pill.innerHTML = offer === 'prompt' ? `${ICONS.install}ติดตั้งเกม` : `${ICONS.expand}เล่นเต็มจอ`;
  };
  watchInstallOffer(showInstall);
  showInstall();
  gun?.setGun(settings.gun);
  gun?.mount(el.querySelector('.gun-stand')!, 'showcase');
  // ถ่ายภาพการ์ดโหมดไว้ก่อน กดเล่นแล้วจะได้ไม่ต้องรอ
  setTimeout(() => el.isConnected && modePictures(gun), 500);
  return el;
}

// ---- เลือกโหมด ----

export function modesScreen(gun: GunView | null, onPractice: () => void, onDrones: () => void, onRooms: () => void, onBack: () => void): HTMLElement {
  const pictures = modePictures(gun);
  const mode = (id: ModePicture, title: string, text: string) =>
    `<button class="mode" data-id="${id}" type="button">
       <span class="mode-picture">${pictures ? `<img src="${pictures[id]}" alt="" />` : ''}</span>
       <span class="mode-text"><strong>${title}</strong><span>${text}</span></span>
       <span class="mode-go">${ICONS.go}</span></button>`;
  const el = screen(
    'modes',
    `<header class="modes-head">
       <button class="round-button" data-id="back" type="button" aria-label="กลับ">${ICONS.back}</button>
       <h1>เลือกโหมด</h1>
     </header>
     <div class="modes">
       ${mode('rooms', 'ห้องเพื่อน 2-4 คน', 'คนละเครื่อง คนสุดท้ายชนะ')}
       ${mode('drones', 'ยิงโดรน', 'เล่นคนเดียว หมุนตัวหาโดรน')}
       ${mode('practice', 'ซ้อมกับเพื่อน', 'เครื่องเดียว เล็งเพื่อนที่ยืนให้')}
     </div>`,
  );
  on(el, 'practice', onPractice);
  on(el, 'drones', onDrones);
  on(el, 'rooms', onRooms);
  on(el, 'back', onBack);
  return el;
}

// ---- กล่องโต้ตอบ ----

/** สวิตช์ตั้งค่า ใช้ทั้งในหน้าตั้งค่าและตอนพักเกม */
export function settingsList(onChange: () => void): HTMLElement {
  const list = document.createElement('div');
  list.className = 'switches';
  for (const [key, label] of [
    ['sound', 'เสียง'],
    ['vibrate', 'สั่น (เครื่องที่รองรับ)'],
    ['debug', 'แสดงข้อมูลดีบัก'],
  ] as const) {
    const row = document.createElement('label');
    row.innerHTML = `<span>${label}</span><input type="checkbox" role="switch" />`;
    const input = row.querySelector('input')!;
    input.checked = settings[key];
    input.addEventListener('change', () => {
      saveSettings({ [key]: input.checked });
      onChange();
    });
    list.append(row);
  }
  list.append(cameraChoice(onChange));
  return list;
}

function cameraChoice(onChange: () => void): HTMLElement {
  const set = document.createElement('fieldset');
  set.className = 'choice';
  set.innerHTML = `<legend>ความชัดกล้อง</legend>
    <div>${cameraChoices()
      .map((height) => `<label><input type="radio" name="camera" value="${height}"${height === settings.camera ? ' checked' : ''} /><span>${CAMERA_NAMES[height]}</span></label>`)
      .join('')}</div>
    <p>ยิ่งชัดยิ่งกินแบตและเครื่องร้อน ถ้าภาพกระตุกเกมลดให้เอง</p>`;
  set.addEventListener('change', (e) => {
    saveSettings({ camera: Number((e.target as HTMLInputElement).value) });
    onChange();
  });
  return set;
}

export function openDialog(title: string, body: Node | string, actions: [label: string, run: () => void][] = []): HTMLDialogElement {
  const dialog = document.createElement('dialog');
  dialog.className = 'panel sheet';
  const heading = document.createElement('h2');
  heading.innerHTML = TICKS;
  heading.append(title);
  dialog.append(heading);
  if (typeof body === 'string') dialog.insertAdjacentHTML('beforeend', body);
  else dialog.append(body);
  const row = document.createElement('div');
  row.className = 'foot';
  const buttons = actions.length > 0 ? actions : ([['ปิด', () => {}]] as typeof actions);
  buttons.forEach(([label, run], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = i === buttons.length - 1 ? 'main-button' : 'text-button';
    b.textContent = label;
    b.addEventListener('click', () => {
      dialog.close();
      run();
    });
    row.append(b);
  });
  dialog.append(row);
  dialog.addEventListener('close', () => dialog.remove());
  document.querySelector('#app')!.append(dialog);
  dialog.showModal();
  return dialog;
}

export const HELP_HTML = `<ol class="help">
  <li>ถือเครื่องแนวนอน ให้เห็นหัวและไหล่ของเพื่อนในภาพ</li>
  <li>วางเป้ากลางจอทับตัวเพื่อน เป้าเปลี่ยนสีเมื่อยิงโดนได้</li>
  <li>เลือกปืนที่หน้าแรกหรือในห้องรอ ปืนกลมือกับไรเฟิลกดค้างแล้วยิงรัว</li>
  <li>กดยิง ถ้าเป้าอยู่ไกลให้กดปุ่มเล็งค้างไว้เพื่อซูม ปล่อยแล้วกลับปกติ</li>
  <li>กระสุนหมดแล้วกดรีโหลด</li>
  <li>ห้องเพื่อน: คนหนึ่งสร้างห้อง ที่เหลือใส่รหัส 4 ตัว เล่นได้ 2-4 คน</li>
  <li>เจ้าของห้องเลือกกติกา: จับเวลา 3 หรือ 5 นาที ใครเก็บได้มากสุดชนะ หรือชีวิตเดียว ออกแล้วออกเลย เล่นเดี่ยวหรือเป็นทีมก็ได้</li>
  <li>ตอนนับถอยหลังในห้อง ให้หันกล้องหากัน เกมจะหาทิศของทุกเครื่องเองแล้วรู้ว่ายิงโดนใคร ถือเครื่องไว้หน้าอกจะแม่นที่สุด</li>
  <li>โดนยิงแล้วมีแถบส้มขึ้นรอบเป้า บอกว่ายิงมาจากทางไหน</li>
  <li>เลือดเหลือไม่ถึงครึ่ง จะมีกล่องยาลอยอยู่ทางซ้ายหรือขวา หันตามลูกศรแล้วยิงเพื่อเติมเลือด</li>
  <li>ยิงโดรน: หมุนเครื่องตามลูกศร ยิงที่ตาแรงกว่ายิงตัว</li></ol>`;

export const HOME_SCREEN_HTML = `<p>iPhone ซ่อนแถบ Safari ให้เฉพาะเว็บที่เปิดจากหน้าจอโฮม</p>
<ol class="help">
  <li>กดปุ่มแชร์ ${ICONS.share} ของ Safari</li>
  <li>เลื่อนหา <b>เพิ่มไปยังหน้าจอโฮม</b> (Add to Home Screen)</li>
  <li>ถ้ามีตัวเลือก <b>เปิดเป็นเว็บแอป</b> (Open as Web App) ให้เปิดไว้ แล้วกดเพิ่ม</li>
  <li>เปิดเกมจากไอคอน <b>Real war</b> แล้วหมุนเครื่องเป็นแนวนอน</li></ol>`;

// ---- โหลดและปัญหา ----

export function loadingScreen(): { el: HTMLElement; say: (text: string) => void } {
  const el = screen(
    'loading',
    `<div class="loading-bar"><i></i></div><p role="status"></p>
     <p class="small">เล็งเฉพาะคนที่ตกลงเล่น และมองทางก่อนขยับ</p>`,
  );
  const status = el.querySelector('[role=status]')!;
  return { el, say: (text) => (status.textContent = text) };
}

export function problemScreen(title: string, help: string, retryLabel: string, onRetry: () => void, onHome: () => void): HTMLElement {
  const el = screen(
    'problem',
    `<section class="panel"><h1></h1><p></p>
     <div class="foot">
       <button class="text-button" data-id="home" type="button">กลับหน้าแรก</button>
       <button class="main-button" data-id="retry" type="button"></button>
     </div></section>`,
  );
  el.querySelector('h1')!.textContent = title;
  el.querySelector('p')!.textContent = help;
  button(el, 'retry').textContent = retryLabel;
  on(el, 'retry', onRetry);
  on(el, 'home', onHome);
  return el;
}

export const CAMERA_HELP: Record<CameraProblem, [title: string, help: string]> = {
  insecure: ['ต้องเปิดผ่าน HTTPS', 'เบราว์เซอร์ให้ใช้กล้องเฉพาะลิงก์ที่ขึ้นต้นด้วย https:// ตรวจลิงก์แล้วเปิดใหม่'],
  unsupported: ['เบราว์เซอร์นี้ใช้กล้องไม่ได้', 'ถ้าเปิดลิงก์จากในแอปแชต ให้เลือกเปิดด้วย Chrome หรือ Safari แทน'],
  denied: ['ยังไม่ได้อนุญาตให้ใช้กล้อง', 'เปิดการตั้งค่าของเว็บนี้ที่แถบที่อยู่ อนุญาตกล้อง แล้วลองอีกครั้ง'],
  missing: ['ไม่พบกล้อง', 'ตรวจว่าเครื่องนี้มีกล้องและไม่ได้ปิดไว้ในการตั้งค่า'],
  busy: ['แอปอื่นใช้กล้องอยู่', 'ปิดแอปกล้องหรือวิดีโอคอล แล้วลองอีกครั้ง'],
  unknown: ['เปิดกล้องไม่สำเร็จ', 'ปิดแท็บนี้แล้วเปิดใหม่ ถ้ายังไม่ได้ให้รีสตาร์ตเครื่อง'],
};
