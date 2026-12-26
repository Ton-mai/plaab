import '@fontsource-variable/anuphan';
import './style.css';
import type { Booth } from './booth';
import { career, record } from './career';
import { DroneBooth } from './drone-booth';
import { DroneSky } from './drone-sky';
import { DroneView } from './drone/view';
import { FirstAid } from './first-aid';
import { Sound } from './fx/audio';
import { Game } from './game';
import { CONFIG } from './config';
import { addWaves, levelOf } from './core/career';
import { GUNS, type GunId } from './core/guns';
import { lookLevel } from './core/looks';
import { GunView } from './gun/view';
import { cleanCode } from './core/room-code';
import type { Room } from './net/room';
import { PeopleBooth } from './people-booth';
import { installOffer, promptInstall } from './pwa/install';
import { startOffline } from './pwa/offline';
import { Recorder } from './record/recorder';
import { RoomBooth } from './room-booth';
import { RoomFlow } from './room-flow';
import { saveSettings, settings } from './settings';
import { Clips } from './ui/clips';
import { careerScreen } from './ui/career';
import { lockerScreen } from './ui/locker';
import { Hud } from './ui/hud';
import { kitPicture } from './ui/pictures';
import { waveResultScreen } from './ui/results';
import { Overlay } from './ui/overlay';
import { lockZoom, onTap } from './ui/zoom-lock';
import {
  CAMERA_HELP, HELP_HTML, HOME_SCREEN_HTML, homeScreen, loadingScreen, modesScreen, openDialog, problemScreen, safetyScreen,
  settingsList, splashScreen,
} from './ui/screens';
import { askCameraPermission, Camera, CameraError } from './vision/camera';
import { createDetector, type Detector } from './vision/detector';
import { BodySense, hasCompass } from './vision/body-sense';
import { askMotionPermission } from './vision/motion';
import { installNetworkGuard } from './vision/network-guard';
import { WaveBooth } from './wave-booth';

installNetworkGuard();

const app = document.querySelector<HTMLElement>('#app')!;
const params = new URLSearchParams(location.search);
const sound = new Sound();
// สถิติหายหรือถูกล้าง ของที่ปลดล็อกไว้ใช้ไม่ได้แล้ว
const { level } = levelOf(career.xp);
if (lookLevel({ kind: 'skin', id: settings.skin }) > level) saveSettings({ skin: 'white' });
if (lookLevel({ kind: 'effect', id: settings.effect }) > level) saveSettings({ effect: 'spark' });
const gun = GunView.create(settings.gun, settings.skin, settings.effect);
/** สร้างตอนเข้าโหมดโดรนครั้งแรก */
let drones: DroneView | null = null;
/** ภาพห้องโชว์ ใช้เป็นพื้นหลังเมนู */
let backdrop: string | undefined;

/** ใช้ตัวตรวจจับเดิมซ้ำเมื่อออกแล้วเข้าใหม่ ไม่ต้องโหลดโมเดลอีก */
let detector: Promise<Detector> | null = null;
interface Session {
  game: Game;
  booth: Booth;
  camera: Camera;
  hud: Hud;
  recorder: Recorder;
  leave: () => void;
  paused: boolean;
  menu: HTMLDialogElement | null;
  unlockZoom: () => void;
}
let session: Session | null = null;
const clips = new Clips();
let wakeLock: WakeLockSentinel | null = null;

if (params.get('debug') === '1') settings.debug = true;
sound.setMuted(!settings.sound);

function show(el: HTMLElement): void {
  gun?.unmount();
  app.replaceChildren(el);
  if (detectorReady) keepOffline();
}

let detectorReady = false;

/** เก็บเกมลงเครื่องราว 31 MB ทำตอนอยู่ในเมนูหรือห้องรอ ระหว่างเล่นจะทำให้กระตุก */
function keepOffline(): void {
  detectorReady = true;
  if (!document.querySelector('.game')) void startOffline(onSplash);
}

/** ยังไม่เคยเก็บเกมลงเครื่อง ต้องโหลดตัวตรวจจับราว 26 MB */
const firstVisit = !navigator.serviceWorker?.controller;
const DETECTOR_NOTE = firstVisit ? 'กำลังเตรียมตัวตรวจจับคน ครั้งแรกโหลดนานหน่อย' : 'กำลังเตรียมตัวตรวจจับคน';

/** หน้าเปิดเกมยังไม่มีอะไรให้เสีย จึงโหลดหน้าใหม่เพื่ออัปเดตได้ */
const onSplash = () => document.querySelector('.screen-splash') !== null && clips.count === 0;

