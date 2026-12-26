import {
  AdditiveBlending,
  CanvasTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  type Object3D,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
} from 'three';
import SpriteText from 'three-spritetext';

const SPHERE_RADIUS = 7;
const sphereGeometry = new SphereGeometry(SPHERE_RADIUS, 32, 24);
let glowTexture: CanvasTexture | null = null;

/** Soft radial gradient used as a halo behind each sphere (created once, shared). */
function getGlowTexture(): CanvasTexture {
  if (glowTexture) {
    return glowTexture;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(
      size / 2,
      size / 2,
      0,
      size / 2,
      size / 2,
      size / 2,
    );
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  glowTexture = new CanvasTexture(canvas);
  return glowTexture;
}

export interface RoleSphereOptions {
  title: string;
  color: string;
  dimmed: boolean;
  selected: boolean;
  darkTheme: boolean;
}

export function createRoleSphere({
  title,
  color,
  dimmed,
  selected,
  darkTheme,
}: RoleSphereOptions): Object3D {
  const group = new Group();

  const material = new MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: dimmed ? 0.05 : 0.55,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: dimmed ? 0.18 : 1,
  });
  const sphere = new Mesh(sphereGeometry, material);
  if (selected) {
    sphere.scale.setScalar(1.25);
  }
  group.add(sphere);

  if (!dimmed) {
    const glow = new Sprite(
      new SpriteMaterial({
        map: getGlowTexture(),
        color,
        transparent: true,
        opacity: darkTheme ? 0.85 : 0.45,
        blending: darkTheme ? AdditiveBlending : NormalBlending,
        depthWrite: false,
      }),
    );
    const glowSize = selected ? 46 : 34;
    glow.scale.set(glowSize, glowSize, 1);
    group.add(glow);
  }

  const label = new SpriteText(title, 4.2, darkTheme ? '#f8fafc' : '#0f172a');
  label.fontWeight = '600';
  label.backgroundColor = darkTheme ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.8)';
  label.padding = 2;
  label.borderRadius = 3;
  label.position.y = SPHERE_RADIUS + 9;
  label.material.depthWrite = false;
  label.material.opacity = dimmed ? 0.25 : 1;
  label.material.transparent = true;
  group.add(label);

  return group;
}
