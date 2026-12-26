import type { Skin } from '../core/looks';
import { patternOf, type PatternId } from './patterns';

export interface SkinColors {
  /** เปลือกนอก ถ้ามีลายใช้เป็นสีแทนในที่เล็ก ๆ */
  shell: string;
  /** โครง ด้ามจับ และลำกล้อง */
  frame: string;
  /** ไฟบอกกระสุนและปากกระบอก */
  glow: string;
  /** ลายพิมพ์บนเปลือก */
  print: string;
  /** เปลือกเป็นโลหะขัด */
  metal?: true;
  /** เคลือบเงา */
  gloss?: true;
  pattern?: PatternId;
}

export const SKIN_COLORS: Readonly<Record<Skin, SkinColors>> = {
  white: { shell: '#e9ebee', frame: '#1c1f22', glow: '#ff5314', print: '#1c1f22' },
  black: { shell: '#2b2f33', frame: '#0e1012', glow: '#ff5314', print: '#ff5314' },
  sand: { shell: '#c9ab7c', frame: '#26241f', glow: '#ff5314', print: '#2a2620' },
  orange: { shell: '#ff4d0d', frame: '#1c1f22', glow: '#ffffff', print: '#ffffff' },
  camo: { shell: '#6b6a48', frame: '#1c1d18', glow: '#ff5314', print: '#e9e6d2', pattern: 'camo' },
  steel: { shell: '#7d868e', frame: '#1b1e22', glow: '#ff5314', print: '#14171a', metal: true },
  carbon: { shell: '#2a2e32', frame: '#0c0e10', glow: '#ff5314', print: '#ff5314', gloss: true, pattern: 'carbon' },
  night: { shell: '#1f2c44', frame: '#0b0e14', glow: '#9fdcff', print: '#c9dcee' },
  tiger: { shell: '#ef7b1c', frame: '#15110d', glow: '#ffb020', print: '#fff4e2', pattern: 'tiger' },
  arctic: { shell: '#cfd6da', frame: '#262c32', glow: '#ff5314', print: '#15181b', pattern: 'arctic' },
  forest: { shell: '#4c5a3e', frame: '#191c16', glow: '#ffb020', print: '#e3dfc8' },
  circuit: { shell: '#12181d', frame: '#090c0f', glow: '#7fe6ff', print: '#bdf3ff', gloss: true, pattern: 'circuit' },
  gold: { shell: '#f2b53a', frame: '#14120e', glow: '#ffffff', print: '#1a1408', metal: true },
  lava: { shell: '#2a1a14', frame: '#0d0a09', glow: '#ff7a1a', print: '#ffd9a8', pattern: 'lava' },
};

const swatches = new Map<Skin, string>();

/** พื้นของปุ่มเลือกสกิน เป็นค่า background ของ CSS */
export function swatch(skin: Skin): string {
  const { shell, frame, glow, pattern } = SKIN_COLORS[skin];
  if (!swatches.has(skin)) {
    const cut = (from: string) => `linear-gradient(107deg, ${from} 72%, ${frame} 72.5% 88%, ${glow} 88.5%)`;
    if (!pattern) swatches.set(skin, cut(shell));
    else {
      const small = document.createElement('canvas');
      small.width = small.height = 160;
      small.getContext('2d')!.drawImage(patternOf(pattern).color, 0, 0, 160, 160);
      swatches.set(skin, `${cut('#0000')}, url(${small.toDataURL('image/webp', 0.85)}) 0 0 / 110px`);
    }
  }
  return swatches.get(skin)!;
}
