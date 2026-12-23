import { describe, expect, it, vi } from 'vitest';
import { installNetworkGuard } from '../src/vision/network-guard';

function setup(allowed: string[] = []) {
  const real = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('ok'));
  const scope = {
    fetch: real as unknown as typeof fetch,
    location: { origin: 'https://me.github.io', href: 'https://me.github.io/plaab/' },
  };
  installNetworkGuard(scope, allowed);
  return { scope, real };
}

describe('installNetworkGuard', () => {
  it('บล็อก metrics ของ MediaPipe', async () => {
    const { scope, real } = setup();
    await expect(scope.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })).rejects.toThrow('บล็อก');
    expect(real).not.toHaveBeenCalled();
  });

  it('ปล่อยไฟล์ในโดเมนตัวเอง', async () => {
    const { scope, real } = setup();
    await scope.fetch('models/pose_landmarker_lite.task');
    await scope.fetch('https://me.github.io/plaab/mediapipe/x.wasm');
    expect(real).toHaveBeenCalledTimes(2);
  });

  it('ปล่อยเฉพาะโดเมนที่อนุญาตใน config', async () => {
    const { scope, real } = setup(['https://0.peerjs.com']);
    await scope.fetch('https://0.peerjs.com/peerjs/id');
    await expect(scope.fetch('https://0.peerjs.com.evil.example/')).rejects.toThrow();
    expect(real).toHaveBeenCalledTimes(1);
  });
});
