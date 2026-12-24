import { afterEach, describe, expect, it, vi } from 'vitest';
import { turnBetween } from '../src/core/geometry';
import { BodySense } from '../src/vision/body-sense';

const RAD = Math.PI / 180;

/** เครื่องที่ไจโรเริ่มนับเพี้ยนจากทิศเหนือ off องศา */
function phone(off: number, kind: 'iphone' | 'android') {
  const heard = new Map<string, (e: unknown) => void>();
  vi.stubGlobal('window', { orientation: 90, addEventListener: (type: string, f: (e: unknown) => void) => heard.set(type, f) });
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
  let now = 1000;
  vi.stubGlobal('performance', { now: () => now });
  const body = new BodySense();
  body.start();
  return {
    body,
    hold(alpha: number, beta: number, gamma: number) {
      const [a, b] = [alpha * RAD, beta * RAD];
      // แกนขอบบนของเครื่องตามสเปก W3C: ตะวันออก และเหนือ
      const top = Math.atan2(-Math.cos(b) * Math.sin(a), Math.cos(a) * Math.cos(b)) / RAD;
      const compass = kind === 'iphone' ? { webkitCompassHeading: (top + 360) % 360, webkitCompassAccuracy: 10 } : {};
      heard.get('deviceorientation')!({ alpha: (alpha + off + 360) % 360, beta, gamma, absolute: false, ...compass });
      if (kind === 'android') heard.get('deviceorientationabsolute')!({ alpha, beta, gamma, absolute: true });
      now += 200;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('เข็มทิศ', () => {
  it.each(['iphone', 'android'] as const)('%s ถือแนวนอน: รู้ว่าไจโรเพี้ยนจากทิศเหนือเท่าไร', (kind) => {
    const { body, hold } = phone(70, kind);
    // แนวนอนตั้งตรง: gamma ใกล้ -90 แล้วหันไปรอบ ๆ
    for (let i = 0; i < 8; i++) hold(i * 40, 3, -84);
    expect(turnBetween(body.heading.north!, -70 * RAD) / RAD).toBeCloseTo(0, 0);
  });
  it('iPhone ถือแนวตั้ง ขอบบนชี้ฟ้า: ไม่ใช้ค่าเข็มทิศ', () => {
    const { body, hold } = phone(70, 'iphone');
    for (let i = 0; i < 8; i++) hold(i * 40, 88, 0);
    expect(body.heading.north).toBeNull();
  });
});
