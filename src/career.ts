import { NEW_CAREER, parseCareer, type Career } from './core/career';

const KEY = 'plaab.career';

function read(): Career {
  try {
    return parseCareer(localStorage.getItem(KEY));
  } catch {
    return NEW_CAREER; // โหมดส่วนตัวบางแบบปิด localStorage
  }
}

/** สถิติในเครื่องนี้ ไม่ส่งไปไหน ยกเว้นเลเวลที่เพื่อนในห้องเห็น */
export let career: Career = read();

/** ผลของเกมที่เพิ่งจบ คืนก่อนและหลังไว้แสดงบนหน้าสรุป */
export function record(change: (now: Career) => Career): { before: Career; after: Career } {
  const before = career;
  career = change(before);
  try {
    localStorage.setItem(KEY, JSON.stringify(career));
  } catch {
    // จำไม่ได้ก็เล่นต่อได้
  }
  return { before, after: career };
}
