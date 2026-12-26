import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WAVE_KINDS, type WaveKind } from '../core/waves';
import { canvasTexture, Kit, outline, pebble, slab, slanted, V, type XY } from '../three/kit';

export interface DroneColors {
  shell: string;
  frame: string;
  eye: string;
  print: string;
}

/** ลำละสี จะได้เรียกกันถูกว่าเล็งลำไหน */
export const DRONE_COLORS: DroneColors[] = [
  { shell: '#e9ebee', frame: '#1c1f22', eye: '#ff5314', print: '#1c1f22' },
  { shell: '#2f3338', frame: '#0e1012', eye: '#ff5314', print: '#ff5314' },
  { shell: '#ff4d0d', frame: '#1c1f22', eye: '#ffffff', print: '#ffffff' },
];

/** แบบของโดรนบุก practice คือโดรนซ้อม */
export type DroneLook = 'practice' | WaveKind;

const WAVE_COLORS: Record<WaveKind, DroneColors> = {
  scout: { shell: '#e9ebee', frame: '#1c1f22', eye: '#ff5314', print: '#1c1f22' },
  swift: { shell: '#2f3338', frame: '#0e1012', eye: '#ff5314', print: '#ff5314' },
  heavy: { shell: '#ff4d0d', frame: '#1c1f22', eye: '#ffffff', print: '#ffffff' },
  boss: { shell: '#23272b', frame: '#d8420c', eye: '#ffffff', print: '#ffffff' },
};

export const buildWaveDrone = (kind: WaveKind): DroneModel => buildDrone(WAVE_COLORS[kind], WAVE_KINDS.indexOf(kind) + 1, kind);

export interface DroneModel {
  root: THREE.Group;
  /** หมุนใบพัด หน่วยเรเดียน */
  spin(angle: number): void;
  /** 0-1 วาบขาวตอนโดนยิง ความสว่างของตา และชาร์จจะยิงไปแค่ไหน */
  setGlow(flash: number, eye: number, charge?: number): void;
  /** ลำใหม่ที่ใช้รูปทรงร่วมกัน ไม่ต้องสร้างใหม่ */
  copy(): DroneModel;
}

const mirrored = (points: readonly XY[]): XY[] => points.map(([x, y]): XY => [-x, y]).reverse();

/**
 * โดรนออกแบบเอง เกราะตัดเฉียงชุดเดียวกับปืน หัวกล้องเหลี่ยมและตาวงแหวนดวงเดียว
 * หน่วยเป็นเมตร หันหน้าไปทาง +Z กว้างราว 1 เมตร ต้องตรงกับขนาดยิงโดนใน config
 */
