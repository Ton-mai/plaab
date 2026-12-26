import type { Skin } from '../settings';

export interface SkinColors {
  /** เปลือกนอก */
  shell: string;
  /** โครง ด้ามจับ และลำกล้อง */
  frame: string;
  /** ไฟบอกกระสุนและปากกระบอก */
  glow: string;
  /** ลายพิมพ์บนเปลือก */
  print: string;
  /** เปลือกเป็นโลหะขัด */
  metal?: true;
}

export const SKIN_COLORS: Record<Skin, SkinColors> = {
  white: { shell: '#e9ebee', frame: '#1c1f22', glow: '#ff5314', print: '#1c1f22' },
  black: { shell: '#2b2f33', frame: '#0e1012', glow: '#ff5314', print: '#ff5314' },
  sand: { shell: '#c9ab7c', frame: '#26241f', glow: '#ff5314', print: '#2a2620' },
  orange: { shell: '#ff4d0d', frame: '#1c1f22', glow: '#ffffff', print: '#ffffff' },
  steel: { shell: '#7d868e', frame: '#1b1e22', glow: '#ff5314', print: '#14171a', metal: true },
  night: { shell: '#1f2c44', frame: '#0b0e14', glow: '#9fdcff', print: '#c9dcee' },
  forest: { shell: '#4c5a3e', frame: '#191c16', glow: '#ffb020', print: '#e3dfc8' },
  gold: { shell: '#f2b53a', frame: '#14120e', glow: '#ffffff', print: '#1a1408', metal: true },
};
