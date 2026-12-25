import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, outline, slab, slanted } from './kit';

export const FLOOR_Y = -2.42;

/** ห้องโชว์: ผนังแผ่นต่อ ไฟเส้น และพื้น ส่วนแท่นแยกไว้ให้เลื่อนตามปืนได้ */
export function buildSet(): { room: THREE.Group; podium: THREE.Group } {
  const wall = new THREE.MeshStandardMaterial({ color: '#a9b1b8', roughness: 0.7 });
  const floor = new THREE.MeshStandardMaterial({ color: '#b4bbc1', roughness: 0.45 });
  const joint = new THREE.MeshStandardMaterial({ color: '#646c73', roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23272b', roughness: 0.55 });
  const white = new THREE.MeshPhysicalMaterial({ color: '#c3c9ce', roughness: 0.4, clearcoat: 0.4 });
  const lamp = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const accent = new THREE.MeshBasicMaterial({ color: '#ff5314' });
  const kit = new Kit();

  const room = new THREE.Group();
  const [z, width] = [-4.6, 3.1];
  kit.add(new THREE.PlaneGeometry(80, 50), joint, 0, 0, z - 0.12);
  for (let column = -8; column <= 8; column++) {
    const x = column * width;
    const w = width / 2 - 0.13;
    // แผ่นล่างสูง แผ่นบนต่อขึ้นไป รอยต่อตรงกันทุกช่อง
    for (const [bottom, top] of [[0.5, 3.5], [3.56, 6.6], [6.66, 13]] as const) {
      const [y0, y1] = [FLOOR_Y + bottom, FLOOR_Y + top];
      kit.add(slab(outline([[x - w, y0], [x + w - 0.3, y0], [x + w, y0 + 0.3], [x + w, y1], [x - w + 0.3, y1], [x - w, y1 - 0.3]], 0.03), 0.2, 0.04), wall, 0, 0, z);
    }
    const y = FLOOR_Y + 1.25;
    if (column % 2) for (let i = 0; i < 9; i++) kit.add(slab(outline(slanted(x - 0.62 + i * 0.15, y, 0.06, 0.62), 0.02), 0.02, 0.005), dark, 0, 0, z + 0.1);
    else {
      kit.add(slab(outline([[x - 0.9, y - 0.3], [x + 0.75, y - 0.3], [x + 0.9, y - 0.15], [x + 0.9, y + 0.3], [x - 0.75, y + 0.3], [x - 0.9, y + 0.15]], 0.02), 0.08, 0.02), wall, 0, 0, z + 0.1);
      kit.add(new RoundedBoxGeometry(0.4, 0.05, 0.03, 2, 0.012), accent, x - 0.5, y + 0.14, z + 0.14);
    }
    // ไฟเส้นตั้งในร่องระหว่างแผ่น
    kit.add(new THREE.BoxGeometry(0.05, 12, 0.02), column % 2 ? lamp : dark, x + width / 2, FLOOR_Y + 6.5, z - 0.02);
  }
  // บัวพื้น
  kit.add(new THREE.BoxGeometry(50, 0.36, 0.3), dark, 0, FLOOR_Y + 0.18, z + 0.1);
  kit.add(new THREE.BoxGeometry(50, 0.03, 0.02), lamp, 0, FLOOR_Y + 0.28, z + 0.26);
  kit.add(new THREE.PlaneGeometry(80, 60).rotateX(-Math.PI / 2), floor, 0, FLOOR_Y, 24);
  for (let i = -8; i <= 8; i++) kit.add(new THREE.PlaneGeometry(0.03, 60).rotateX(-Math.PI / 2), joint, i * 2.3, FLOOR_Y + 0.004, 25);
  for (let i = 0; i < 9; i++) kit.add(new THREE.PlaneGeometry(50, 0.03).rotateX(-Math.PI / 2), joint, 0, FLOOR_Y + 0.004, z + 1.6 + i * 2.3);
  kit.build(room);
  // ห้องอยู่ไกลหลังปืน เงาของห้องเองแทบมองไม่เห็น แต่ต้องวาดห้องซ้ำทุกเฟรม
  for (const mesh of room.children) mesh.castShadow = false;

  const podium = new THREE.Group();
  const disc = (radius: number, y: number, thickness: number, material: THREE.Material) =>
    kit.add(new THREE.CylinderGeometry(radius, radius + 0.03, thickness, 96), material, 0, y, 0);
  disc(2.75, FLOOR_Y + 0.06, 0.12, dark);
  disc(2.6, FLOOR_Y + 0.16, 0.1, white);
  disc(2.2, FLOOR_Y + 0.23, 0.05, dark);
  kit.add(new THREE.TorusGeometry(2.23, 0.028, 10, 120).rotateX(Math.PI / 2), accent, 0, FLOOR_Y + 0.215, 0);
  disc(2.08, FLOOR_Y + 0.27, 0.06, white);
  for (let i = 0; i < 48; i++) {
    kit.add(new THREE.BoxGeometry(i % 4 ? 0.07 : 0.16, 0.004, 0.018).translate(-(i % 4 ? 1.94 : 1.9), 0, 0).rotateY((i / 48) * Math.PI * 2), dark, 0, FLOOR_Y + 0.302, 0);
  }
  for (let i = 0; i < 12; i++) {
    kit.add(new RoundedBoxGeometry(0.05, 0.05, 0.34, 2, 0.012).translate(2.63, 0, 0).rotateY((i / 12) * Math.PI * 2 + 0.13), white, 0, FLOOR_Y + 0.07, 0);
  }
  kit.build(podium);
  return { room, podium };
}
