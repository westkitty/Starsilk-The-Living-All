import { describe, expect, it } from 'vitest';
import { clampPositionToViewport } from '../src/cartographer/draggableSurface';

describe('Draggable HUD & Top-Right Show HUD Clamping', () => {
  it('preserves valid in-bounds coordinates', () => {
    const pos = clampPositionToViewport(320, 180, 120, 48, 1280, 800);
    expect(pos).toEqual({ x: 320, y: 180 });
  });

  it('clamps negative coordinates to viewport margin', () => {
    const pos = clampPositionToViewport(-50, -25, 120, 48, 1280, 800, 8);
    expect(pos).toEqual({ x: 8, y: 8 });
  });

  it('clamps right and bottom overflow inside desktop and mobile viewports', () => {
    const desktop = clampPositionToViewport(2000, 1200, 112, 48, 1440, 900, 8);
    expect(desktop).toEqual({ x: 1320, y: 844 });

    const mobile = clampPositionToViewport(400, 900, 112, 48, 390, 844, 8);
    expect(mobile).toEqual({ x: 270, y: 788 });
  });
});
