import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { quality } from '../quality';

/** ฉากที่คลิปวาดซ้ำด้วยการ์ดจอชุดของตัวเอง props คือชิ้นที่มีโอกาสเห็นตอนเล่น */
export interface Shot {
  scene: THREE.Scene;
  camera: THREE.Camera;
  props: readonly THREE.Object3D[];
}

export interface Studio {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** เงาตามขั้นความสวยปัจจุบัน */
  fitShadow(): void;
}

export function dressRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.domElement.setAttribute('aria-hidden', 'true');
}

/** แสงรอบตัวเป็นภาพที่การ์ดจอวาดเอง หายไปพร้อมการ์ดจอ ส่วนโมเดลกับลวดลาย three.js ส่งให้ใหม่เอง */
export function surround(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(new RoomEnvironment(), 0.04);
  pmrem.dispose();
  return texture;
}

/**
 * ฉากพร้อมไฟสตูดิโอสีขาว ใช้ร่วมกันทั้งปืนและโดรน จะได้ดูเป็นของชุดเดียวกัน 
 * เงาทำให้เห็นชั้นของเกราะ แต่ต้องวาดฉากซ้ำ จึงเปิดเฉพาะปืนซึ่งไม่ได้วาดทุกเฟรมตอนเล่น
 * โยน error ถ้าไม่มี WebGL
 * @param onRestore มือถืออาจยึดการ์ดจอคืนตอนแรมไม่พอ ได้กลับมาแล้วต้องวาดใหม่
 */
export function createStudio(onRestore: () => void, { shadows = false } = {}): Studio {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  dressRenderer(renderer);

  const scene = new THREE.Scene();
  scene.environment = surround(renderer);
  scene.environmentIntensity = 0.62;
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    scene.environment = surround(renderer);
    onRestore();
  });

  const light = (color: string, intensity: number, x: number, y: number, z: number) => {
    const l = new THREE.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  };
  const key = light('#ffffff', 1.9, 2.5, 7, 4.5);
  const fitShadow = () => {
    const { shadow } = key;
    if (shadow.mapSize.x === quality.shadowSize) return;
    shadow.mapSize.setScalar(quality.shadowSize);
    // three.js สร้างแผ่นใหม่ให้เองตอนวาด
    shadow.map?.depthTexture?.dispose();
    shadow.map?.dispose();
    shadow.map = null;
  };
  if (shadows) {
    renderer.shadowMap.enabled = true;
    key.castShadow = true;
    fitShadow();
    key.shadow.normalBias = 0.015;
    key.shadow.radius = 3;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 18 });
  }
  light('#e8f0ff', 0.45, -6, 2, 2);
  light('#ffffff', 0.8, 3, 1, -6);
  return { renderer, scene, fitShadow };
}
