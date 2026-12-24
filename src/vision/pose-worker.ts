import { installNetworkGuard } from './network-guard';
import { PoseEngine } from './pose-engine';
import type { FromWorker, ToWorker } from './protocol';

installNetworkGuard();

let engine: PoseEngine | null = null;

const send = (message: FromWorker, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

self.addEventListener('message', async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'init') {
    try {
      engine = await PoseEngine.create(data.options, (delegate) => send({ type: 'loaded', delegate }));
      send({ type: 'ready', delegate: engine.delegate });
    } catch (error) {
      send({ type: 'init-failed', message: text(error) });
    }
    return;
  }

  try {
    if (!engine) throw new Error('ตัวตรวจจับยังไม่พร้อม');
    const { poses, turns, inferMs } = engine.detect(data.bitmap);
    send({ type: 'result', poses, turns, inferMs }, [poses.buffer, turns.buffer]);
  } catch (error) {
    send({ type: 'frame-failed', message: text(error) });
  } finally {
    data.bitmap.close();
  }
});
