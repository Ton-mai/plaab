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

export function contains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/** จุดนี้อยู่ลึกเข้าไปในกรอบแค่ไหน ติดลบคืออยู่นอกกรอบ */
export function depthInRect(r: Rect, p: Point): number {
  const dx = Math.min(p.x - r.x, r.x + r.width - p.x);
  const dy = Math.min(p.y - r.y, r.y + r.height - p.y);
  return dx >= 0 && dy >= 0 ? Math.min(dx, dy) : -Math.hypot(Math.min(0, dx), Math.min(0, dy));
}

/** ส่วนที่สองกรอบทับกัน */
export function overlap(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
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