export function buildDrone(colors: DroneColors, number: number, look: DroneLook = 'practice'): DroneModel {
  const root = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color: colors.shell, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.6 });
  const frame = new THREE.MeshPhysicalMaterial({ color: colors.frame, roughness: 0.5, clearcoat: 0.3, envMapIntensity: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: '#8d959d', metalness: 0.95, roughness: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#07080a', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 });
  const eye = new THREE.MeshBasicMaterial({ color: colors.eye });
  const halo = new THREE.MeshBasicMaterial({ color: colors.eye, vertexColors: true, transparent: true, depthWrite: false });
  const blur = new THREE.MeshBasicMaterial({ color: '#8b9299', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const kit = new Kit();

  // ---- ตัว: เปลือกบนครอบท้องสีเข้ม มีร่องคั่น ----
  kit.add(pebble(0.225, 0.13, 0.27, 3.4), frame, 0, -0.025, -0.02);
  kit.add(pebble(0.24, 0.15, 0.285, 3.4, new THREE.SphereGeometry(1, 64, 30, 0, Math.PI * 2, 0, Math.PI / 2)), shell, 0, 0.005, -0.02);
  // แผ่นหลังคา ช่องลม และครีบ
  const lay = (shape: THREE.Shape, thickness: number, bevel: number) => slab(shape, thickness, bevel).rotateX(-Math.PI / 2);
  kit.add(lay(outline([[-0.09, -0.19], [0.09, -0.19], [0.15, -0.12], [0.15, 0.08], [0.1, 0.17], [-0.1, 0.17], [-0.15, 0.08], [-0.15, -0.12]], 0.02), 0.04, 0.01), shell, 0, 0.158, -0.01);
  for (const x of [-0.1, 0.1]) for (let i = 0; i < 4; i++) kit.add(new RoundedBoxGeometry(0.05, 0.012, 0.014, 1, 0.004), glass, x, 0.178, -0.08 + i * 0.028);
  kit.add(slab(outline([[-0.14, 0], [0.1, 0], [-0.02, 0.055], [-0.12, 0.075]], 0.012), 0.022, 0.006).rotateY(-Math.PI / 2), frame, 0, 0.172, 0.05);
  kit.add(new RoundedBoxGeometry(0.026, 0.012, 0.05, 1, 0.004), eye, 0, 0.238, -0.05);

  // ---- หัวกล้อง: กรอบแปดเหลี่ยม คิ้ว และแก้มซ้อนชั้น ----
  const face: XY[] = [[-0.12, -0.135], [0.12, -0.135], [0.195, -0.07], [0.205, 0.05], [0.13, 0.13], [-0.13, 0.13], [-0.205, 0.05], [-0.195, -0.07]];
  const scaled = (k: number) => face.map(([x, y]): XY => [x * k, y * k]);
  kit.add(slab(outline(face, 0.025), 0.12, 0.02), frame, 0, 0, 0.225);
  const bezel = outline(scaled(1.03), 0.025);
  bezel.holes.push(outline(scaled(0.8), 0.02, new THREE.Path()));
  kit.add(slab(bezel, 0.07, 0.014), shell, 0, 0, 0.275);
  kit.add(slab(outline(scaled(0.86), 0.02), 0.03, 0.008), glass, 0, 0, 0.282);
  kit.add(slab(outline([[-0.13, 0.085], [-0.09, 0.105], [0.09, 0.105], [0.13, 0.085], [0.12, 0.155], [-0.12, 0.155]], 0.014), 0.13, 0.014), shell, 0, 0, 0.27);
  for (const points of [[[0.155, -0.05], [0.225, -0.035], [0.225, 0.03], [0.165, 0.02]] as XY[]]) {
    kit.add(slab(outline(points, 0.01), 0.16, 0.012), shell, 0, 0, 0.21);
    kit.add(slab(outline(mirrored(points), 0.01), 0.16, 0.012), shell, 0, 0, 0.21);
  }
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) kit.add(slab(outline(slanted(side * (0.122 + i * 0.014), -0.055 + i * 0.012, 0.006, 0.032, side * 0.5), 0.002), 0.006, 0.0015), eye, 0, 0, 0.3);
    for (const y of [-0.105, 0.075]) kit.add(new THREE.CylinderGeometry(0.009, 0.01, 0.012, 6).rotateX(Math.PI / 2), metal, side * (y < 0 ? 0.125 : 0.165), y, 0.311);
  }

  // ---- ตา: จุดอ่อน ----
  const lens = (radius: number, tube: number) => new THREE.TorusGeometry(radius, tube, 12, 56);
  kit.add(new THREE.CylinderGeometry(0.1, 0.106, 0.03, 48).rotateX(Math.PI / 2), frame, 0, 0, 0.305);
  kit.add(lens(0.098, 0.006), metal, 0, 0, 0.32);
  kit.add(lens(0.08, 0.011), eye, 0, 0, 0.322);
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    kit.add(new THREE.BoxGeometry(0.009, 0.0025, 0.004).rotateZ(angle), metal, Math.cos(angle) * 0.06, Math.sin(angle) * 0.06, 0.321);
  }
  kit.add(lens(0.046, 0.006), metal, 0, 0, 0.322);
  kit.add(new THREE.SphereGeometry(0.044, 28, 18).scale(1, 1, 0.5), glass, 0, 0, 0.318);
  kit.add(new THREE.SphereGeometry(0.018, 20, 12).scale(1, 1, 0.4), eye, 0, 0, 0.338);
  const glow = new THREE.CircleGeometry(0.2, 40);
  const fade = Array.from({ length: glow.attributes.position!.count }, (_, i) => [1, 1, 1, i === 0 ? 0.5 : 0]).flat();
  glow.setAttribute('color', new THREE.Float32BufferAttribute(fade, 4));
  const glowMesh = new THREE.Mesh(glow, halo);
  glowMesh.name = 'halo';
  glowMesh.position.z = 0.35;
  root.add(glowMesh);

  // ---- ข้างตัวและท้อง: ช่องลม กล้องล่าง ขาตั้ง เสา ----
  for (const side of [1, -1]) {
    kit.add(new RoundedBoxGeometry(0.03, 0.09, 0.15, 2, 0.01), frame, side * 0.235, 0.02, 0.0);
    for (let i = 0; i < 4; i++) kit.add(new RoundedBoxGeometry(0.014, 0.066, 0.012, 1, 0.004), metal, side * 0.25, 0.02, -0.045 + i * 0.03);
    const leg = new THREE.CatmullRomCurve3([V(side * 0.13, -0.11, 0.13), V(side * 0.17, -0.2, 0.17), V(side * 0.175, -0.23, 0.13), V(side * 0.175, -0.23, -0.13), V(side * 0.17, -0.2, -0.17), V(side * 0.13, -0.11, -0.13)], false, 'catmullrom', 0.25);
    kit.add(new THREE.TubeGeometry(leg, 48, 0.011, 8), frame);
    kit.add(new THREE.CapsuleGeometry(0.017, 0.1, 4, 12).rotateX(Math.PI / 2), shell, side * 0.175, -0.23, 0);
    kit.add(new THREE.CylinderGeometry(0.004, 0.006, 0.13, 8).rotateX(-0.5).rotateZ(-side * 0.2), frame, side * 0.1, 0.2, -0.2);
    kit.add(new THREE.SphereGeometry(0.01, 10, 8), eye, side * 0.113, 0.257, -0.231);
  }
  kit.add(new THREE.CylinderGeometry(0.045, 0.055, 0.03, 24), metal, 0, -0.155, 0.1);
  kit.add(new THREE.SphereGeometry(0.043, 24, 16), glass, 0, -0.185, 0.1);

  // ---- แขนและใบพัดในวงแหวน ----
  const blade = mergeGeometries(
    [0, 1, 2].map((i) => slab(outline([[0.015, -0.01], [0.05, -0.02], [0.122, -0.013], [0.122, 0.008], [0.015, 0.01]], 0.005), 0.005, 0.001).rotateX(-Math.PI / 2 + 0.25).rotateY((i * Math.PI * 2) / 3)),
  );
  // หน้าตัดวงแหวนเป็นทรงปีก ขอบล่างบาง
  const section = [[0.128, 0.03], [0.136, 0.042], [0.15, 0.044], [0.16, 0.03], [0.158, 0.0], [0.14, -0.036], [0.132, -0.03], [0.128, 0.03]]
    .map(([r, y]) => new THREE.Vector2(r, y))
    .reverse();
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const hub = V(sx * 0.37, 0.05, sz * 0.24);
    const start = V(sx * 0.15, 0.03, sz * 0.12);
    const angle = Math.atan2(-(hub.z - start.z), hub.x - start.x);
    const reach = Math.hypot(hub.x - start.x, hub.z - start.z) - 0.145;
    kit.add(lay(outline([[0, -0.055], [reach + 0.02, -0.032], [reach + 0.02, 0.032], [0, 0.055]], 0.01), 0.036, 0.009).rotateY(angle), shell, start.x, start.y + 0.022, start.z);
    kit.add(lay(outline([[0, -0.04], [reach + 0.02, -0.022], [reach + 0.02, 0.022], [0, 0.04]], 0.008), 0.04, 0.008).rotateY(angle), frame, start.x, start.y - 0.012, start.z);
    kit.add(new THREE.LatheGeometry(section, 48), shell, hub.x, hub.y, hub.z);
    kit.add(new THREE.TorusGeometry(0.147, 0.006, 8, 56).rotateX(Math.PI / 2), frame, hub.x, hub.y + 0.046, hub.z);
    kit.add(new THREE.CylinderGeometry(0.131, 0.133, 0.05, 48, 1, true), frame, hub.x, hub.y - 0.002, hub.z);
    // แถบสีและไฟด้านนอก
    const outer = Math.atan2(-sz * 0.5, sx);
    kit.add(new THREE.TorusGeometry(0.1605, 0.007, 8, 28, 1.1).rotateX(Math.PI / 2).rotateY(outer + 0.55), eye, hub.x, hub.y + 0.014, hub.z);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      kit.add(new THREE.CylinderGeometry(0.006, 0.006, 0.008, 6), metal, hub.x + Math.cos(a) * 0.147, hub.y + 0.051, hub.z + Math.sin(a) * 0.147);
    }
    // มอเตอร์และก้านยึด
    kit.add(new THREE.CylinderGeometry(0.03, 0.026, 0.045, 24), metal, hub.x, hub.y - 0.008, hub.z);
    kit.add(new THREE.CylinderGeometry(0.02, 0.031, 0.014, 24), frame, hub.x, hub.y + 0.034, hub.z);
    for (let i = 0; i < 2; i++) kit.add(new THREE.BoxGeometry(0.265, 0.012, 0.012).rotateY(Math.PI / 4 + (i * Math.PI) / 2), frame, hub.x, hub.y - 0.024, hub.z);
    const rotor = new THREE.Group();
    rotor.name = 'rotor';
    rotor.position.set(hub.x, hub.y + 0.024, hub.z);
    rotor.add(new THREE.Mesh(blade, frame));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.126, 32).rotateX(-Math.PI / 2), blur);
    disc.position.y = 0.003;
    rotor.add(disc);
    root.add(rotor);
  }
  dress(look, kit, { shell, frame, metal, glass, eye });
  kit.build(root);

  // ---- หมายเลขลำ ----
  const digits = canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#fff';
    ctx.font = '700 118px "Anuphan Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`0${number}`, 128, 70);
  });
  const print = new THREE.MeshStandardMaterial({ map: digits, color: colors.print, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  const label = (x: number, y: number, z: number, width: number, tilt: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 2), print);
    mesh.position.set(x, y, z);
    mesh.rotation.x = tilt;
    root.add(mesh);
  };
  // คิ้วของบอสมีไฟแถวแทน
  if (look !== 'boss') label(0, 0.13, 0.3365, 0.075, 0);
  label(0, 0.18, -0.15, 0.1, -Math.PI / 2);

  for (const m of [shell, frame, metal]) m.emissive.set('#ffffff');
  return rig(root, { shell, frame, metal, eye, halo });
}

