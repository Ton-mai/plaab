import { CONFIG } from '../config';
import { startProblem } from '../core/match';
import { CODE_LENGTH, cleanCode } from '../core/room-code';
import { SHIRTS, tooSimilar, type Shirt } from '../core/shirts';
import type { GunView } from '../gun/view';
import type { JoinProblem, Room } from '../net/room';
import { ICONS, TICKS } from './art';
import { playerPicture } from './pictures';
import { button, on, screen } from './screens';

// ---- สร้างหรือเข้าห้อง ----

export interface EntryActions {
  create: (name: string) => void;
  join: (code: string, name: string) => void;
  back: () => void;
}

export interface EntryScreen {
  el: HTMLElement;
  busy(text: string): void;
  problem(text: string): void;
}

export function entryScreen(name: string, code: string, actions: EntryActions): EntryScreen {
  const el = screen(
    'entry',
    `<header class="modes-head">
       <button class="round-button" data-id="back" type="button" aria-label="กลับ">${ICONS.back}</button>
       <h1>ห้องเพื่อน 2-4 คน</h1>
     </header>
     <section class="panel entry">
       <label class="field"><span>ชื่อของคุณ</span>
         <input name="name" type="text" maxlength="${CONFIG.room.maxNameLength}" autocomplete="off" enterkeyhint="done" placeholder="เช่น ต้น" /></label>
       <div class="entry-ways">
         <div>
           <h2>${TICKS}เปิดห้องใหม่</h2>
           <p>เครื่องนี้เป็นเจ้าของห้องและคนตัดสิน</p>
           <button class="main-button" data-id="create" type="button">สร้างห้อง</button>
         </div>
         <form>
           <h2>${TICKS}เข้าห้องเพื่อน</h2>
           <input name="code" type="text" aria-label="รหัสห้อง ${CODE_LENGTH} ตัว" placeholder="รหัส" autocomplete="off"
             autocapitalize="characters" spellcheck="false" enterkeyhint="go" />
           <button class="main-button" data-id="join" type="submit">เข้าห้อง</button>
         </form>
       </div>
       <p class="entry-status" role="status">ทุกคนใช้มือถือของตัวเอง ต่อ Wi-Fi เดียวกันจะลื่นที่สุด</p>
     </section>`,
  );
  const nameInput = el.querySelector<HTMLInputElement>('[name=name]')!;
  const codeInput = el.querySelector<HTMLInputElement>('[name=code]')!;
  const status = el.querySelector<HTMLElement>('.entry-status')!;
  nameInput.value = name;
  codeInput.value = code;
  let waiting = false;
  const refresh = () => {
    button(el, 'create').disabled = waiting;
    button(el, 'join').disabled = waiting || cleanCode(codeInput.value).length < CODE_LENGTH;
  };
  codeInput.addEventListener('input', (e) => {
    // คีย์บอร์ดบางตัวยังประกอบคำอยู่ แก้ข้อความตอนนั้นแล้วตัวอักษรจะซ้ำ
    if (!(e as InputEvent).isComposing) codeInput.value = cleanCode(codeInput.value);
    refresh();
  });
  el.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!button(el, 'join').disabled) actions.join(cleanCode(codeInput.value), nameInput.value);
  });
  on(el, 'create', () => actions.create(nameInput.value));
  on(el, 'back', actions.back);
  refresh();
  return {
    el,
    busy(text) {
      waiting = true;
      status.textContent = text;
      delete status.dataset.tone;
      refresh();
    },
    problem(text) {
      waiting = false;
      status.textContent = text;
      status.dataset.tone = 'bad';
      refresh();
    },
  };
}

export const JOIN_HELP: Record<JoinProblem, string> = {
  'not-found': 'ไม่พบห้องนี้ ตรวจรหัสอีกครั้ง และให้เจ้าของห้องเปิดหน้าห้องค้างไว้',
  full: `ห้องเต็มแล้ว เล่นได้ไม่เกิน ${CONFIG.room.maxPlayers} คน`,
  playing: 'ห้องนี้กำลังเล่นอยู่ รอจบเกมแล้วเข้าใหม่',
  version: 'เกมคนละเวอร์ชันกับเจ้าของห้อง ปิดแล้วเปิดเกมใหม่ทั้งสองเครื่อง',
  network: 'ต่อไม่สำเร็จ ตรวจอินเทอร์เน็ต ให้ทุกเครื่องต่อ Wi-Fi เดียวกัน แล้วลองใหม่',
  unsupported: 'เบราว์เซอร์นี้เล่นหลายเครื่องไม่ได้ เปิดด้วย Chrome หรือ Safari รุ่นล่าสุด',
};

// ---- ห้องรอ ----

export interface LobbyActions {
  start: () => void;
  shirt: (shirt: Shirt) => void;
  share: () => Promise<string>;
  leave: () => void;
}

export interface LobbyScreen {
  el: HTMLElement;
  update(): void;
}

