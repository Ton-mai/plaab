import { CONFIG } from '../config';
import { readLook, type Look } from '../core/look';
import { chestPatch, patchTransform } from '../core/patches';
import type { Pose } from '../core/pose';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** อ่านสีเสื้อจากเฟรมเดียวกับที่ตรวจท่าทาง วาดเฉพาะช่วงอกลงผืนเล็ก อ่านแล้วล้างทิ้งทุกเฟรม */
export class LookReader {
  private readonly size = CONFIG.identity.patchPixels;
  private readonly height = this.size * CONFIG.detector.numPoses;
  private readonly ctx: Context;

  constructor() {
    let canvas: OffscreenCanvas | HTMLCanvasElement;
    if (typeof document === 'undefined') canvas = new OffscreenCanvas(this.size, this.height);
    else {
      canvas = document.createElement('canvas');
      canvas.width = this.size;
      canvas.height = this.height;
    }
    this.ctx = canvas.getContext('2d', { willReadFrequently: true }) as Context;
  }

  /** poses เป็นพิกเซลของ frame */
  read(frame: ImageBitmap | HTMLVideoElement | OffscreenCanvas, poses: readonly Pose[]): (Look | null)[] {
    const { ctx, size } = this;
    ctx.clearRect(0, 0, size, this.height);
    const readable = poses.map((pose, row) => {
      const patch = chestPatch(pose);
      const t = patch && patchTransform(patch, size);
      if (!t) return false;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, row * size, size, size);
      ctx.clip();
      ctx.setTransform(t[0], t[1], t[2], t[3], t[4], t[5] + row * size);
      ctx.drawImage(frame, 0, 0);
      ctx.restore();
      return true;
    });
    const looks = readable.map((ok, row) => (ok ? readLook(ctx.getImageData(0, row * size, size, size).data) : null));
    ctx.clearRect(0, 0, size, this.height);
    return looks;
  }
}