function loadDetector(): Promise<Detector> {
  detector ??= createDetector({
    delegate: params.get('delegate') === 'cpu' ? 'CPU' : undefined,
    forceMainThread: params.get('worker') === '0',
  }).then(
    (ready) => {
      // เปิดครั้งแรก: รอโมเดลโหลดเสร็จก่อนค่อยเก็บเกมลงเครื่อง จะได้ไม่แย่งเน็ตกัน
      keepOffline();
      return ready;
    },
    (error: unknown) => {
      detector = null;
      throw error;
    },
  );
  return detector;
}

// ---- ลำดับหน้าจอ: เปิดเกม > ข้อตกลง (ครั้งแรกครั้งเดียว) > หน้าแรก > เลือกโหมด > เกม ----

function goSplash(): void {
  gun?.unmount();
  // ต้องอยู่ในหน้าเว็บก่อน ปืนจึงวัดขนาดได้
  const el = splashScreen(gun, () => {
    sound.unlock();
    void enterLandscape();
    // เริ่มโหลดโมเดลก่อนถึงตอนใช้ ถ้าพลาดจะลองใหม่และบอกปัญหาตอนเข้าเกม
    loadDetector().catch(() => {});
    backdrop ??= gun?.backdrop();
    if (backdrop) document.documentElement.style.setProperty('--room', `url(${backdrop})`);
    if (settings.agreed) goIn();
    else show(safetyScreen(agree, goSplash));
  });
  app.replaceChildren(el);
}

function agree(): void {
  saveSettings({ agreed: true });
  goIn();
}

/** เปิดจากลิงก์ที่เพื่อนส่งมา ไปหน้าเข้าห้องเลย */
function goIn(): void {
  if (invited) rooms.enter(invited);
  else goHome();
}