export function lobbyScreen(gun: GunView | null, room: Room, actions: LobbyActions): LobbyScreen {
  const shirts = Object.entries(SHIRTS) as [Shirt, (typeof SHIRTS)[Shirt]][];
  const el = screen(
    'lobby',
    `<header class="lobby-head">
       <button class="round-button" data-id="leave" type="button" aria-label="ออกจากห้อง">${ICONS.back}</button>
       <p class="code" aria-label="รหัสห้อง ${[...room.code].join(' ')}"><span>รหัสห้อง</span>${[...room.code].map((c) => `<b>${c}</b>`).join('')}</p>
       <button class="pill-button" data-id="share" type="button">${ICONS.share}<span>ส่งลิงก์</span></button>
       ${room.isHost ? '<button class="main-button" data-id="start" type="button">เริ่มเกม</button>' : ''}
     </header>
     <ul class="seats"></ul>
     <footer class="lobby-foot">
       <fieldset class="shirts"><legend>เสื้อคุณสีอะไร</legend>
         ${shirts.map(([id, s]) => `<label style="--shirt:${s.shades[0]}"><input type="radio" name="shirt" value="${id}" aria-label="${s.label}" /><i></i></label>`).join('')}
       </fieldset>
       <p class="lobby-status" role="status"></p>
     </footer>`,
  );
  on(el, 'leave', actions.leave);
  if (room.isHost) on(el, 'start', actions.start);
  on(el, 'share', () => void actions.share().then((text) => (button(el, 'share').querySelector('span')!.textContent = text)));
  for (const input of el.querySelectorAll<HTMLInputElement>('[name=shirt]')) {
    input.addEventListener('change', () => actions.shirt(input.value as Shirt));
  }

  const seats = el.querySelector('.seats')!;
  const status = el.querySelector<HTMLElement>('.lobby-status')!;
  let shown = '';
  const seat = (index: number): HTMLElement => {
    const item = document.createElement('li');
    const player = room.state.players[index];
    if (!player) {
      item.className = 'seat empty';
      item.innerHTML = `${ICONS.person}<span>รอเพื่อน</span>`;
      return item;
    }
    const { winner } = room.state;
    item.className = 'seat';
    item.classList.toggle('offline', !player.online);
    const picture = playerPicture(gun, player.shirt);
    item.innerHTML = `<span class="seat-picture">${picture ? `<img src="${picture}" alt="" />` : ''}</span><strong></strong><span class="seat-note"></span>`;
    // ชื่อมาจากเครื่องอื่น ใส่เป็นข้อความเท่านั้น
    item.querySelector('strong')!.textContent = player.name;
    const shirt = player.shirt ? `เสื้อ${SHIRTS[player.shirt].label}` : 'ยังไม่เลือกสีเสื้อ';
    item.querySelector('.seat-note')!.textContent = player.online ? shirt : 'หลุด กำลังรอกลับมา';
    const tag = player.id === winner ? 'ผู้ชนะ' : player.id === room.me ? 'คุณ' : '';
    if (tag) {
      const badge = document.createElement('em');
      badge.textContent = tag;
      item.classList.toggle('winner', player.id === winner);
      item.append(badge);
    }
    return item;
  };

  const update = () => {
    const { players, winner } = room.state;
    const key = JSON.stringify([players, winner, room.connected]);
    if (key === shown) return;
    shown = key;
    seats.replaceChildren(...Array.from({ length: CONFIG.room.maxPlayers }, (_, i) => seat(i)));
    const mine = players.find((p) => p.id === room.me)?.shirt;
    for (const input of el.querySelectorAll<HTMLInputElement>('[name=shirt]')) input.checked = input.value === mine;
    const problem = startProblem(players);
    if (room.isHost) button(el, 'start').disabled = problem !== null;
    const [text, tone] = lobbyStatus(room, problem);
    status.textContent = text;
    status.dataset.tone = tone;
  };
  update();
  return { el, update };
}

function lobbyStatus(room: Room, problem: ReturnType<typeof startProblem>): [text: string, tone: 'plain' | 'bad'] {
  if (!room.connected) return ['สัญญาณหลุด กำลังต่อใหม่', 'bad'];
  const { players } = room.state;
  if (problem === 'few') return ['ส่งรหัสหรือลิงก์ให้เพื่อน เข้ามาอีกอย่างน้อย 1 คน', 'plain'];
  if (players.length > 2) {
    const waiting = players.find((p) => p.online && !p.shirt);
    if (waiting) return [waiting.id === room.me ? 'แตะเลือกสีเสื้อของคุณ' : `รอ ${waiting.name} เลือกสีเสื้อ`, 'plain'];
    for (const [i, a] of players.entries()) {
      const b = players.slice(i + 1).find((p) => p.shirt && a.shirt && tooSimilar(p.shirt, a.shirt));
      if (b) return [`เสื้อ ${a.name} กับ ${b.name} สีคล้ายกัน ยิงแล้วจะขึ้นเล็งไม่ชัด ควรเปลี่ยนตัวหนึ่ง`, 'bad'];
    }
  }
  if (!room.isHost) return ['พร้อมแล้ว รอเจ้าของห้องเริ่มเกม', 'plain'];
  return [players.length === 2 ? 'พร้อมเริ่ม เล่นสองคนไม่ต้องเลือกสีเสื้อ' : 'พร้อมเริ่ม', 'plain'];
}
