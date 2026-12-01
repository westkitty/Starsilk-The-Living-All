import * as THREE from 'three';

export type LivingAllRenderProfileId =
  | 'astronomical_realism'
  | 'cinematic_contrast'
  | 'cel_shaded_starsilk'
  | 'asset_inspection'
  | 'low_resource';

export interface RenderProfileSpec {
  id: LivingAllRenderProfileId;
  label: string;
  exposure: number;
  ambientIntensity: number;
  pixelRatioCap: number;
  backgroundHex: number;
}

export const RENDER_PROFILES: RenderProfileSpec[] = [
  { id: 'astronomical_realism', label: 'Astronomical Realism', exposure: 1.1, ambientIntensity: 0.45, pixelRatioCap: 2, backgroundHex: 0x03050a },
  { id: 'cinematic_contrast', label: 'Cinematic Contrast', exposure: 1.25, ambientIntensity: 0.3, pixelRatioCap: 2, backgroundHex: 0x020306 },
  { id: 'cel_shaded_starsilk', label: 'Cel-Shaded Starsilk', exposure: 1.3, ambientIntensity: 0.95, pixelRatioCap: 2, backgroundHex: 0x091122 },
  { id: 'asset_inspection', label: 'Asset Inspection', exposure: 1.15, ambientIntensity: 1.1, pixelRatioCap: 2, backgroundHex: 0x0b0f17 },
  { id: 'low_resource', label: 'Low-Resource Interactive', exposure: 1.05, ambientIntensity: 0.6, pixelRatioCap: 1, backgroundHex: 0x04060b },
];

export function applyRenderProfile(
  profileId: LivingAllRenderProfileId,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  ambientLight?: THREE.AmbientLight,
): RenderProfileSpec {
  const spec = RENDER_PROFILES.find((p) => p.id === profileId) || RENDER_PROFILES[0];
  renderer.toneMappingExposure = spec.exposure;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, spec.pixelRatioCap));
  scene.background = new THREE.Color(spec.backgroundHex);
  if (ambientLight) {
    ambientLight.intensity = spec.ambientIntensity;
  }
  return spec;
}