function goHome(): void {
  endSession();
  gun?.unmount();
  app.replaceChildren(
    homeScreen(gun, career, {
      play: goModes,
      career: () => show(careerScreen(career, goHome)),
      locker: () => {
        gun?.unmount();
        app.replaceChildren(lockerScreen(gun, career, sound, goHome));
      },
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
  const play = (mode: SoloMode) => () => void startGame(mode);
  show(modesScreen(gun, career.bestScore, { rooms: () => rooms.enter(), waves: play('waves'), drones: play('drones'), practice: play('people') }, goHome));
}

/** รหัสห้องจากลิงก์เชิญ ใช้ครั้งเดียว */
let invited = cleanCode(params.get('room') ?? '');

const rooms = new RoomFlow(gun, {
  show,
  openGame: async (room, body, retry, leave) => (await openSession((hud, overlay, say, gunId) => openRoom(room, body, hud, overlay, say, gunId), CAMERA_BOOTH_HELP, retry, leave, null, myGuns(room))) as RoomBooth | null,
  closeGame: endSession,
  keepAwake: () => void keepAwake(),
  askSensors: () => askMotionPermission().then(() => hasCompass()),
  askCamera: () =>
    askCameraPermission().catch((error: unknown) => {
      console.error(error);
      const [title, help] = CAMERA_HELP[error instanceof CameraError ? error.problem : 'unknown'];
      openDialog(title, `<p>${help}</p>`);
    }),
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

type SoloMode = 'people' | 'drones' | 'waves';

type OpenBooth = (hud: Hud, overlay: Overlay, say: (text: string) => void, gun: GunId) => Promise<Booth>;

/** ปืนที่เจ้าของห้องรับรู้ ใช้ตามนั้น กระสุนและดาเมจจะได้ตรงกัน ไต่ปืนต้องเตรียมไว้ทุกกระบอก */
function myGuns({ state, me }: Room): readonly [GunId, ...GunId[]] {
  const first = state.players.find((p) => p.id === me)?.gun ?? settings.gun;
  return state.rules.mode === 'ladder' ? [first, ...CONFIG.room.ladder] : [first];
}

const CAMERA_BOOTH_HELP: [string, string] = [
  'โหลดตัวตรวจจับคนไม่สำเร็จ',
  'ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ถ้ายังไม่ได้ ให้อัปเดตเบราว์เซอร์เป็นรุ่นล่าสุด',
];
const DRONE_BOOTH_HELP: [string, string] = [
  'เครื่องนี้แสดงโดรน 3D ไม่ได้',
  'ปิดแท็บอื่นแล้วลองอีกครั้ง หรือเปิดการเร่งด้วยฮาร์ดแวร์ในเบราว์เซอร์',
];

/** เรียกจากการแตะปุ่มเสมอ เสียง เต็มจอ และเซนเซอร์ต้องขอในจังหวะนั้น */
async function startGame(mode: SoloMode): Promise<void> {
  sound.unlock();
  // ต้องขอก่อนเต็มจอ เพราะเต็มจออาจใช้สิทธิ์จากการแตะครั้งนี้ไป
  const motion = askMotionPermission();
  void enterLandscape();
  const retry = () => void startGame(mode);
  if (mode === 'people') await openSession(openPeople, CAMERA_BOOTH_HELP, retry, goModes, motion);
  else if (mode === 'drones') await openSession(openDrones, DRONE_BOOTH_HELP, retry, goModes, motion);
  else await openSession(openWaves, DRONE_BOOTH_HELP, retry, endWaves, motion);
}

/** แพ้หรือกดออกกลางทาง นับแต้มให้เหมือนกัน */
function endWaves(): void {
  const booth = session?.booth;
  const result = booth instanceof WaveBooth ? booth.result : null;
  // ยังไม่ได้ยิงเลย ไม่มีอะไรให้สรุป
  if (!result?.shots) return goModes();
  const progress = record((now) => addWaves(now, result));
  endSession();
  show(waveResultScreen(result, progress, () => void startGame('waves'), goModes));
}

/** เปิดกล้องและเริ่มเกม คืน null ถ้าไม่สำเร็จ โดยแสดงหน้าปัญหาให้แล้ว */
async function openSession(
  openBooth: OpenBooth,
  boothHelp: [string, string],
  retry: () => void,
  leave: () => void,
  motion: Promise<unknown> | null = null,
  [gunId, ...others]: readonly [GunId, ...GunId[]] = [settings.gun],
): Promise<Booth | null> {
  endSession();
  // วิดีโอต้องอยู่ในหน้าเว็บก่อนสั่งเล่น ไม่อย่างนั้นเบราว์เซอร์อาจยกเลิก หน้าโหลดจึงซ้อนทับเกมไว้
  const loading = loadingScreen();
  const hud = new Hud(gun, gunId);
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
  await Promise.all([gunId, ...others].map((id) => sound.prepare(id)).concat(overlay.rehearse(settings.effect)));
  let booth: Booth;
  try {
    booth = await openBooth(hud, overlay, loading.say, gunId);
  } catch (error) {
    console.error(error);
    camera.stop();
    show(problemScreen(...boothHelp, 'ลองอีกครั้ง', retry, leave));
    return null;
  }
  gun?.setGun(gunId);
  hud.mountGun();
  if (others.length > 0) {
    loading.say('กำลังเตรียมปืนทุกกระบอก');
    await gun?.prepare(others);
  }
  // ออกไปหน้าอื่นระหว่างรอ เช่น ห้องปิด
  if (!hud.root.isConnected) {
    camera.stop();
    return null;
  }

  const game = new Game(gunId, hud, overlay, booth, sound, settings.effect, pauseGame, () => camera.lower());
  booth.attach?.(game);
  const recorder = new Recorder(hud, gun, sound, game.paint, (reason) => void keepClip(reason));
  game.onScreen = (now, zoom, aim) => recorder.frame(now, zoom, aim);
  onTap(hud.recordButton, () => void toggleRecording());
  session = { game, booth, camera, hud, recorder, leave, paused: false, menu: null, unlockZoom: lockZoom(hud.root) };
  camera.onLost = () => cameraLost(retry, leave);
  loading.el.remove();
  game.setDebug(settings.debug);
  game.start();
  void keepAwake();
  return booth;
}

async function openRoom(room: Room, body: BodySense, hud: Hud, overlay: Overlay, say: (text: string) => void, gunId: GunId): Promise<Booth> {
  say(DETECTOR_NOTE);
  return new RoomBooth(hud, overlay, await loadDetector(), room, body, sound, gunId, new FirstAid(kitPicture(gun)));
}

async function openPeople(hud: Hud, overlay: Overlay, say: (text: string) => void, gunId: GunId): Promise<Booth> {
  say(DETECTOR_NOTE);
  return new PeopleBooth(hud.video, overlay, await loadDetector(), new BodySense(), GUNS[gunId]);
}

async function openDrones(hud: Hud, overlay: Overlay, say: (text: string) => void, gunId: GunId): Promise<Booth> {
  return new DroneBooth(hud, await openSky('practice', hud, overlay, say), GUNS[gunId]);
}

async function openWaves(hud: Hud, overlay: Overlay, say: (text: string) => void, gunId: GunId): Promise<Booth> {
  return new WaveBooth(hud, await openSky('waves', hud, overlay, say), GUNS[gunId], sound, endWaves);
}

async function openSky(mode: 'practice' | 'waves', hud: Hud, overlay: Overlay, say: (text: string) => void): Promise<DroneSky> {
  say('กำลังปล่อยโดรน');
  // ให้ข้อความขึ้นก่อน สร้างโมเดลครั้งแรกจอจะค้างครู่หนึ่ง
  await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
  drones ??= DroneView.create();
  if (!drones) throw new Error('ไม่มี WebGL');
  drones.prepare(mode);
  await drones.warmUp();
  return new DroneSky(hud, overlay, drones);
}

/** หยุดเกมไว้ระหว่างที่หน้าต่างนี้เปิดอยู่ ปิดด้วยปุ่มหรือปุ่มย้อนกลับของเครื่องก็กลับเข้าเกมเหมือนกัน */
function holdGame(open: (resume: () => void) => HTMLDialogElement | null): void {
  if (!session || session.paused) return;
  const current = session;
  current.paused = true;
  current.game.pause();
  current.recorder.pause();
  const resume = () => {
    if (session !== current) return;
    current.paused = false;
    current.menu = null;
    current.recorder.resume();
    current.game.start();
  };
  current.menu = open(resume);
  if (!current.menu) resume();
}

function pauseGame(): void {
  holdGame((resume) => {
    const dialog = pauseMenu(session!);
    dialog.addEventListener('close', resume);
    return dialog;
  });
}

function pauseMenu(current: Session): HTMLDialogElement {
  // ในห้อง คนอื่นยังเล่นอยู่ พักได้แค่จอของเรา
  const body = settingsList(applySettings);
  const status = document.createElement('p');
  status.className = 'device-status';
  status.textContent = [current.game.status(performance.now()), current.recorder.status].filter(Boolean).join('\n');
  if (clips.count > 0) {
    const open = Object.assign(document.createElement('button'), { type: 'button', className: 'small-button', textContent: 'ดูคลิปที่อัดไว้' });
    open.addEventListener('click', () => clips.show(() => (open.hidden = clips.count === 0)));
    body.prepend(open);
  }
  body.append(status);
  return openDialog(rooms.active ? 'คนอื่นยังเล่นอยู่' : 'พักเกม', body, [
    ['ออก', current.leave],
    ['เล่นต่อ', () => {}],
  ]);
}

// ---- อัดคลิป ----

const CLIP_KEPT = 'เก็บคลิปแล้ว บันทึกได้ตอนพัก';

async function toggleRecording(): Promise<void> {
  if (!session) return;
  const { recorder } = session;
  if (!recorder.active) {
    if (!recorder.start()) openDialog('เครื่องนี้อัดในเกมไม่ได้', '<p>ใช้ปุ่มบันทึกหน้าจอของเครื่องแทน แล้วกลับมาเล่นต่อได้เลย</p>');
    return;
  }
  // ในห้องคนอื่นยังยิงเราอยู่ ไม่เปิดหน้าต่างมาบังจอ
  if (rooms.active) await keepClip('');
  else {
    await storeClip(recorder);
    holdGame((resume) => clips.show(resume));
  }
}

/** หยุดอัดแล้วเก็บไว้ ให้บันทึกตอนพักหรือจบเกม */
async function keepClip(reason: string): Promise<void> {
  const current = session;
  if (!current?.recorder.active) return;
  const kept = await storeClip(current.recorder);
  if (kept) current.game.remind(`${reason} ${CLIP_KEPT}`.trim());
}

async function storeClip(recorder: Recorder): Promise<boolean> {
  if (!recorder.active) return false;
  const clip = await recorder.stop();
  if (clip) clips.add(clip);
  else session?.game.remind('อัดไม่สำเร็จ ลองใช้ปุ่มบันทึกหน้าจอของเครื่อง');
  return clip !== null;
}

/** ออกจากเกมแล้ว ถามเรื่องคลิปที่ยังไม่ได้บันทึก */
async function offerClips(recorder: Recorder): Promise<void> {
  await storeClip(recorder);
  if (!session) clips.show();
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
  const { game, camera, hud, recorder, unlockZoom, menu } = session;
  session = null;
  menu?.close();
  unlockZoom();
  camera.onLost = null;
  game.stop();
  // หยุดอัดก่อนปิดกล้อง ภาพสุดท้ายจะได้ไม่ดำ
  void offerClips(recorder);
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
  if (document.visibilityState !== 'visible') {
    // มือถือปิดกล้องและตัวอัดของแอปที่ไม่ได้เปิดอยู่ เก็บส่วนที่อัดแล้วไว้ก่อน
    void keepClip('');
    return;
  }
  if (session || rooms.active) void keepAwake();
  if (!session) return;
  if (clips.count > 0) session.game.remind(CLIP_KEPT);
  sound.unlock();
  const { camera } = session;
  camera.resume().catch(() => camera.onLost?.());
});

goSplash();
// เตรียมตัวตรวจจับตั้งแต่หน้าเปิดเกม ถึงตอนเข้าเกมจะได้ไม่ต้องรอ
setTimeout(() => loadDetector().catch(() => {}), 600);
// เคยเก็บเกมไว้แล้ว: เช็กเวอร์ชันใหม่ทันที
if (navigator.serviceWorker?.controller) void startOffline(onSplash);
