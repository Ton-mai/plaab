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
      engine = await PoseEngine.create(data.options);
      send({ type: 'ready', delegate: engine.delegate });
    } catch (error) {
      send({ type: 'init-failed', message: text(error) });
    }
    return;
  }

  try {
    if (!engine) throw new Error('ตัวตรวจจับยังไม่พร้อม');
    const { poses, looks, inferMs } = engine.detect(data.bitmap, data.timestamp, data.readLooks);
    send({ type: 'result', poses, looks, inferMs, delegate: engine.delegate }, [poses.buffer, looks.buffer]);
  } catch (error) {
    // หลักส่งทีละเฟรมและรอคำตอบ จึงสลับไป CPU ตรงนี้ได้โดยไม่มีเฟรมอื่นแทรก
    const switched = await engine?.fallBackToCpu().catch(() => false);
    send({ type: 'frame-failed', message: `${text(error)}${switched ? ' (สลับไป CPU แล้ว)' : ''}` });
  } finally {
    data.bitmap.close();
  }
});
