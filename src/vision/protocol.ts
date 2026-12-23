import type { Delegate, EngineOptions } from './pose-engine';

export type ToWorker =
  | { type: 'init'; options: EngineOptions }
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number };

export type FromWorker =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-failed'; message: string }
  | { type: 'result'; poses: Float32Array<ArrayBuffer>; turns: Float32Array<ArrayBuffer>; inferMs: number; delegate: Delegate }
  | { type: 'frame-failed'; message: string };
