/** ไม่มี I L O เพราะอ่านสับสนกับเลขและกันเอง */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;

export function newRoomCode(random: () => number = Math.random): string {
  return Array.from({ length: CODE_LENGTH }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');
}

/** แก้สิ่งที่พิมพ์ให้เป็นรหัส ตัวที่ใช้ไม่ได้ถูกตัดทิ้ง */
export function cleanCode(text: string): string {
  return [...text.toUpperCase()].filter((c) => LETTERS.includes(c)).slice(0, CODE_LENGTH).join('');
}
