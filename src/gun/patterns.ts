/** ลายของสกินปืน วาดเองทั้งหมด ต่อกันได้ทุกด้าน ใช้ทั้งบนโมเดลและปุ่มเลือก */
export type PatternId = 'camo' | 'arctic' | 'carbon' | 'tiger' | 'circuit' | 'lava';

export interface Pattern {
  color: HTMLCanvasElement;
  /** ส่วนที่เรืองแสงบนพื้นดำ */
  glow: HTMLCanvasElement | null;
}

const SIZE = 512;
type Pen = CanvasRenderingContext2D;
type Random = () => number;

/** สุ่มแบบคงที่ ภาพบนปุ่มกับปืนในมือจะได้ลายเดียวกัน */
const seeded = (seed: number): Random => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function sheet(fill: string, size = SIZE): [HTMLCanvasElement, Pen] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = fill;
  pen.fillRect(0, 0, size, size);
  return [canvas, pen];
}

/** วาดซ้ำรอบด้าน รูปที่ล้นขอบจะไปต่ออีกฝั่ง */
function tile(pen: Pen, draw: () => void): void {
  for (const x of [-SIZE, 0, SIZE]) for (const y of [-SIZE, 0, SIZE]) {
    pen.save();
    pen.translate(x, y);
    draw();
    pen.restore();
  }
}

/** ก้อนขอบมนไม่เท่ากัน ยืดตามแนวนอน */
function blob(random: Random, size: number, stretch: number): Path2D {
  const [cx, cy, n] = [random() * SIZE, random() * SIZE, 9 + Math.floor(random() * 5)];
  const at = Array.from({ length: n }, (_, i) => {
    const [angle, r] = [(i / n) * Math.PI * 2, size * (0.45 + random() * 0.75)];
    return [cx + Math.cos(angle) * r * stretch, cy + Math.sin(angle) * r] as const;
  });
  const path = new Path2D();
  const middle = (i: number) => [(at[i % n]![0] + at[(i + 1) % n]![0]) / 2, (at[i % n]![1] + at[(i + 1) % n]![1]) / 2] as const;
  path.moveTo(...middle(0));
  for (let i = 1; i <= n; i++) path.quadraticCurveTo(...at[i % n]!, ...middle(i));
  return path;
}

function camo(): Pattern {
  const random = seeded(41);
  const [color, pen] = sheet('#7b7550');
  for (const [tint, count, size] of [['#4a5733', 15, 62], ['#5d4630', 13, 48], ['#23261c', 13, 32]] as const) {
    for (let i = 0; i < count; i++) {
      const shape = blob(random, size, 1.7);
      pen.fillStyle = tint;
      tile(pen, () => pen.fill(shape));
    }
  }
  return { color, glow: null };
}

/** พรางเหลี่ยมคมแบบเศษน้ำแข็ง */
function arctic(): Pattern {
  const random = seeded(23);
  const [color, pen] = sheet('#e6eaec');
  for (const [tint, count, size] of [['#b7c1c8', 26, 74], ['#8794a0', 20, 56], ['#39424b', 17, 34]] as const) {
    for (let i = 0; i < count; i++) {
      const [x, y, lean] = [random() * SIZE, random() * SIZE, (random() < 0.5 ? 0.42 : -0.5) + (random() - 0.5) * 0.3];
      const [long, thin] = [size * (0.7 + random()), size * (0.18 + random() * 0.26)];
      const shape = new Path2D();
      for (const [a, b] of [[-long, -thin * random()], [long * 0.3 * random(), -thin], [long, thin * 0.4], [-long * 0.2, thin]] as const) shape.lineTo(x + a * Math.cos(lean) - b * Math.sin(lean), y + a * Math.sin(lean) + b * Math.cos(lean));
      shape.closePath();
      pen.fillStyle = tint;
      tile(pen, () => pen.fill(shape));
    }
  }
  return { color, glow: null };
}

/** เส้นใยทอสลับ 2 ต่อ 2 */
function carbon(): Pattern {
  const [color, pen] = sheet('#15181b');
  const cell = 32;
  for (let y = 0; y < SIZE / cell; y++) for (let x = 0; x < SIZE / cell; x++) {
    const across = (x + y) % 4 < 2;
    const [left, top] = [x * cell, y * cell];
    const g = across ? pen.createLinearGradient(left, top, left, top + cell) : pen.createLinearGradient(left, top, left + cell, top);
    for (const [at, tint] of [[0, '#16191c'], [0.5, across ? '#4b5259' : '#33383e'], [1, '#121517']] as const) g.addColorStop(at, tint);
    pen.fillStyle = g;
    pen.fillRect(left, top, cell, cell);
    pen.strokeStyle = 'rgb(0 0 0 / 0.28)';
    for (let i = 5; i < cell; i += 5) {
      pen.beginPath();
      pen.moveTo(...(across ? [left, top + i] : [left + i, top]) as [number, number]);
      pen.lineTo(...(across ? [left + cell, top + i] : [left + i, top + cell]) as [number, number]);
      pen.stroke();
    }
  }
  return { color, glow: null };
}

