export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** การแปลงพิกัดระหว่างพิกเซลวิดีโอกับพิกเซลจอ */
export interface CoverTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * จำลอง object-fit: cover (object-position: center)
 * วิดีโอถูกขยายจนเต็มจอทั้งสองด้าน ส่วนเกินถูกตัดเท่ากันสองข้าง
 * offset จึงเป็นศูนย์หรือติดลบเสมอ
 */
export function coverTransform(video: Size, view: Size): CoverTransform | null {
  if (!(video.width > 0 && video.height > 0 && view.width > 0 && view.height > 0)) return null;
  const scale = Math.max(view.width / video.width, view.height / video.height);
  return {
    scale,
    offsetX: (view.width - video.width * scale) / 2,
    offsetY: (view.height - video.height * scale) / 2,
  };
}

/** ซูมเข้าหากลางจอ */
export function zoomTransform(t: CoverTransform, view: Size, zoom: number): CoverTransform {
  return {
    scale: t.scale * zoom,
    offsetX: view.width / 2 + (t.offsetX - view.width / 2) * zoom,
    offsetY: view.height / 2 + (t.offsetY - view.height / 2) * zoom,
  };
}

/** ส่วนกลางของวิดีโอที่ยังเห็นเมื่อซูม */
export function centerCrop(video: Size, zoom: number): Rect {
  const width = video.width / zoom;
  const height = video.height / zoom;
  return { x: (video.width - width) / 2, y: (video.height - height) / 2, width, height };
}

export function videoToView(p: Point, t: CoverTransform): Point {
  return { x: p.x * t.scale + t.offsetX, y: p.y * t.scale + t.offsetY };
}

export function viewToVideo(p: Point, t: CoverTransform): Point {
  return { x: (p.x - t.offsetX) / t.scale, y: (p.y - t.offsetY) / t.scale };
}

export function videoRectToView(r: Rect, t: CoverTransform): Rect {
  const { x, y } = videoToView(r, t);
  return { x, y, width: r.width * t.scale, height: r.height * t.scale };
}

export function videoCapsuleToView({ a, b, radius }: Capsule, t: CoverTransform): Capsule {
  return { a: videoToView(a, t), b: videoToView(b, t), radius: radius * t.scale };
}

export function contains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/** ระยะจากจุดถึงขอบกรอบที่ใกล้ที่สุด อยู่ในกรอบได้ 0 */
export function distanceToRect(r: Rect, p: Point): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  return Math.hypot(dx, dy);
}

/** แท่งหัวมนรอบเส้น a-b */
export interface Capsule {
  a: Point;
  b: Point;
  radius: number;
}

/** ระยะจากจุดถึงผิวแท่ง อยู่ข้างในได้ 0 */
export function distanceToCapsule({ a, b, radius }: Capsule, p: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.max(0, distance(p, { x: a.x + dx * along, y: a.y + dy * along }) - radius);
}

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** มุมที่สั้นที่สุดระหว่างสองทิศ เรเดียน */
export function turnBetween(a: number, b: number): number {
  const d = (a - b) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
}

/** กล้องหันไปทางไหน เรเดียน yaw บวกคือซ้าย tilt บวกคือเงย */
export interface Gaze {
  yaw: number;
  tilt: number;
}

export interface Lens {
  focalPx: number;
  centre: Point;
}

/** ของที่อยู่ตรงจุด p ตอนกล้องหันแบบ from จะไปอยู่ตรงไหนในภาพเมื่อกล้องหันแบบ to */
export function afterTurn(p: Point, from: Gaze, to: Gaze, { focalPx, centre }: Lens): Point {
  const shift = (offset: number, turn: number) => {
    const angle = Math.atan(offset / focalPx) + turn;
    return focalPx * Math.tan(Math.max(-1.45, Math.min(1.45, angle)));
  };
  return {
    x: centre.x + shift(p.x - centre.x, turnBetween(to.yaw, from.yaw)),
    y: centre.y + shift(p.y - centre.y, to.tilt - from.tilt),
  };
}
