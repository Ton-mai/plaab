import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, outline, pebble, slab, slanted } from './kit';

/** หุ่นผู้เล่นใส่เสื้อเกราะ ใช้ในภาพโหมด ไม่มีใบหน้า จุดเริ่มอยู่ที่สะโพก หน่วยเมตร */
export function buildFigure(color: string, light: string): THREE.Group {
  const root = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.6 });
  const cloth = new THREE.MeshStandardMaterial({ color: '#2a2e33', roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: '#aab1b8', roughness: 0.6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#07080a', roughness: 0.12, clearcoat: 1 });
  const glow = new THREE.MeshBasicMaterial({ color: light });
  const kit = new Kit();
  const limb = (radius: number, from: THREE.Vector3, to: THREE.Vector3, material: THREE.Material) => {
    const direction = to.clone().sub(from);
    const part = new THREE.CapsuleGeometry(radius, direction.length(), 6, 18);
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    const middle = from.clone().add(to).multiplyScalar(0.5);
    kit.add(part, material, middle.x, middle.y, middle.z);
  };
  const at = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

  // ตัวและเสื้อเกราะ
  kit.add(slab(outline([[-0.14, -0.06], [0.14, -0.06], [0.15, 0.1], [0.215, 0.42], [0.15, 0.53], [-0.15, 0.53], [-0.215, 0.42], [-0.15, 0.1]], 0.07), 0.23, 0.085), cloth);
  kit.add(slab(outline([[-0.12, 0.1], [0.12, 0.1], [0.17, 0.24], [0.165, 0.42], [0.12, 0.49], [0.075, 0.49], [0.045, 0.43], [-0.045, 0.43], [-0.075, 0.49], [-0.12, 0.49], [-0.165, 0.42], [-0.17, 0.24]], 0.025), 0.29, 0.035), shell);
  kit.add(slab(outline([[-0.09, 0.15], [0.09, 0.15], [0.115, 0.25], [0.1, 0.38], [-0.1, 0.38], [-0.115, 0.25]], 0.02), 0.32, 0.015), cloth);
  kit.add(new THREE.TorusGeometry(0.06, 0.009, 12, 48), glow, 0, 0.268, 0.163);
  kit.add(new THREE.SphereGeometry(0.018, 16, 12).scale(1, 1, 0.5), glow, 0, 0.268, 0.162);
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) kit.add(slab(outline(slanted(side * (0.125 + i * 0.012), 0.19 + i * 0.01, 0.005, 0.045, side * 0.4), 0.002), 0.3, 0.002), cloth);
    kit.add(pebble(0.075, 0.062, 0.088, 2.8), shell, side * 0.235, 0.475, 0);
    kit.add(new RoundedBoxGeometry(0.012, 0.03, 0.07, 2, 0.005), glow, side * 0.309, 0.475, 0);
    limb(0.05, at(side * 0.25, 0.42), at(side * 0.3, 0.2, 0.01), cloth);
    limb(0.043, at(side * 0.3, 0.17, 0.01), at(side * 0.29, -0.03, 0.08), skin);
    kit.add(pebble(0.056, 0.05, 0.056, 2.8), shell, side * 0.302, 0.18, 0.005);
    kit.add(pebble(0.046, 0.055, 0.05, 2.6), cloth, side * 0.29, -0.09, 0.1);
    limb(0.078, at(side * 0.085, -0.1), at(side * 0.11, -0.5), cloth);
    kit.add(new RoundedBoxGeometry(0.06, 0.08, 0.05, 3, 0.012), shell, side * 0.1, -0.01, 0.12);
  }
  kit.add(slab(outline([[-0.155, -0.035], [0.155, -0.035], [0.155, 0.02], [-0.155, 0.02]], 0.012), 0.25, 0.02), shell);
  kit.add(new RoundedBoxGeometry(0.05, 0.05, 0.02, 2, 0.008), glow, 0, -0.008, 0.128);

  // หัว: หมวกกับกระบังหน้าทึบ
  kit.add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 24), cloth, 0, 0.56, -0.005);
  kit.add(pebble(0.098, 0.125, 0.115, 2.5), shell, 0, 0.71, 0);
  kit.add(pebble(0.101, 0.128, 0.119, 2.5, new THREE.SphereGeometry(1, 48, 32, 0.32, Math.PI - 0.64, 1.18, 0.62)), glass, 0, 0.71, 0);
  for (const side of [1, -1]) {
    kit.add(new THREE.CylinderGeometry(0.036, 0.04, 0.03, 24).rotateZ(Math.PI / 2), cloth, side * 0.1, 0.705, -0.005);
    kit.add(new THREE.TorusGeometry(0.022, 0.004, 8, 28).rotateY(Math.PI / 2), glow, side * 0.116, 0.705, -0.005);
  }
  kit.add(new RoundedBoxGeometry(0.022, 0.012, 0.16, 2, 0.005), glow, 0, 0.834, 0);
  kit.build(root);
  return root;
}
