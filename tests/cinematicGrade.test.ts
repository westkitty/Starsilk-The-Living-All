import { describe, expect, it } from 'vitest';
import {
  CinematicGradeShader,
  createCinematicGradePass,
} from '../src/scene/cinematicGradePass';

describe('AAA Visual Overhaul — Cinematic Grade Post-Processing Pass', () => {
  it('constructs ShaderPass with filmic, dread, vignette, grain, and chromatic uniforms', () => {
    const pass = createCinematicGradePass();
    expect(pass.uniforms.uTime.value).toBe(0);
    expect(pass.uniforms.uDread.value).toBe(0);
    expect(pass.uniforms.uVignette.value).toBeCloseTo(0.34, 4);
    expect(pass.uniforms.uGrain.value).toBeGreaterThan(0);
    expect(pass.uniforms.uChromatic.value).toBeGreaterThan(0);
    expect(CinematicGradeShader.fragmentShader).toContain('uDread');
    pass.dispose();
  });
});
