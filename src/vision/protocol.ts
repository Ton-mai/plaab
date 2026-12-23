import type { Delegate, EngineOptions } from './pose-engine';

export type ToWorker =
  | { type: 'init'; options: EngineOptions }
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number; readLooks: boolean };

export type FromWorker =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-failed'; message: string }
  | { type: 'result'; poses: Float32Array<ArrayBuffer>; looks: Float32Array<ArrayBuffer>; inferMs: number; delegate: Delegate }
  | { type: 'frame-failed'; message: string };
