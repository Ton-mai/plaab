/** ชิ้นส่วนภาพของแบรนด์ วาดเองด้วย SVG */

/** ตัวหนังสือ REAL WAR มุมตัด 45 องศา ใช้ทั้งในหน้าเว็บและพิมพ์บนตัวปืน กรอบกว้าง 412 สูง 64 ก่อนเอียง */
export const WORDMARK = {
  path: 'M7 64V7H30L39 16V27L30 36H7M22 36L41 64M97 7H62V57H97M62 32H91M113 64V19L125 7H135L147 19V64M113 41H147M170 0V57H203M239 0V47L249 57H256L266 47V14M266 47L276 57H283L293 47V0M316 64V19L328 7H338L350 19V64M316 41H350M373 64V7H396L405 16V27L396 36H373M388 36L407 64',
  width: 412,
  height: 64,
  stroke: 14,
  /** เอียงเท่ารอยเกราะบนปืน (LEAN ใน src/gun/laser.ts) */
  lean: 0.31,
};

/** ปืนในเกมมองจากด้านข้าง พิกัดเดียวกับ src/gun/laser.ts คูณ 100 อยู่ในกรอบ -304 -112 584 284 */
const GUN = {
  frame: 'M-140-55L146-55L146-60L-140-60zM-130-60L-118-60L-118-67L-130-67zM-108.5-60L-96.5-60L-96.5-67L-108.5-67zM-87-60L-75-60L-75-67L-87-67zM-65.5-60L-53.5-60L-53.5-67L-65.5-67zM-44-60L-32-60L-32-67L-44-67zM-22.5-60L-10.5-60L-10.5-67L-22.5-67zM-1-60L11-60L11-67L-1-67zM20.5-60L32.5-60L32.5-67L20.5-67zM42-60L54-60L54-67L42-67zM63.5-60L75.5-60L75.5-67L63.5-67zM85-60L97-60L97-67L85-67zM106.5-60L118.5-60L118.5-67L106.5-67zM128-60L140-60L140-67L128-67zM-100-67L-100-74L-90-74L-90-100L-82-108L-42-108L-34-100L-34-67zM-80-74L-80-96L-76-100L-48-100L-44-96L-44-74zM156-55L186-48L180-60L176-74L170-74L164-60zM208-30L224-30L224-6L208-6zM224-40L232-43L242-43L242 7L232 7L224 4zM246-43L270-43L276-37L276 1L270 7L246 7zM252-30L268-30L268-24L252-24zM252-12L268-12L268-6L252-6zM-210-34L-166-34L-166-24L-210-24zM-210-10L-172-10L-172-2L-210-2zM-134 19L188 19L178 32L140 39L132 39L134 56L68 56L66 66L50 86L-50 86L-64 150L-74 168L-124 168L-128 146L-100 72L-112 39L-130 30zM-36 40L58 40L56 62L45 77L-40 77zM-103.8 89L-69.8 89L-68.2 83L-102.2 83zM-108.3 106L-74.3 106L-72.7 100L-106.7 100zM-112.8 123L-78.8 123L-77.2 117L-111.2 117zM-117.3 140L-83.3 140L-81.7 134L-115.7 134zM-112 31.5L-78 31.5L-78 26.5L-112 26.5z',
  armour: 'M-166-10L-150-43L-120-52L-44-52L-64.5 14L-150 14zM-37-52L99-52L78.5 14L-57.5 14zM-39.2-6.5L74.8-6.5L83.2-33.5L-30.8-33.5zM106-52L162-50L202-40L214-24L210-2L194 14L85.5 14zM113.9 0L126.9 0L138.1-36L125.1-36zM137.9 0L150.9 0L162.1-36L149.1-36zM161.9 0L174.9 0L186.1-36L173.1-36zM-210-44L-274-44L-284-34L-290 66L-280 78L-262 74L-220 10zM-234 0L-270 0L-273 52zM72 60L129 60L145 118L139 124L96 124z',
  glow: 'M-2 40L15 40L10 54L13 70L4 72L-3 56zM-29.4-11.5L-23.9-11.5L-18.6-28.5L-24.1-28.5zM-17.9-11.5L-12.4-11.5L-7.1-28.5L-12.6-28.5zM-6.4-11.5L-.9-11.5L4.4-28.5L-1.1-28.5zM5.1-11.5L10.6-11.5L15.9-28.5L10.4-28.5zM16.6-11.5L22.1-11.5L27.4-28.5L21.9-28.5zM28.1-11.5L33.6-11.5L38.9-28.5L33.4-28.5zM39.6-11.5L45.1-11.5L50.4-28.5L44.9-28.5zM51.1-11.5L56.6-11.5L61.9-28.5L56.4-28.5zM62.6-11.5L68.1-11.5L73.4-28.5L67.9-28.5zM118.2-4L125.2-4L133.8-32L126.8-32zM142.2-4L149.2-4L157.8-32L150.8-32zM166.2-4L173.2-4L181.8-32L174.8-32zM96.9 79.5L120.9 79.5L119.1 72.5L95.1 72.5zM100.6 93.5L124.6 93.5L122.8 86.5L98.8 86.5zM104.3 107.5L128.3 107.5L126.5 100.5L102.5 100.5z',
};

