import { CONFIG } from '../config';
import { GUNS, type GunId } from '../core/guns';
import { startProblem } from '../core/match';
import { CODE_LENGTH, cleanCode } from '../core/room-code';
import type { GunView } from '../gun/view';
import type { JoinProblem, Room } from '../net/room';
import { ICONS, TICKS } from './art';
import { gunPicture, gunStrip } from './gun-strip';
import { settings } from '../settings';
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
  pick: (id: GunId) => void;
  share: () => Promise<string>;
  leave: () => void;
}

export interface LobbyScreen {
  el: HTMLElement;
  update(): void;
}

export function lobbyScreen(gun: GunView | null, room: Room, actions: LobbyActions): LobbyScreen {
  const el = screen(
    'lobby',
    `<header class="lobby-head">
       <button class="round-button" data-id="leave" type="button" aria-label="ออกจากห้อง">${ICONS.back}</button>
       <p class="code" aria-label="รหัสห้อง ${[...room.code].join(' ')}"><span>รหัสห้อง</span>${[...room.code].map((c) => `<b>${c}</b>`).join('')}</p>
       <button class="pill-button" data-id="share" type="button">${ICONS.share}<span>ส่งลิงก์</span></button>
       ${room.isHost ? '<button class="main-button" data-id="start" type="button">เริ่มเกม</button>' : ''}
     </header>
     <ul class="seats"></ul>
     <footer class="lobby-foot"><p class="lobby-status" role="status"></p></footer>`,
  );
  el.querySelector('.lobby-foot')!.prepend(gunStrip(settings.gun, settings.skin, actions.pick).el);
  on(el, 'leave', actions.leave);
  if (room.isHost) on(el, 'start', actions.start);
  on(el, 'share', () => void actions.share().then((text) => (button(el, 'share').querySelector('span')!.textContent = text)));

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
    const picture = playerPicture(gun, index);
    item.innerHTML = `<span class="seat-picture">${picture ? `<img src="${picture}" alt="" />` : ''}</span><img class="seat-gun" src="${gunPicture(player.gun, 'black')}" alt="" /><strong></strong><span class="seat-note"></span>`;
    // ชื่อมาจากเครื่องอื่น ใส่เป็นข้อความเท่านั้น
    item.querySelector('strong')!.textContent = player.name;
    item.querySelector('.seat-note')!.textContent = !player.online ? 'หลุด กำลังรอกลับมา' : player.compass ? GUNS[player.gun].name : 'เซนเซอร์ปิดอยู่';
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
  if (problem === 'compass') {
    const blind = players.filter((p) => p.online && !p.compass);
    return blind.some((p) => p.id === room.me)
      ? ['เครื่องคุณปิดเซนเซอร์การเคลื่อนไหว ออกจากห้อง โหลดหน้านี้ใหม่ แล้วกดอนุญาต', 'bad']
      : [`เครื่องของ ${blind.map((p) => p.name).join(', ')} ปิดเซนเซอร์การเคลื่อนไหว ต้องเปิดทุกเครื่องจึงเริ่มได้`, 'bad'];
  }
  if (!room.isHost) return ['พร้อมแล้ว รอเจ้าของห้องเริ่มเกม', 'plain'];
  return ['พร้อมเริ่ม กดแล้วหันกล้องหากัน', 'plain'];
}
