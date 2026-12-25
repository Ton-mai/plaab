import type { Job } from '../core/scanner';
import type { Delegate, EngineOptions, EngineResult } from './engine';

export type ToWorker =
  | { type: 'init'; options: EngineOptions }
  | { type: 'frame'; job: Job; bitmap: ImageBitmap };

export type FromWorker =
  /** โหลดโมเดลเสร็จ กำลังลองเฟรมแรก */
  | { type: 'loaded'; delegate: Delegate }
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-failed'; message: string }
  | ({ type: 'result' } & EngineResult)
  | { type: 'frame-failed'; message: string };
