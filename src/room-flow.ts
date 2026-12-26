import { CONFIG } from './config';
import { career, record } from './career';
import { addRound, levelOf } from './core/career';
import type { GunView } from './gun/view';
import { createRoom, joinRoom, RoomError, type Room } from './net/room';
import type { RoomBooth } from './room-booth';
import { saveSettings, settings } from './settings';
import { cleanName } from './core/match';
import { entryScreen, JOIN_HELP, lobbyScreen, type LobbyScreen } from './ui/room-screens';
import { resultScreen } from './ui/results';
import { problemScreen } from './ui/screens';
import { BodySense } from './vision/body-sense';

export interface RoomFlowHost {
  show(el: HTMLElement): void;
  /** เปิดกล้องและเข้าเกม คืน null ถ้าเปิดไม่ได้ (แสดงหน้าปัญหาเองแล้ว) */
  openGame(room: Room, body: BodySense, retry: () => void, leave: () => void): Promise<RoomBooth | null>;
  closeGame(): void;
  /** กันจอดับตั้งแต่อยู่ในห้องรอ */
  keepAwake(): void;
  /** ขอใช้เซนเซอร์และเช็กว่าใช้ได้ไหม ต้องเรียกในจังหวะที่แตะปุ่ม */
  askSensors(): Promise<boolean>;
  /** ให้อนุญาตกล้องตั้งแต่ห้องรอ ทุกคนจะได้เริ่มพร้อมกัน */
  askCamera(): Promise<void>;
  /** เสียงและเต็มจอต้องขอตอนที่ผู้เล่นแตะปุ่ม */
  touched(): void;
  exit(): void;
}

