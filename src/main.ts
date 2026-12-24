import '@fontsource-variable/anuphan';
import './style.css';
import type { Booth } from './booth';
import { DroneBooth } from './drone-booth';
import { DroneView } from './drone/view';
import { FirstAid } from './first-aid';
import { Sound } from './fx/audio';
import { Game } from './game';
import { GUNS, type GunId, type GunSpec } from './core/guns';
import { GunView } from './gun/view';
import { cleanCode } from './core/room-code';
import type { Room } from './net/room';
import { PeopleBooth } from './people-booth';
import { installOffer, promptInstall } from './pwa/install';
import { startOffline } from './pwa/offline';
import { RoomBooth } from './room-booth';
import { RoomFlow } from './room-flow';
import { settings } from './settings';
import { Hud } from './ui/hud';
import { kitPicture } from './ui/pictures';
import { Overlay } from './ui/overlay';
import { lockZoom } from './ui/zoom-lock';
import {
  CAMERA_HELP, HELP_HTML, HOME_SCREEN_HTML, homeScreen, loadingScreen, modesScreen, openDialog, passesScreen, problemScreen,
  safetyScreen, settingsList, splashScreen,
} from './ui/screens';
import { askCameraPermission, Camera, CameraError } from './vision/camera';
import { createDetector, type Detector } from './vision/detector';
import { BodySense, hasCompass } from './vision/body-sense';
import { askMotionPermission } from './vision/motion';
import { installNetworkGuard } from './vision/network-guard';

installNetworkGuard();

const app = document.querySelector<HTMLElement>('#app')!;
const params = new URLSearchParams(location.search);
const sound = new Sound();
const gun = GunView.create(settings.gun, settings.skin);
/** สร้างตอนเข้าโหมดโดรนครั้งแรก */
let drones: DroneView | null = null;
/** ภาพห้องโชว์ ใช้เป็นพื้นหลังเมนู */
let backdrop: string | undefined;

/** ใช้ตัวตรวจจับเดิมซ้ำเมื่อออกแล้วเข้าใหม่ ไม่ต้องโหลดโมเดลอีก */
let detector: Promise<Detector> | null = null;
let session: { game: Game; booth: Booth; camera: Camera; hud: Hud; leave: () => void; paused: boolean; menu: HTMLDialogElement | null; unlockZoom: () => void } | null = null;
let wakeLock: WakeLockSentinel | null = null;

if (params.get('debug') === '1') settings.debug = true;
sound.setMuted(!settings.sound);

function show(el: HTMLElement): void {
  gun?.unmount();
  app.replaceChildren(el);
}

/** หน้าเปิดเกมยังไม่มีอะไรให้เสีย จึงโหลดหน้าใหม่เพื่ออัปเดตได้ */
const onSplash = () => document.querySelector('.screen-splash') !== null;

function loadDetector(): Promise<Detector> {
  detector ??= createDetector({
    delegate: params.get('delegate') === 'cpu' ? 'CPU' : undefined,
    forceMainThread: params.get('worker') === '0',
  }).then(
    (ready) => {
      // เปิดครั้งแรก: รอโมเดลโหลดเสร็จก่อนค่อยเก็บเกมลงเครื่อง จะได้ไม่แย่งเน็ตกัน
      void startOffline(onSplash);
      return ready;
    },
    (error: unknown) => {
      detector = null;
      throw error;
    },
  );
  return detector;
}

// ---- ลำดับหน้าจอ: เปิดเกม > ข้อตกลง > เตรียมเครื่อง > หน้าแรก > เลือกโหมด > เกม ----

function goSplash(): void {
  gun?.unmount();
  // ต้องอยู่ในหน้าเว็บก่อน ปืนจึงวัดขนาดได้
  const el = splashScreen(gun, () => {
    sound.unlock();
    void enterLandscape();
    goSafety();
  });
  app.replaceChildren(el);
}

function goSafety(): void {
  // เริ่มโหลดโมเดลระหว่างที่อ่านข้อตกลง ถ้าพลาดหน้าเตรียมเครื่องจะบอกเอง
  loadDetector().catch(() => {});
  backdrop ??= gun?.backdrop();
  if (backdrop) document.documentElement.style.setProperty('--room', `url(${backdrop})`);
  show(safetyScreen(() => void goPasses(), goSplash));
}

async function goPasses(): Promise<void> {
  const passes = passesScreen({
    allowCamera: () => void askCamera(),
    retryDetector: () => void watchDetector(),
    testSound: () => {
      sound.unlock();
      sound.fire(settings.gun);
    },
    // เปิดจากลิงก์ที่เพื่อนส่งมา ไปหน้าเข้าห้องเลย
    next: () => (invited ? rooms.enter(invited) : goHome()),
  });

  const askCamera = async () => {
    passes.setCamera('busy');
    try {
      await askCameraPermission();
      passes.setCamera('ready');
    } catch (error) {
      console.error(error);
      passes.setCamera('problem', error instanceof CameraError ? error.problem : 'unknown');
    }
  };
  const watchDetector = async () => {
    passes.setDetector('busy');
    try {
      await loadDetector();
      passes.setDetector('ready');
    } catch (error) {
      console.error(error);
      passes.setDetector('problem');
    }
  };

  passes.setCamera('todo');
  show(passes.el);
  void watchDetector();
  const permission = await cameraPermission();
  if (permission === 'granted') passes.setCamera('ready');
  else if (permission === 'denied') passes.setCamera('problem', 'denied');
}

