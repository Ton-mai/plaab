interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

/** prompt: เบราว์เซอร์มีหน้าต่างติดตั้งให้  guide: ผู้เล่นต้องเพิ่มลงหน้าจอโฮมเอง  null: ติดตั้งแล้วหรือไม่รองรับ */
export type InstallOffer = 'prompt' | 'guide' | null;

let pending: InstallPromptEvent | null = null;
let onChange: (() => void) | null = null;

function setPending(event: InstallPromptEvent | null): void {
  pending = event;
  onChange?.();
}

window.addEventListener('beforeinstallprompt', (e) => {
  // ใช้ปุ่มในหน้าแรกแทนแถบของเบราว์เซอร์ จะได้ไม่เด้งระหว่างเล่น
  e.preventDefault();
  setPending(e as InstallPromptEvent);
});
window.addEventListener('appinstalled', () => setPending(null));

/** หน้าเว็บถูกเปิดแบบไม่มีแถบเบราว์เซอร์อยู่แล้ว เช่น จากไอคอนบนหน้าจอโฮม */
function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches
  );
}

export function installOffer(): InstallOffer {
  if (isStandalone()) return null;
  if (pending) return 'prompt';
  // iPhone ไม่มีทั้งหน้าต่างติดตั้งและคำสั่งเต็มจอ ต้องเพิ่มลงหน้าจอโฮมเอง
  const needsGuide = /iPhone|iPod/.test(navigator.userAgent) && !document.documentElement.requestFullscreen;
  return needsGuide ? 'guide' : null;
}

/** มีผู้ฟังได้ทีละคน เพราะมีหน้าแรกทีละหน้า */
export function watchInstallOffer(listener: () => void): void {
  onChange = listener;
}

/** เรียกจากการแตะปุ่มเท่านั้น และใช้ได้ครั้งเดียวต่อหนึ่งข้อเสนอ */
export async function promptInstall(): Promise<void> {
  const event = pending;
  setPending(null);
  await event?.prompt();
}
