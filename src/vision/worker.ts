import { Engine } from './engine';
import { installNetworkGuard } from './network-guard';
import type { FromWorker, ToWorker } from './protocol';

installNetworkGuard();

let engine: Engine | null = null;

const send = (message: FromWorker, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

self.addEventListener('message', async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'init') {
    try {
      engine = await Engine.create(data.options, (delegate) => send({ type: 'loaded', delegate }));
      send({ type: 'ready', delegate: engine.delegate });
    } catch (error) {
      send({ type: 'init-failed', message: text(error) });
    }
    return;
  }

  try {
    if (!engine) throw new Error('ตัวตรวจจับยังไม่พร้อม');
    const result = engine.run(data.job, data.bitmap);
    send({ type: 'result', ...result }, [result.boxes.buffer, result.poses.buffer, result.turns.buffer]);
  } catch (error) {
    send({ type: 'frame-failed', message: text(error) });
  } finally {
    data.bitmap.close();
  }
});
