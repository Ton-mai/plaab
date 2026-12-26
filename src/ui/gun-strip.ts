import { GUN_IDS, GUNS, type GunId } from '../core/guns';
import type { Skin } from '../core/looks';

/** ภาพนิ่งของปืน ถ่ายจากโมเดลเดียวกับในเกม (tools/gun-photos.html) */
export const gunPicture = (id: GunId, skin: Skin) => `${import.meta.env.BASE_URL}guns/${id}-${skin}.webp`;

export interface GunStrip {
  el: HTMLElement;
  setSkin(skin: Skin): void;
}

/** แถบเลือกปืน ใช้ทั้งหน้าแรกและห้องรอ */
export function gunStrip(chosen: GunId, skin: Skin, onPick: (id: GunId) => void): GunStrip {
  const el = document.createElement('fieldset');
  el.className = 'guns';
  el.innerHTML = `<legend>เลือกปืน</legend>${GUN_IDS.map(
    (id) => `<label><input type="radio" name="gun" value="${id}"${id === chosen ? ' checked' : ''} />
      <span class="gun-card"><img src="${gunPicture(id, skin)}" alt="" width="240" height="96" /><b>${GUNS[id].name}</b></span></label>`,
  ).join('')}`;
  el.addEventListener('change', (e) => onPick((e.target as HTMLInputElement).value as GunId));
  return {
    el,
    setSkin(next) {
      el.querySelectorAll('img').forEach((img, i) => (img.src = gunPicture(GUN_IDS[i]!, next)));
    },
  };
}
