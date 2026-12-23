import { cleanName } from './core/match';

/** ค่าที่ผู้เล่นเลือกเอง จำไว้ในเครื่องนี้เท่านั้น (ค่าปรับสมดุลเกมอยู่ใน config.ts) */
export const SKINS = {
  white: 'ขาว',
  black: 'ดำ',
  orange: 'ส้ม',
} as const;

export type Skin = keyof typeof SKINS;

export interface Settings {
  skin: Skin;
  sound: boolean;
  vibrate: boolean;
  debug: boolean;
  /** ชื่อที่ใช้ในห้อง */
  name: string;
}

const KEY = 'plaab.settings';
const DEFAULTS: Settings = { skin: 'white', sound: true, vibrate: true, debug: false, name: '' };

export function parseSettings(raw: string | null): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value === 'object' && value !== null) saved = value;
  } catch {
    // ข้อมูลเสีย ใช้ค่าเริ่มต้น
  }
  const flag = (key: 'sound' | 'vibrate' | 'debug') => {
    const value = saved[key];
    return typeof value === 'boolean' ? value : DEFAULTS[key];
  };
  return {
    skin: typeof saved.skin === 'string' && Object.hasOwn(SKINS, saved.skin) ? (saved.skin as Skin) : DEFAULTS.skin,
    sound: flag('sound'),
    vibrate: flag('vibrate'),
    debug: flag('debug'),
    name: typeof saved.name === 'string' ? cleanName(saved.name) : DEFAULTS.name,
  };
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