function tiger(): Pattern {
  const random = seeded(77);
  const [color, pen] = sheet('#ef7b1c');
  for (let i = 0; i < 26; i++) {
    const shape = blob(random, 34, 1.2);
    pen.fillStyle = i % 2 ? 'rgb(255 176 74 / 0.5)' : 'rgb(196 78 6 / 0.35)';
    tile(pen, () => pen.fill(shape));
  }
  // ลายเรียวปลายแหลม แตกกิ่งบ้าง ไล่จากบนลงล่าง
  const stripe = (x: number, y: number, long: number, wide: number, lean: number) => {
    const [left, right]: [[number, number][], [number, number][]] = [[], []];
    const phase = random() * 7;
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const middle = x + lean * (t - 0.5) * long + Math.sin(t * 5 + phase) * wide * 0.7;
      const half = (wide / 2) * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.7 * (0.8 + random() * 0.4);
      left.push([middle - half, y + (t - 0.5) * long]);
      right.unshift([middle + half, y + (t - 0.5) * long]);
    }
    const shape = new Path2D();
    for (const at of [...left, ...right]) shape.lineTo(...at);
    shape.closePath();
    pen.fillStyle = '#17120e';
    tile(pen, () => pen.fill(shape));
  };
  for (let i = 0; i < 13; i++) {
    const [x, y, lean] = [(i / 13) * SIZE + random() * 14, (i % 2 ? 0.27 : 0.77) * SIZE + (random() - 0.5) * 50, (random() - 0.5) * 0.4];
    stripe(x, y, 190 + random() * 110, 19 + random() * 12, lean);
    if (random() < 0.7) stripe(x + 17, y + 30, 80 + random() * 50, 10, lean + 0.35);
  }
  return { color, glow: null };
}

/** แผงวงจร เส้นหลักเรืองแสง */
function circuit(): Pattern {
  const random = seeded(19);
  const [color, pen] = sheet('#12181d');
  const [glow, light] = sheet('#000');
  const step = 32;
  const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
  for (let i = 0; i < 46; i++) {
    const lit = i % 5 === 0;
    let [x, y, dir] = [Math.floor(random() * 16) * step, Math.floor(random() * 16) * step, Math.floor(random() * 4) * 2];
    const [path, ends] = [new Path2D(), new Path2D()];
    const pad = (px: number, py: number) => {
      ends.moveTo(px + 8, py);
      ends.arc(px, py, 8, 0, 7);
      ends.moveTo(px + 3.5, py);
      ends.arc(px, py, 3.5, 0, 7);
    };
    pad(x, y);
    path.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      const [dx, dy] = DIRS[dir]!;
      const long = 1 + Math.floor(random() * 3);
      path.lineTo((x += dx * long * step), (y += dy * long * step));
      dir = (dir + (random() < 0.5 ? 1 : 7)) % 8;
    }
    pad(x, y);
    const inks: [Pen, string, number][] = lit ? [[pen, '#bdf3ff', 6], [light, '#2f9fc4', 13], [light, '#a6efff', 5]] : [[pen, '#2b4650', 5]];
    for (const [on, tint, width] of inks) {
      on.strokeStyle = on.fillStyle = tint;
      on.lineWidth = width;
      on.lineJoin = on.lineCap = 'round';
      tile(on, () => {
        on.stroke(path);
        on.fill(ends, 'evenodd');
      });
    }
  }
  return { color, glow };
}

/** หินดำแตกเป็นแผ่น รอยแยกเป็นลาวา */
function lava(): Pattern {
  const random = seeded(58);
  const [size, cells] = [384, 6];
  const [color, pen] = sheet('#000', size);
  const [glow, light] = sheet('#000', size);
  const seeds = Array.from({ length: cells * cells }, () => [random(), random(), random()] as const);
  const [rock, heat] = [pen.createImageData(size, size), light.createImageData(size, size)];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    // บิดพิกัดให้รอยแยกไม่ตรง คลื่นครบรอบพอดีจึงยังต่อขอบได้
    const [u, v] = [(x / size) * Math.PI * 2, (y / size) * Math.PI * 2];
    const px = (x / size) * cells + 0.17 * Math.sin(v * 3 + Math.sin(u * 2)) + 0.06 * Math.sin(u * 9 + v * 7);
    const py = (y / size) * cells + 0.17 * Math.sin(u * 3 + Math.cos(v * 2)) + 0.06 * Math.sin(v * 11 - u * 5);
    let [first, second, shade] = [9, 9, 0];
    for (let cy = Math.floor(py) - 1; cy <= Math.floor(py) + 1; cy++) for (let cx = Math.floor(px) - 1; cx <= Math.floor(px) + 1; cx++) {
      const [sx, sy, tone] = seeds[((cy + cells) % cells) * cells + ((cx + cells) % cells)]!;
      const far = Math.hypot(cx + sx - px, cy + sy - py);
      if (far < first) [second, first, shade] = [first, far, tone];
      else if (far < second) second = far;
    }
    const gap = second - first;
    const hot = Math.max(0, 1 - gap / 0.13);
    const warm = Math.max(0, 1 - gap / 0.42) ** 2;
    const stone = 24 + shade * 20 + Math.sin(u * 23 + v * 31) * 3;
    rock.data.set([stone + warm * 60 + hot * 200, stone * 0.86 + hot * 120, stone * 0.8 + hot * 30, 255], i);
    heat.data.set([warm * 70 + hot * 255, warm * 12 + hot ** 1.3 * 150, hot ** 3 * 70, 255], i);
  }
  pen.putImageData(rock, 0, 0);
  light.putImageData(heat, 0, 0);
  return { color, glow };
}

const DRAW: Readonly<Record<PatternId, () => Pattern>> = { camo, arctic, carbon, tiger, circuit, lava };
const drawn = new Map<PatternId, Pattern>();

/** วาดครั้งเดียวตอนใช้ครั้งแรก */
export function patternOf(id: PatternId): Pattern {
  if (!drawn.has(id)) drawn.set(id, DRAW[id]());
  return drawn.get(id)!;
}