/** วัสดุที่เปลี่ยนตามอาการของแต่ละลำ */
interface Lively {
  shell: THREE.MeshPhysicalMaterial;
  frame: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshStandardMaterial;
  eye: THREE.MeshBasicMaterial;
  halo: THREE.MeshBasicMaterial;
}

function rig(root: THREE.Group, m: Lively): DroneModel {
  const rotors = root.getObjectsByProperty('name', 'rotor');
  const halo = root.getObjectByName('halo')!;
  const eyeColor = m.halo.color.clone();
  for (const part of [m.shell, m.frame, m.metal]) part.emissiveIntensity = 0;
  return {
    root,
    spin: (angle) => rotors.forEach((r, i) => (r.rotation.y = i % 2 ? angle : -angle)),
    setGlow(flash, level, charge = 0) {
      m.shell.emissiveIntensity = m.frame.emissiveIntensity = m.metal.emissiveIntensity = flash * 0.75;
      m.eye.color.copy(eyeColor).multiplyScalar(level);
      m.halo.opacity = level;
      halo.scale.setScalar(1 + charge * 1.4);
    },
    copy() {
      const own = Object.fromEntries(Object.entries(m).map(([name, material]) => [name, material.clone()])) as unknown as Lively;
      own.eye.color.copy(eyeColor);
      const swap = new Map<unknown, THREE.Material>(Object.entries(m).map(([name, material]) => [material, own[name as keyof Lively]]));
      const twin = root.clone(true);
      twin.traverse((part) => {
        if (part instanceof THREE.Mesh) part.material = swap.get(part.material) ?? part.material;
      });
      return rig(twin, own);
    },
  };
}

