import { CONFIG } from '../config';

/**
 * บล็อก fetch ที่ออกนอกโดเมนตัวเอง
 * MediaPipe Tasks ส่ง metrics การใช้งานไป odml.pa.googleapis.com เป็นระยะ (ไม่ใช่ภาพ)
 * เกมนี้สัญญาว่าไม่ส่งอะไรออก จึงตัดทิ้ง ไลบรารีจะเลิกส่งเองเมื่อส่งครั้งแรกไม่สำเร็จ
 *
 * ต้องเรียกใน worker ด้วย เพราะ CSP แบบ <meta> ของหน้าเว็บไม่มีผลกับ worker
 */
export function installNetworkGuard(
  scope: { fetch: typeof fetch; location: { origin: string; href: string } } = globalThis,
  allowed: readonly string[] = CONFIG.network.allowedOrigins,
): void {
  const original = scope.fetch.bind(scope);
  scope.fetch = (input, init) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = new URL(raw, scope.location.href);
    const local = url.protocol === 'blob:' || url.protocol === 'data:';
    if (local || url.origin === scope.location.origin || allowed.includes(url.origin)) {
      return original(input, init);
    }
    return Promise.reject(new TypeError(`บล็อกการส่งข้อมูลไป ${url.origin}`));
  };
}