/** ลำดับหน้าจอของห้อง: ตั้งชื่อ > ห้องรอ > เกม > สรุปผล > ห้องรอ */
export class RoomFlow {
  private room: Room | null = null;
  private body: BodySense | null = null;
  private lobby: LobbyScreen | null = null;
  private booth: RoomBooth | null = null;
  private opening = false;
  /** รอบที่เปิดเกมอยู่ */
  private round = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly gun: GunView | null,
    private readonly host: RoomFlowHost,
  ) {}

  /** หน้าตั้งชื่อและรหัส */
  enter(code = ''): void {
    let cancelled = false;
    const open = async (name: string, text: string, connect: () => Promise<Room>) => {
      // ต้องขอก่อนเต็มจอ เพราะเต็มจออาจใช้สิทธิ์จากการแตะครั้งนี้ไป
      const sensors = this.host.askSensors();
      this.host.touched();
      saveSettings({ name: cleanName(name) });
      entry.busy(text);
      try {
        const room = await connect();
        if (cancelled) return room.leave();
        this.begin(room);
        void sensors.then((works) => {
          room.setCompass(works);
          // iPhone ต้องได้อนุญาตก่อนจึงฟังเซนเซอร์ได้
          if (this.room !== room) return;
          this.body?.start();
          // ถามทีละเรื่อง หน้าต่างขออนุญาตจะได้ไม่ซ้อนกัน
          void this.host.askCamera();
        });
      } catch (error) {
        console.warn(error);
        entry.problem(JOIN_HELP[error instanceof RoomError ? error.problem : 'network']);
      }
    };
    const entry = entryScreen(settings.name, code, {
      create: (name) => void open(name, 'กำลังเปิดห้อง', () => createRoom(name)),
      join: (roomCode, name) => void open(name, `กำลังเข้าห้อง ${roomCode}`, () => joinRoom(roomCode, name)),
      back: () => {
        cancelled = true;
        this.host.exit();
      },
    });
    this.host.show(entry.el);
  }

  /** อยู่ในห้องอยู่ไหม */
  get active(): boolean {
    return this.room !== null;
  }

  /** ออกจากห้องโดยไม่เปลี่ยนหน้า */
  leave(): void {
    clearTimeout(this.timer);
    this.room?.leave();
    this.room = null;
    this.body?.stop();
    this.body = null;
    this.lobby = null;
    this.booth = null;
    this.host.closeGame();
  }

  private begin(room: Room): void {
    this.room = room;
    this.body = new BodySense();
    this.host.keepAwake();
    room.listener = {
      changed: () => this.follow(),
      event: (event) => this.booth?.onEvent(event),
      sense: (id, sense) => this.booth?.onSense(id, sense),
      closed: (reason) => {
        this.leave();
        const [title, help] =
          reason === 'host-left'
            ? ['เจ้าของห้องปิดห้องแล้ว', 'ให้ใครสักคนสร้างห้องใหม่ แล้วเข้าด้วยรหัสใหม่']
            : ['หลุดจากห้อง', 'ต่อกลับไม่ทันเวลา ตรวจ Wi-Fi แล้วเข้าห้องด้วยรหัสเดิม ถ้าไม่พบห้อง แปลว่าเจ้าของห้องหลุด'];
        this.host.show(problemScreen(title, help, 'เข้าห้องอีกครั้ง', () => this.enter(reason === 'lost' ? room.code : ''), () => this.host.exit()));
      },
    };
    if (room.isHost) room.setRules(settings.rules);
    this.tellLevel(room);
    this.showLobby(room);
    this.follow();
  }

  private tellLevel(room: Room): void {
    room.setLevel(levelOf(career.xp).level);
  }

  /** ให้หน้าจอตรงกับสถานะห้อง */
  private follow(): void {
    const { room } = this;
    if (!room) return;
    if (room.state.phase !== 'lobby') {
      clearTimeout(this.timer);
      this.timer = undefined;
      // เจ้าของห้องเริ่มรอบใหม่ก่อนที่เครื่องนี้จะกลับห้องรอ
      if (this.booth && this.round !== room.state.round) this.booth = null;
      if (!this.booth && !this.opening) void this.openGame(room);
      return;
    }
    if (this.booth && this.timer === undefined) {
      this.booth.finish();
      const result = room.state;
      const mine = result.players.find((p) => p.id === room.me)?.score;
      // ออกกันหมดก่อนเริ่มยิงไม่นับ
      const progress = result.winners && mine ? record((now) => addRound(now, mine, result.winners!.includes(room.me))) : null;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.booth = null;
        this.host.closeGame();
        if (progress) this.host.show(resultScreen(result, room.me, progress, () => this.showLobby(room)));
        else this.showLobby(room);
      }, CONFIG.room.resultMs);
      // เครื่องเจ้าของห้องเรียก follow ซ้ำทันทีที่บอก ต้องตั้งเวลาไว้ก่อน ไม่อย่างนั้นรอบเดียวถูกนับไม่รู้จบ
      if (progress) this.tellLevel(room);
    }
    this.lobby?.update();
  }

  private async openGame(room: Room): Promise<void> {
    this.opening = true;
    this.lobby = null;
    this.round = room.state.round;
    const booth = await this.host.openGame(
      room,
      this.body!,
      () => void this.openGame(room),
      () => {
        this.leave();
        this.host.exit();
      },
    );
    this.opening = false;
    if (this.room !== room) {
      this.host.closeGame();
      return;
    }
    if (!booth) return;
    this.booth = booth;
    this.follow();
  }

  private showLobby(room: Room): void {
    this.lobby = lobbyScreen(this.gun, room, {
      start: () => {
        this.host.touched();
        room.start();
      },
      pick: (id) => {
        saveSettings({ gun: id });
        room.setGun(id);
      },
      rules: (change) => {
        const rules = { ...room.state.rules, ...change };
        saveSettings({ rules });
        room.setRules(rules);
      },
      skill: (id) => {
        saveSettings({ skill: id });
        room.setSkill(id);
      },
      team: (team) => room.setTeam(team),
      share: () => share(room.code),
      leave: () => {
        this.leave();
        this.host.exit();
      },
    });
    this.host.show(this.lobby.el);
    // บอกทุกครั้งที่กลับห้องรอ เผื่อเปลี่ยนปืนพอดีกับตอนที่เกมเริ่ม
    room.setGun(settings.gun);
    room.setSkill(settings.skill);
  }
}

/** คืนข้อความบนปุ่ม */
async function share(code: string): Promise<string> {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('room', code);
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Real war', text: `เข้าห้อง Real war รหัส ${code}`, url: url.href });
      return 'ส่งลิงก์';
    }
    await navigator.clipboard.writeText(url.href);
    return 'คัดลอกแล้ว';
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'ส่งลิงก์' : 'ใช้รหัสแทน';
  }
}