/** ชิ้นส่วนที่ทำให้แต่ละแบบเงาไม่เหมือนกัน จำได้ตั้งแต่ยังไกล ต้องไม่ล้นขนาดที่ยิงโดน */
function dress(look: DroneLook, kit: Kit, { shell, frame, metal, glass, eye }: Record<'shell' | 'frame' | 'metal' | 'glass' | 'eye', THREE.Material>): void {
  const both = (points: XY[], thickness: number, bevel: number, material: THREE.Material, place: (g: THREE.BufferGeometry, side: 1 | -1) => THREE.BufferGeometry, radius = 0.012) => {
    kit.add(place(slab(outline(points, radius), thickness, bevel), 1), material);
    kit.add(place(slab(outline(mirrored(points), radius), thickness, bevel), -1), material);
  };
  if (look === 'swift') {
    // ครีบหางคู่กางเฉียง ปีกลู่หลัง และจมูกแหลม
    both([[0.06, 0], [0.12, 0], [0.24, 0.17], [0.17, 0.19]], 0.018, 0.005, shell, (g) => g.rotateX(-0.5).translate(0, 0.12, -0.22));
    both([[0.165, 0.16], [0.225, 0.145], [0.24, 0.17], [0.17, 0.19]], 0.022, 0.005, eye, (g) => g.rotateX(-0.5).translate(0, 0.12, -0.22), 0.006);
    both([[0.14, 0.12], [0.34, -0.3], [0.44, -0.42], [0.4, -0.24], [0.16, 0.24]], 0.022, 0.006, frame, (g) => g.rotateX(-Math.PI / 2).translate(0, -0.05, 0));
    kit.add(new THREE.ConeGeometry(0.05, 0.16, 6).rotateX(Math.PI / 2), frame, 0, -0.145, 0.3);
  }
  if (look === 'heavy' || look === 'boss') {
    // โล่เฉียงสองข้างหัว ลำกล้องคู่ใต้ท้อง และเกราะหลัง
    both([[0.2, -0.17], [0.36, -0.13], [0.43, 0.02], [0.4, 0.15], [0.26, 0.19], [0.2, 0.08]], 0.05, 0.013, shell, (g, side) => g.rotateY(side * 0.32).translate(side * 0.02, 0, 0.41));
    both([[0.24, -0.11], [0.35, -0.085], [0.395, 0.015], [0.375, 0.095], [0.28, 0.125], [0.24, 0.05]], 0.02, 0.006, frame, (g, side) => g.rotateY(side * 0.32).translate(side * 0.034, 0, 0.445));
    both([[0.26, -0.012], [0.36, 0.004], [0.36, 0.022], [0.26, 0.006]], 0.012, 0.003, eye, (g, side) => g.rotateY(side * 0.32).translate(side * 0.038, 0, 0.458), 0.003);
    for (const side of [1, -1]) {
      kit.add(new RoundedBoxGeometry(0.07, 0.075, 0.24, 2, 0.012), frame, side * 0.095, -0.17, 0.2);
      kit.add(new THREE.CylinderGeometry(0.021, 0.021, 0.24, 20).rotateX(Math.PI / 2), metal, side * 0.095, -0.17, 0.4);
      kit.add(new THREE.CylinderGeometry(0.031, 0.031, 0.06, 20).rotateX(Math.PI / 2), frame, side * 0.095, -0.17, 0.5);
      kit.add(new THREE.CylinderGeometry(0.017, 0.017, 0.064, 16).rotateX(Math.PI / 2), glass, side * 0.095, -0.17, 0.5);
      kit.add(new RoundedBoxGeometry(0.05, 0.06, 0.3, 2, 0.012), shell, side * 0.2, 0.12, -0.08);
    }
  }
  if (look === 'boss') {
    // มงกุฎห้าแฉก ปืนใหญ่บนไหล่ และไฟแถวบนคิ้ว
    const crown: XY[] = [[-0.2, 0], [0.2, 0], [0.235, 0.14], [0.12, 0.07], [0.07, 0.165], [0, 0.09], [-0.07, 0.165], [-0.12, 0.07], [-0.235, 0.14]];
    kit.add(slab(outline(crown, 0.008), 0.045, 0.01).rotateX(-0.22), frame, 0, 0.13, 0.17);
    kit.add(slab(outline(crown.map(([x, y]): XY => [x * 0.86, y * 0.8 + 0.008]), 0.006), 0.05, 0.008).rotateX(-0.22), shell, 0, 0.13, 0.178);
    for (let i = -2; i <= 2; i++) kit.add(new RoundedBoxGeometry(0.026, 0.012, 0.012, 1, 0.004), eye, i * 0.043, 0.122, 0.34);
    for (const side of [1, -1]) {
      kit.add(new RoundedBoxGeometry(0.1, 0.1, 0.26, 3, 0.02), shell, side * 0.36, 0.17, 0.02);
      kit.add(new RoundedBoxGeometry(0.106, 0.02, 0.2, 2, 0.006), frame, side * 0.36, 0.19, 0.02);
      kit.add(new THREE.CylinderGeometry(0.034, 0.034, 0.26, 24).rotateX(Math.PI / 2), metal, side * 0.36, 0.165, 0.26);
      kit.add(new THREE.CylinderGeometry(0.046, 0.042, 0.07, 8).rotateX(Math.PI / 2), frame, side * 0.36, 0.165, 0.38);
      kit.add(new THREE.CylinderGeometry(0.026, 0.026, 0.074, 20).rotateX(Math.PI / 2), eye, side * 0.36, 0.165, 0.38);
    }
  }
}
