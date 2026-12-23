import { CONFIG } from '../config';
import { settings } from '../settings';

/** สั่น ถ้าเครื่องไม่รองรับ (เช่น Safari บน iPhone) จะข้ามไปเงียบ ๆ */
export function vibrate(kind: keyof typeof CONFIG.fx.vibrate): void {
  if (settings.vibrate && typeof navigator.vibrate === 'function') navigator.vibrate([...CONFIG.fx.vibrate[kind]]);
}
