let started = false;

/**
 * เก็บเกมไว้เล่นออฟไลน์ และใช้เวอร์ชันใหม่เมื่อเปิดเกม
 * @param canReload คืน true เฉพาะตอนที่โหลดหน้าใหม่แล้วผู้เล่นไม่เสียอะไร
 */
export async function startOffline(canReload: () => boolean): Promise<void> {
  if (started || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  started = true;
  const container = navigator.serviceWorker;
  try {
    const registration = await container.register('./sw.js', { updateViaCache: 'none' });
    const applyUpdate = () => {
      // ไม่มี controller คือติดตั้งครั้งแรก ไม่ใช่การอัปเดต
      if (!registration.waiting || !container.controller || !canReload()) return;
      container.addEventListener('controllerchange', () => location.reload(), { once: true });
      registration.waiting.postMessage('activate');
    };
    applyUpdate();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', applyUpdate);
    });
  } catch (error) {
    // ใบรับรองชั่วคราวและโหมดส่วนตัวบางแบบไม่ให้ใช้ เล่นออนไลน์ได้ตามปกติ
    console.info('เก็บเกมไว้เล่นออฟไลน์ไม่ได้', error);
  }
}
