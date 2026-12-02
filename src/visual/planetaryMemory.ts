import * as THREE from 'three';
import { hash01 } from './fx';

/**
 * Planetary Memory (Visual Proposal #2): bodies visibly record what happened to them.
 *
 * A small equirectangular memory texture per body (R: fracture glow, G: local hydrological
 * scar, B: local atmospheric stain, A: local biosphere harvest) is written from real contact
 * points, while planet-wide shifts (oceans receding, biosphere dying, air converting) come
 * straight from simulation scalars that were previously never drawn. Marks persist.
 */

export const MEMORY_W = 256;
export const MEMORY_H = 128;
const MAX_DEPOSITS = 32;

export type MemoryKind = 'fracture' | 'harvest' | 'stain' | 'flood';

interface Deposit {
  lat: number;
  lon: number;
  kind: MemoryKind;
  strength: number;
  radius: number; // radians
  seed: number;
}

export class PlanetaryMemory {
  public readonly texture: THREE.DataTexture;
  private readonly data: Uint8Array;
  private deposits: Deposit[] = [];
  private dirty = true;
  private lastBake = -Infinity;

  constructor() {
    this.data = new Uint8Array(MEMORY_W * MEMORY_H * 4);
    this.texture = new THREE.DataTexture(this.data, MEMORY_W, MEMORY_H, THREE.RGBAFormat);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.needsUpdate = true;
  }

  /**
   * Planet-local unit direction → (lat, lon) in radians, matching THREE.SphereGeometry UVs
   * (u = φ/2π with x = −cos φ·sin θ, z = sin φ·sin θ; v = 0.5 + lat/π), so texture texels
   * land exactly where the surface map puts them.
   */
  public static toLatLon(dirLocal: THREE.Vector3): { lat: number; lon: number } {
    const n = dirLocal.clone().normalize();
    let phi = Math.atan2(n.z, -n.x);
    if (phi < 0) phi += Math.PI * 2;
    return { lat: Math.asin(THREE.MathUtils.clamp(n.y, -1, 1)), lon: phi - Math.PI };
  }

  /**
   * Records an event at a location. Nearby deposits of the same kind reinforce each other
   * instead of piling up, so continuous work deepens one scar.
   */
  public deposit(lat: number, lon: number, kind: MemoryKind, strength: number, radius = 0.35): void {
    for (const d of this.deposits) {
      if (d.kind !== kind) continue;
      const ang = Math.acos(
        THREE.MathUtils.clamp(Math.sin(lat) * Math.sin(d.lat) + Math.cos(lat) * Math.cos(d.lat) * Math.cos(lon - d.lon), -1, 1),
      );
      if (ang < d.radius * 0.5) {
        d.strength = Math.min(1.5, d.strength + strength);
        d.radius = Math.min(1.2, Math.max(d.radius, radius) + strength * 0.02);
        this.dirty = true;
        return;
      }
    }
    this.deposits.push({ lat, lon, kind, strength: Math.min(1.5, strength), radius, seed: this.deposits.length * 7919 + 13 });
    if (this.deposits.length > MAX_DEPOSITS) this.deposits.shift();
    this.dirty = true;
  }

  public getDeposits(): readonly Deposit[] {
    return this.deposits;
  }

  public clear(): void {
    this.deposits = [];
    this.dirty = true;
  }

