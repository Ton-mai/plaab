import type { Delegate, EngineOptions } from './pose-engine';

export type ToWorker =
  | { type: 'init'; options: EngineOptions }
  | { type: 'frame'; bitmap: ImageBitmap };

export type FromWorker =
  /** โหลดโมเดลเสร็จ กำลังลองเฟรมแรก */
  | { type: 'loaded'; delegate: Delegate }
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-failed'; message: string }
  | { type: 'result'; poses: Float32Array<ArrayBuffer>; turns: Float32Array<ArrayBuffer>; inferMs: number }
  | { type: 'frame-failed'; message: string };
