import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, outline, slab, slanted, type XY } from './kit';

/** สี่เหลี่ยมตัดมุมทะแยงสองมุม ภาษารูปทรงเดียวกับปืนและปุ่ม */
const chamfered = (w: number, h: number, cut: number): XY[] => [[-w, -h], [w - cut, -h], [w, -h + cut], [w, h], [-w + cut, h], [-w, h - cut]];
const plus = (r: number, t: number): XY[] => [[-t, -r], [t, -r], [t, -t], [r, -t], [r, t], [t, t], [t, r], [-t, r], [-t, t], [-r, t], [-r, -t], [-t, -t]];

/** กล่องยา กว้าง 1 หน่วย หันหน้าไปทาง +Z ใช้เครื่องหมายบวกขาวบนส้ม ไม่ใช้ตรากาชาด */
export function buildFirstAid(): THREE.Group {
  const root = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color: '#f1f3f5', roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.7 });
  const frame = new THREE.MeshStandardMaterial({ color: '#23272c', roughness: 0.6, metalness: 0.2 });
  const panel = new THREE.MeshPhysicalMaterial({ color: '#ff4d0d', roughness: 0.4, clearcoat: 0.5 });
  const metal = new THREE.MeshStandardMaterial({ color: '#c3c9cf', roughness: 0.3, metalness: 0.9 });
  const glow = new THREE.MeshBasicMaterial({ color: '#ff6a2b' });
  const mark = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const kit = new Kit();

  // ตัวกล่องสองฝา มีร่องดำคั่นกลางความหนา
  kit.add(slab(outline(chamfered(0.485, 0.315, 0.1), 0.03), 0.3, 0.02), frame);
  for (const z of [0.088, -0.088]) kit.add(slab(outline(chamfered(0.5, 0.33, 0.11), 0.03), 0.15, 0.03), shell, 0, 0, z);
  // กันกระแทกสี่มุม
  for (const [x, y] of [[-0.43, -0.265], [0.43, 0.265]] as const) kit.add(new RoundedBoxGeometry(0.17, 0.15, 0.36, 4, 0.03), frame, x, y);
  // หน้ากล่อง: แผ่นส้มในกรอบดำ กับเครื่องหมายบวก
  kit.add(slab(outline(chamfered(0.225, 0.215, 0.07), 0.02), 0.03, 0.008), frame, 0, -0.015, 0.166);
  kit.add(slab(outline(chamfered(0.195, 0.185, 0.06), 0.015), 0.03, 0.008), panel, 0, -0.015, 0.176);
  kit.add(slab(outline(plus(0.125, 0.043), 0.008), 0.02, 0.004), mark, 0, -0.015, 0.194);
  // ช่องไฟเฉียงสองข้าง
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) kit.add(slab(outline(slanted(side * 0.35, 0.1 - i * 0.075, 0.1, 0.028), 0.004), 0.02, 0.004), i === 0 ? glow : frame, 0, 0, 0.166);
    // ตัวล็อก
    kit.add(new RoundedBoxGeometry(0.09, 0.07, 0.08, 3, 0.012), metal, side * 0.27, 0.325, 0.02);
    kit.add(new RoundedBoxGeometry(0.055, 0.035, 0.095, 3, 0.008), frame, side * 0.27, 0.32, 0.02);
    // ขาหูหิ้ว
    kit.add(new RoundedBoxGeometry(0.05, 0.12, 0.06, 3, 0.015), frame, side * 0.15, 0.37);
  }
  kit.add(new RoundedBoxGeometry(0.36, 0.055, 0.075, 4, 0.024), frame, 0, 0.435);
  kit.build(root);
  return root;
}