async function cameraPermission(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: 'camera' as PermissionName })).state;
  } catch {
    return null; // เบราว์เซอร์ไม่บอก ให้ผู้เล่นกดขอเอง
  }
}

function goHome(): void {
  endSession();
  gun?.unmount();
  app.replaceChildren(
    homeScreen(gun, {
      play: goModes,
      settings: () => openDialog('ตั้งค่า', settingsList(applySettings)),
      help: () => openDialog('วิธีเล่น', HELP_HTML),
      install: () => {
        if (installOffer() === 'prompt') void promptInstall();
        else openDialog('เล่นเต็มจอบน iPhone', HOME_SCREEN_HTML);
      },
    }),
  );
}

function goModes(): void {
  invited = '';
  endSession();
  show(modesScreen(gun, () => void startGame('people'), () => void startGame('drones'), () => rooms.enter(), goHome));
}

/** รหัสห้องจากลิงก์เชิญ ใช้ครั้งเดียว */
let invited = cleanCode(params.get('room') ?? '');

const rooms = new RoomFlow(gun, {
  show,
  openGame: async (room, body, retry, leave) => (await openSession((hud, overlay, say, spec) => openRoom(room, body, hud, overlay, say, spec), CAMERA_BOOTH_HELP, retry, leave, null, myGun(room))) as RoomBooth | null,
  closeGame: endSession,
  keepAwake: () => void keepAwake(),
  askSensors: () => askMotionPermission().then(() => hasCompass()),
  touched: () => {
    sound.unlock();
    void enterLandscape();
  },
  exit: goModes,
});

function applySettings(): void {
  sound.setMuted(!settings.sound);
  session?.game.setDebug(settings.debug);
  session?.camera.applyChoice();
}

// ---- เกม ----

type OpenBooth = (hud: Hud, overlay: Overlay, say: (text: string) => void, gun: GunSpec) => Promise<Booth>;

/** ปืนที่เจ้าของห้องรับรู้ ใช้ตามนั้น กระสุนและดาเมจจะได้ตรงกัน */
const myGun = (room: Room): GunId => room.state.players.find((p) => p.id === room.me)?.gun ?? settings.gun;

const CAMERA_BOOTH_HELP: [string, string] = [
  'โหลดตัวตรวจจับคนไม่สำเร็จ',
  'ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ถ้ายังไม่ได้ ให้อัปเดตเบราว์เซอร์เป็นรุ่นล่าสุด',
];
const DRONE_BOOTH_HELP: [string, string] = [
  'เครื่องนี้แสดงโดรน 3D ไม่ได้',
  'ปิดแท็บอื่นแล้วลองอีกครั้ง หรือเปิดการเร่งด้วยฮาร์ดแวร์ในเบราว์เซอร์',
];

/** เรียกจากการแตะปุ่มเสมอ เสียง เต็มจอ และเซนเซอร์ต้องขอในจังหวะนั้น */
async function startGame(mode: 'people' | 'drones'): Promise<void> {
  sound.unlock();
  // ต้องขอก่อนเต็มจอ เพราะเต็มจออาจใช้สิทธิ์จากการแตะครั้งนี้ไป
  const motion = askMotionPermission();
  void enterLandscape();
  const retry = () => void startGame(mode);
  if (mode === 'drones') await openSession(openDrones, DRONE_BOOTH_HELP, retry, goModes, motion);
  else await openSession(openPeople, CAMERA_BOOTH_HELP, retry, goModes, motion);
}