/** โลโก้รูปปืนกับชื่อเกม stack: ชื่ออยู่ใต้ปืน row: ชื่ออยู่ข้างปืน */
export function logo(layout: 'stack' | 'row'): string {
  const { path, width, height, stroke, lean } = WORDMARK;
  const slant = height * lean;
  const scale = layout === 'stack' ? 584 / (width + slant) : 2.2;
  const [x, y] = layout === 'stack' ? [-304, 190] : [320, -30];
  const [right, bottom] = [x + (width + slant) * scale, y + height * scale];
  const box = layout === 'stack' ? [-304, -112, 584, bottom + 112] : [-304, -112, right + 304, 284];
  return `<svg class="logo" viewBox="${box.map(Math.round).join(' ')}" role="img" aria-label="Real war">
    <path fill="#15181b" fill-rule="evenodd" d="${GUN.frame}${GUN.armour}"/><path fill="#f04a0a" d="${GUN.glow}"/>
    <path fill="none" stroke="#15181b" stroke-width="${stroke}" stroke-miterlimit="8" transform="matrix(${scale} 0 ${-lean * scale} ${scale} ${x + slant * scale} ${y})" d="${path}"/></svg>`;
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

/** วงเกจรอบปุ่มสกิล */
export const gaugeRing = () =>
  `<svg class="gauge" viewBox="-50 -50 100 100" aria-hidden="true" fill="none">${['gauge-back', 'gauge-lit'].map((name) => `<circle class="${name}" r="45" pathLength="100" transform="rotate(-90)"/>`).join('')}</svg>`;

/** ช่องที่ยังมีกระสุน ค่า stroke-dasharray สำหรับ ring-lit */
export const ringDash = (lit: number, count: number) => `${'0.7 0.3 '.repeat(lit)}0 ${count}`;

const icon = (body: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  reload: icon('<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.8 3v4.6h-4.6"/>'),
  lock: icon('<path d="M6 11h12v9H6zM9 11V7.500a3 3 0 0 1 6 0V11"/>'),
  back: icon('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  person: icon('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="9" r="2.3"/><path d="M7.8 17q0-4 4.2-4t4.2 4"/>'),
  gear: icon('<path d="M4 7h7M17 7h3M4 17h3M13 17h7"/><circle cx="14" cy="7" r="2.6"/><circle cx="10" cy="17" r="2.6"/>'),
  pause: icon('<path d="M8.5 5.500v13M15.5 5.500v13"/>'),
  record: icon('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8" fill="#f04a0a" stroke="none"/>'),
  stop: icon('<rect x="6" y="6" width="12" height="12" rx="1" fill="#ff5314" stroke="none"/>'),
  expand: icon('<path d="M9 4H4v5M15 4h5v5M20 15v5h-5M4 15v5h5"/>'),
  install: icon('<path d="M12 3.500v11M7.5 10.5 12 15l4.5-4.500M4.5 19.500h15"/>'),
  share: icon('<path d="M8 9.500H5.500V20.500h13V9.500H16M12 14.500V3.500M8.5 6.5 12 3l3.5 3.5"/>'),
  go: icon('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  scope: icon('<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
  heart: icon('<path fill="currentColor" stroke-width="1.5" d="M12 20 4.500 12.300V7.500L8 4.500l4 3 4-3 3.500 3v4.800z"/>'),
  shield: icon('<path fill="currentColor" fill-opacity="0.25" d="M12 3l7.500 2.500v6.500l-3 5.500L12 21l-4.500-3.500-3-5.500V5.500z"/><path d="M12 7.500v9M8.500 11h7"/>'),
  radar: icon('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500"/><path d="M12 12l5.700-6.200"/><path fill="currentColor" d="M7 8.200l1.600 1.600M16.500 15.800v.01"/>'),
  surge: icon('<path d="M5 12.500l7-7 7 7M5 19.500l7-7 7 7"/>'),
  bounty: icon('<circle cx="12" cy="12" r="7"/><path fill="currentColor" d="M12 9l3 3-3 3-3-3z"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  bolt: icon('<path fill="currentColor" stroke-width="1.5" d="M13.5 3 6 13.500h5L10.5 21 18 10.500h-5z"/>'),
  ban: icon('<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'),
  home: icon('<path d="M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-5h4v5"/>'),
  warning: icon('<path d="M12 4 21 19.500H3zM12 10v4M12 16.800v.01"/>'),
  help: icon('<path d="M8.5 9q0-3.5 3.5-3.500t3.5 3.200q0 2-2 3-1.5.8-1.5 2.6"/><path d="M12 18.300v.01"/>'),
};

export const rotateIcon = `<svg class="rotate-icon" viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <rect class="rotate-phone" x="40" y="22" width="40" height="76" rx="7" stroke="#15181b" stroke-width="6"/>
  <path stroke="#f04a0a" stroke-width="6" d="M98 40a44 44 0 0 1 0 40M98 80l12-6M98 80l-5-12"/></svg>`;
