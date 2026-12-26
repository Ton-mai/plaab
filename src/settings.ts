import { CONFIG } from './config';
import { isGun, type GunId } from './core/guns';
import { cleanName } from './core/match';
import { DEFAULT_RULES, isMinutes, isMode, tidyRules, type Rules } from './core/rules';
import { isSkill, type SkillId } from './core/skills';

/** ค่าที่ผู้เล่นเลือกเอง จำไว้ในเครื่องนี้เท่านั้น (ค่าปรับสมดุลเกมอยู่ใน config.ts) */
export const SKINS = {
  white: 'ขาว',
  black: 'ดำ',
  sand: 'ทราย',
  orange: 'ส้ม',
  // สีที่ปลดล็อกตามเลเวล ดู career.skins ใน config.ts
  steel: 'เหล็ก',
  night: 'เที่ยงคืน',
  forest: 'พงไพร',
  gold: 'ทอง',
} as const;

export type Skin = keyof typeof SKINS;

/** ชื่อเรียกความชัดกล้องตามความสูงของภาพ ขนาดจริงอยู่ใน config.ts */
export const CAMERA_NAMES: Readonly<Record<number, string>> = { 720: 'HD', 1080: 'Full HD', 1440: '2K', 2160: '4K' };

/** ความชัดที่เครื่องนี้เลือกได้ จากเบาไปชัด */
export function cameraChoices(userAgent = navigator.userAgent): number[] {
  const limit = /iPhone|iPod/.test(userAgent) ? CONFIG.camera.maxHeightIphone : Infinity;
  return CONFIG.camera.sizes.map(([, height]) => height as number).filter((height) => height <= limit).reverse();
}

export interface Settings {
  gun: GunId;
  /** สกิลติดตัวในห้อง */
  skill: SkillId;
  skin: Skin;
  sound: boolean;
  vibrate: boolean;
  debug: boolean;
  /** ความสูงของภาพกล้องที่ขอ */
  camera: number;
  /** ชื่อที่ใช้ในห้อง */
  name: string;
  /** กติกาที่ใช้ล่าสุดตอนเป็นเจ้าของห้อง */
  rules: Rules;
  /** อ่านและตกลงข้อตกลงแล้ว ถามครั้งเดียวต่อเครื่อง */
  agreed: boolean;
  /** กล้องหลังตัวที่โฟกัสได้ null คือตัวที่ระบบให้มา undefined คือยังไม่เคยเลือก */
  lens?: string | null | undefined;
  /** เบราว์เซอร์รุ่นที่พิสูจน์แล้วว่าตัวตรวจจับบน GPU เห็นคน อัปเดตแล้วต้องพิสูจน์ใหม่ */
  gpuWorksOn?: string | undefined;
}

const KEY = 'plaab.settings';
const DEFAULTS: Settings = { gun: 'rifle', skill: 'shield', skin: 'white', sound: true, vibrate: true, debug: false, camera: 1080, name: '', rules: DEFAULT_RULES, agreed: false };

export function parseSettings(raw: string | null): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value === 'object' && value !== null) saved = value;
  } catch {
    // ข้อมูลเสีย ใช้ค่าเริ่มต้น
  }
  const flag = (key: 'sound' | 'vibrate' | 'debug' | 'agreed') => {
    const value = saved[key];
    return typeof value === 'boolean' ? value : DEFAULTS[key];
  };
  return {
    gun: isGun(saved.gun) ? saved.gun : DEFAULTS.gun,
    skill: isSkill(saved.skill) ? saved.skill : DEFAULTS.skill,
    skin: typeof saved.skin === 'string' && Object.hasOwn(SKINS, saved.skin) ? (saved.skin as Skin) : DEFAULTS.skin,
    sound: flag('sound'),
    vibrate: flag('vibrate'),
    debug: flag('debug'),
    camera: CONFIG.camera.sizes.some(([, height]) => height === saved.camera) ? (saved.camera as number) : DEFAULTS.camera,
    name: typeof saved.name === 'string' ? cleanName(saved.name) : DEFAULTS.name,
    rules: parseRules(saved.rules),
    agreed: flag('agreed'),
    lens: typeof saved.lens === 'string' || saved.lens === null ? saved.lens : undefined,
    gpuWorksOn: typeof saved.gpuWorksOn === 'string' ? saved.gpuWorksOn : undefined,
  };
}

function parseRules(raw: unknown): Rules {
  const { mode, minutes, teams } = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Rules, unknown>>;
  const { rules } = DEFAULTS;
  return tidyRules({ mode: isMode(mode) ? mode : rules.mode, minutes: isMinutes(minutes) ? minutes : rules.minutes, teams: typeof teams === 'boolean' ? teams : rules.teams });
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // โหมดส่วนตัวบางแบบปิด localStorage
  }
}

export const settings: Settings = parseSettings(typeof localStorage === 'undefined' ? null : read());

export function saveSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // จำไม่ได้ก็เล่นต่อได้
  }
}