/** เปิดกล้องและเริ่มเกม คืน null ถ้าไม่สำเร็จ โดยแสดงหน้าปัญหาให้แล้ว */
async function openSession(
  openBooth: OpenBooth,
  boothHelp: [string, string],
  retry: () => void,
  leave: () => void,
  motion: Promise<unknown> | null = null,
  gunId: GunId = settings.gun,
): Promise<Booth | null> {
  endSession();
  // วิดีโอต้องอยู่ในหน้าเว็บก่อนสั่งเล่น ไม่อย่างนั้นเบราว์เซอร์อาจยกเลิก หน้าโหลดจึงซ้อนทับเกมไว้
  const loading = loadingScreen();
  const hud = new Hud(gun, GUNS[gunId]);
  show(hud.root);
  app.append(loading.el);
  if (motion) {
    loading.say('กดอนุญาตถ้าเครื่องถามเรื่องการเคลื่อนไหว');
    await motion;
  }

  loading.say('กำลังเปิดกล้อง');
  const camera = new Camera(hud.video);
  try {
    await camera.start();
  } catch (error) {
    console.error(error);
    const problem = error instanceof CameraError ? error.problem : 'unknown';
    show(problemScreen(...CAMERA_HELP[problem], 'ลองอีกครั้ง', retry, leave));
    return null;
  }

  const overlay = new Overlay(hud.canvas);
  let booth: Booth;
  try {
    booth = await openBooth(hud, overlay, loading.say, GUNS[gunId]);
  } catch (error) {
    console.error(error);
    camera.stop();
    show(problemScreen(...boothHelp, 'ลองอีกครั้ง', retry, leave));
    return null;
  }
  // ออกไปหน้าอื่นระหว่างรอ เช่น ห้องปิด
  if (!hud.root.isConnected) {
    camera.stop();
    return null;
  }

  const game = new Game(gunId, hud, overlay, booth, sound, pauseGame, () => camera.lower());
  booth.attach?.(game);
  session = { game, booth, camera, hud, leave, paused: false, menu: null, unlockZoom: lockZoom(hud.root) };
  camera.onLost = () => cameraLost(retry, leave);
  gun?.setGun(gunId);
  hud.mountGun();
  loading.el.remove();
  game.setDebug(settings.debug);
  game.start();
  void keepAwake();
  return booth;
}

async function openRoom(room: Room, body: BodySense, hud: Hud, overlay: Overlay, say: (text: string) => void, spec: GunSpec): Promise<Booth> {
  say('กำลังเตรียมตัวตรวจจับคน');
  return new RoomBooth(hud, overlay, await loadDetector(), room, body, sound, spec, new FirstAid(kitPicture(gun)));
}

async function openPeople(hud: Hud, overlay: Overlay, say: (text: string) => void, spec: GunSpec): Promise<Booth> {
  say('กำลังเตรียมตัวตรวจจับคน');
  return new PeopleBooth(hud.video, overlay, await loadDetector(), new BodySense(), spec);
}

async function openDrones(hud: Hud, overlay: Overlay, say: (text: string) => void, spec: GunSpec): Promise<Booth> {
  say('กำลังปล่อยโดรน');
  drones ??= DroneView.create();
  if (!drones) throw new Error('ไม่มี WebGL');
  await drones.warmUp();
  return new DroneBooth(hud, overlay, drones, spec);
}

function pauseGame(): void {
  if (!session || session.paused) return;
  const current = session;
  current.paused = true;
  current.game.pause();
  // ในห้อง คนอื่นยังเล่นอยู่ พักได้แค่จอของเรา
  const body = settingsList(applySettings);
  const status = document.createElement('p');
  status.className = 'device-status';
  status.textContent = current.booth.status?.(performance.now()) ?? '';
  if (status.textContent) body.append(status);
  const dialog = openDialog(rooms.active ? 'คนอื่นยังเล่นอยู่' : 'พักเกม', body, [
    ['ออก', current.leave],
    ['เล่นต่อ', () => {}],
  ]);
  current.menu = dialog;
  // ปิดด้วยปุ่มเล่นต่อหรือปุ่มย้อนกลับของเครื่องก็กลับเข้าเกมเหมือนกัน
  dialog.addEventListener('close', () => {
    if (session !== current) return;
    current.paused = false;
    current.menu = null;
    current.game.start();
  });
}

function cameraLost(retry: () => void, leave: () => void): void {
  if (!session) return;
  endSession();
  show(
    problemScreen(
      'กล้องหยุดทำงาน',
      'อาจมีสายเข้าหรือแอปอื่นใช้กล้อง เปิดกล้องอีกครั้งเพื่อเล่นต่อ',
      'เปิดกล้องอีกครั้ง',
      retry,
      leave,
    ),
  );
}

function endSession(): void {
  closeSession();
  // ห้องรอยังต้องเปิดจอค้างไว้ ถ้าเครื่องเจ้าของห้องล็อกจอ ทุกคนจะหลุด
  if (rooms.active) return;
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
}

function closeSession(): void {
  if (!session) return;
  const { game, camera, hud, unlockZoom, menu } = session;
  session = null;
  menu?.close();
  unlockZoom();
  camera.onLost = null;
  game.stop();
  camera.stop();
  hud.destroy();
}

/** Android: เต็มจอและล็อกแนวนอน iPhone ทำไม่ได้ จึงใช้ข้อความให้หมุนเครื่องแทน */
async function enterLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    // ไม่รองรับหรือถูกปฏิเสธ เล่นต่อได้ตามปกติ
  }
}

async function keepAwake(): Promise<void> {
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    // แบตต่ำหรือไม่รองรับ จออาจดับเอง
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (session || rooms.active) void keepAwake();
  if (!session) return;
  sound.unlock();
  const { camera } = session;
  camera.resume().catch(() => camera.onLost?.());
});

goSplash();
// เคยเก็บเกมไว้แล้ว: เช็กเวอร์ชันใหม่ทันที
if (navigator.serviceWorker?.controller) void startOffline(onSplash);
