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
}

export const SKIN_COLORS: Record<Skin, SkinColors> = {
  white: { shell: '#e9ebee', frame: '#1c1f22', glow: '#ff5314', print: '#1c1f22' },
  black: { shell: '#2b2f33', frame: '#0e1012', glow: '#ff5314', print: '#ff5314' },
  sand: { shell: '#c9ab7c', frame: '#26241f', glow: '#ff5314', print: '#2a2620' },
  orange: { shell: '#ff4d0d', frame: '#1c1f22', glow: '#ffffff', print: '#ffffff' },
};