  /** Re-bakes the texture (throttled; call every frame). Returns true when it re-baked. */
  public bake(nowSeconds: number, minInterval = 0.25): boolean {
    if (!this.dirty || nowSeconds - this.lastBake < minInterval) return false;
    this.lastBake = nowSeconds;
    this.dirty = false;
    const data = this.data;
    data.fill(0);
    for (const d of this.deposits) {
      const cosLat0 = Math.cos(d.lat);
      const sinLat0 = Math.sin(d.lat);
      // Bounding box in pixels (wrap in longitude).
      const latSpan = d.radius * 1.6;
      const y0 = Math.max(0, Math.floor(((d.lat - latSpan + Math.PI / 2) / Math.PI) * MEMORY_H));
      const y1 = Math.min(MEMORY_H - 1, Math.ceil(((d.lat + latSpan + Math.PI / 2) / Math.PI) * MEMORY_H));
      const lonSpan = Math.min(Math.PI, latSpan / Math.max(0.15, cosLat0));
      const xc = ((d.lon + Math.PI) / (Math.PI * 2)) * MEMORY_W;
      const xr = Math.ceil((lonSpan / (Math.PI * 2)) * MEMORY_W);
      const channel = d.kind === 'fracture' ? 0 : d.kind === 'flood' ? 1 : d.kind === 'stain' ? 2 : 3;
      for (let y = y0; y <= y1; y++) {
        const lat = ((y + 0.5) / MEMORY_H) * Math.PI - Math.PI / 2;
        const sinLat = Math.sin(lat);
        const cosLat = Math.cos(lat);
        for (let xi = -xr; xi <= xr; xi++) {
          const x = ((Math.floor(xc) + xi) % MEMORY_W + MEMORY_W) % MEMORY_W;
          const lon = ((x + 0.5) / MEMORY_W) * Math.PI * 2 - Math.PI;
          const cosAng = sinLat0 * sinLat + cosLat0 * cosLat * Math.cos(lon - d.lon);
          const ang = Math.acos(THREE.MathUtils.clamp(cosAng, -1, 1));
          const r = ang / d.radius;
          if (r > 1.6) continue;
          let v: number;
          if (d.kind === 'fracture') {
            // Anisotropic cracks: radial fault lines with jitter, brightest near the origin.
            const bearing = Math.atan2(Math.sin(lon - d.lon) * cosLat, cosLat0 * sinLat - sinLat0 * cosLat * Math.cos(lon - d.lon));
            const rays = 5 + Math.floor(hash01(d.seed) * 4);
            const jitter = Math.sin(r * 9 + d.seed) * 0.12;
            const rayPhase = (bearing / (Math.PI * 2)) * rays + hash01(d.seed + 1) * rays + jitter;
            const lineDist = Math.abs(rayPhase - Math.round(rayPhase));
            const width = 0.06 + 0.05 * (1 - r);
            const line = Math.max(0, 1 - lineDist / width);
            v = line * Math.max(0, 1 - r / 1.5) + Math.max(0, 1 - r * 3) * 0.6;
          } else {
            v = Math.max(0, 1 - r * r);
          }
          v = Math.min(1, v * d.strength);
          const i = (y * MEMORY_W + x) * 4 + channel;
          data[i] = Math.max(data[i], Math.round(v * 255));
        }
      }
    }
    this.texture.needsUpdate = true;
    return true;
  }
}

/** Shader uniforms carrying a body's memory and planet-wide state. */
export interface MemoryUniforms {
  uMemTex: { value: THREE.Texture };
  uMemHydro: { value: number };
  uMemBio: { value: number };
  uMemConv: { value: number };
}

/** Memory kind implied by a registry effect kind. */
export function memoryKindForEffect(effectKind: string | undefined): MemoryKind {
  switch (effectKind) {
    case 'biomass_crucible':
      return 'harvest';
    case 'hydrological_surge':
      return 'flood';
    case 'barometric_vortex':
    case 'spore_colonization':
      return 'stain';
    default:
      return 'fracture';
  }
}

export function createMemoryUniforms(memory: PlanetaryMemory): MemoryUniforms {
  return {
    uMemTex: { value: memory.texture },
    uMemHydro: { value: 0 },
    uMemBio: { value: 0 },
    uMemConv: { value: 0 },
  };
}

/**
 * Injects memory into a Standard material that uses an equirect `map` (canon Fallenstar):
 * receding shallow seas become salt flats, vegetation browns as the biosphere is harvested,
 * the surface takes the converted air's tint, and fractures glow from their contact points.
 */
export function injectPlanetaryMemory(material: THREE.MeshStandardMaterial, uniforms: MemoryUniforms): void {
  if (material.userData.memInjected) return;
  material.userData.memInjected = true;
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uMemTex;
uniform float uMemHydro;
uniform float uMemBio;
uniform float uMemConv;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
  {
    vec4 mem = texture2D(uMemTex, vMapUv);
    vec3 c = diffuseColor.rgb;
    float ocean = smoothstep(0.04, 0.16, c.b - max(c.r, c.g));
    float shallow = clamp(dot(c, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
    float recede = ocean * smoothstep(1.0 - uMemHydro * 1.1, 1.0 - uMemHydro * 0.9, shallow + mem.g * 0.5);
    c = mix(c, vec3(0.78, 0.74, 0.66), recede * 0.85);
    float veg = smoothstep(0.02, 0.1, c.g - max(c.r, c.b));
    float harvest = clamp(uMemBio + mem.a * 0.6, 0.0, 1.0);
    c = mix(c, vec3(dot(c, vec3(0.4, 0.4, 0.2))) * vec3(1.05, 0.92, 0.78), veg * harvest * 0.85);
    c = mix(c, c * vec3(0.92, 1.04, 0.82), uMemConv * 0.35 + mem.b * 0.3);
    c *= 1.0 - mem.r * 0.55;
    diffuseColor.rgb = c;
  }
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_MAP
  totalEmissiveRadiance += vec3(1.0, 0.28, 0.08) * pow(texture2D(uMemTex, vMapUv).r, 1.4) * 1.6;
#endif`,
      );
  };
  material.customProgramCacheKey = () => `planet-memory-v1|${prevKey ? prevKey() : ''}`;
  material.needsUpdate = true;
}
