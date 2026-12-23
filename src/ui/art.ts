/** ชิ้นส่วนภาพของแบรนด์ วาดเองด้วย SVG */

/** เส้นโลโก้ ใช้ทั้งในหน้าเว็บและพิมพ์บนตัวปืน อยู่ในกรอบ 4 0 346 184 */
export const LOGO = {
  word: 'M24 78v78q0 14 14 14h6M62 78v78q0 14 14 14h6M108 78v78q0 14 14 14h28q14 0 14-14V34M192 92q5-16 24-16h6q24 0 24 24v70M246 122h-34q-20 0-20 20v8q0 20 18 20M274 78v78q0 14 14 14h28q14 0 14-14V78',
  bolt: 'M194 48V26l16-10v28l20-22v20l24-32',
};

/** โลโก้ "แปล๊บ" เส้นหนาเท่ากันทั้งคำ ไม้ตรีเป็นสายฟ้า */
export function logo(): string {
  return `<svg class="logo" viewBox="4 0 346 184" role="img" aria-label="แปล๊บ" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path stroke="#15181b" stroke-width="19" d="${LOGO.word}"/>
    <path stroke="#f04a0a" stroke-width="12" d="${LOGO.bolt}"/></svg>`;
}

/** ขีดเฉียงสามขีด ลายเดียวกับจอกระสุนบนปืน */
export const TICKS = '<svg class="ticks" viewBox="0 0 30 20" aria-hidden="true"><path d="M6 0h6L6 20H0zM15 0h6l-6 20H9zM24 0h6l-6 20h-6z"/></svg>';

export function crosshair(): string {
  const arm = 'M0-40v19';
  const bracket = 'M-30-19V-24L-24-30H-19';
  const turns = (body: string, offset = 0) => [0, 90, 180, 270].map((a) => `<g transform="rotate(${a + offset})">${body}</g>`).join('');
  return `<svg class="crosshair" viewBox="-50 -50 100 100" aria-hidden="true" fill="none">
    ${turns(`<path class="cross-edge thin" d="${bracket}"/><path class="cross-line thin" d="${bracket}"/>`)}
    ${turns(`<g class="cross-arm"><path class="cross-edge" d="${arm}"/><path class="cross-line" d="${arm}"/></g>`)}
    <circle class="cross-dot" r="2.6"/>
    <g class="cross-hit">${turns('<path class="cross-edge" d="M0-26v13"/><path class="cross-line" d="M0-26v13"/>', 45)}</g>
  </svg>`;
}

/** วงกระสุนรอบปุ่มยิง หนึ่งช่องต่อหนึ่งนัด */
export function ammoRing(count: number): string {
  const ring = (name: string) => `<circle class="${name}" r="46" pathLength="${count}" transform="rotate(-90)"/>`;
  return `<svg class="ammo-ring" viewBox="-50 -50 100 100" aria-hidden="true" fill="none">${ring('ring-back')}${ring('ring-lit')}</svg>`;
}

/** ช่องที่ยังมีกระสุน ค่า stroke-dasharray สำหรับ ring-lit */
export const ringDash = (lit: number, count: number) => `${'0.7 0.3 '.repeat(lit)}0 ${count}`;

const icon = (body: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  reload: icon('<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.8 3v4.6h-4.6"/>'),
  back: icon('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  camera: icon('<path d="M3 8.5h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13.5" r="3.4"/>'),
  person: icon('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="9" r="2.3"/><path d="M7.8 17q0-4 4.2-4t4.2 4"/>'),
  sound: icon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9q2 3 0 6M18.3 6.5q4 5.5 0 11"/>'),
  gear: icon('<path d="M4 7h7M17 7h3M4 17h3M13 17h7"/><circle cx="14" cy="7" r="2.6"/><circle cx="10" cy="17" r="2.6"/>'),
  pause: icon('<path d="M8.5 5.500v13M15.5 5.500v13"/>'),
  expand: icon('<path d="M9 4H4v5M15 4h5v5M20 15v5h-5M4 15v5h5"/>'),
  install: icon('<path d="M12 3.500v11M7.5 10.5 12 15l4.5-4.500M4.5 19.500h15"/>'),
  share: icon('<path d="M8 9.500H5.500V20.500h13V9.500H16M12 14.500V3.500M8.5 6.5 12 3l3.5 3.5"/>'),
  check: icon('<path d="M5 12.500l4.5 4.500L19 7.5"/>'),
  go: icon('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  scope: icon('<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
  bolt: icon('<path fill="currentColor" stroke-width="1.5" d="M13.5 3 6 13.500h5L10.5 21 18 10.500h-5z"/>'),
  ban: icon('<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'),
  home: icon('<path d="M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-5h4v5"/>'),
  warning: icon('<path d="M12 4 21 19.500H3zM12 10v4M12 16.800v.01"/>'),
  help: icon('<path d="M8.5 9q0-3.5 3.5-3.500t3.5 3.200q0 2-2 3-1.5.8-1.5 2.6"/><path d="M12 18.300v.01"/>'),
};

export const rotateIcon = `<svg class="rotate-icon" viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <rect class="rotate-phone" x="40" y="22" width="40" height="76" rx="7" stroke="#15181b" stroke-width="6"/>
  <path stroke="#f04a0a" stroke-width="6" d="M98 40a44 44 0 0 1 0 40M98 80l12-6M98 80l-5-12"/></svg>`;
