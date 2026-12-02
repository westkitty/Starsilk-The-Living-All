import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TouchInteractionEngine, LONG_PRESS_MS } from '../src/cartographer/touchEngine';
import { bindCanvasInput } from '../src/cartographer/canvasInputBinding';

let clock = 0;

function ptr(type: string, pointerId: number, x: number, y: number, pointerType = 'touch', pressure = 0.5): Event {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { pointerId, clientX: x, clientY: y, pointerType, pressure });
  return e;
}

function setup() {
  const target = new EventTarget();
  const engine = new TouchInteractionEngine();
  const calls = {
    tap: [] as [number, number][],
    longPress: [] as [number, number][],
    placement: [] as [number, number][],
    strokes: [] as number[],
    orbitEvents: 0,
  };
  const dispose = bindCanvasInput(
    engine,
    {
      onTap: (x, y) => calls.tap.push([x, y]),
      onLongPress: (x, y) => calls.longPress.push([x, y]),
      onPlacementTap: (x, y) => calls.placement.push([x, y]),
      onStylusStroke: (s) => calls.strokes.push(s.length),
    },
    { listenOn: target, now: () => clock },
  );
  // Stands in for OrbitControls, registered after the binding on the same element.
  for (const t of ['pointerdown', 'pointermove', 'pointerup']) {
    target.addEventListener(t, () => {
      calls.orbitEvents += 1;
    });
  }
  return { target, engine, calls, dispose };
}

describe('Canvas input binding (R26/R29/R31 runtime wiring)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1000;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports a still tap and suppresses no orbit for it', () => {
    const { target, calls, engine } = setup();
    target.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    clock += 80;
    target.dispatchEvent(ptr('pointerup', 1, 102, 101));
    expect(calls.tap).toEqual([[100, 100]]);
    expect(engine.getState()).toBe('idle');
  });

  it('turns a drag into camera_drag (no tap) and suppresses the trailing ghost click', () => {
    const { target, calls, engine } = setup();
    target.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    clock += 16;
    target.dispatchEvent(ptr('pointermove', 1, 160, 100));
    expect(engine.getState()).toBe('camera_drag');
    clock += 16;
    target.dispatchEvent(ptr('pointerup', 1, 160, 100));
    expect(calls.tap).toHaveLength(0);
    const click = new Event('click', { cancelable: true });
    let reached = false;
    target.addEventListener('click', () => (reached = true));
    target.dispatchEvent(click);
    expect(reached).toBe(false);
  });

  it('fires long-press from a timer without any pointer movement', () => {
    const { target, calls } = setup();
    target.dispatchEvent(ptr('pointerdown', 1, 50, 60));
    clock += LONG_PRESS_MS + 20;
    vi.advanceTimersByTime(LONG_PRESS_MS + 20);
    expect(calls.longPress).toEqual([[50, 60]]);
    target.dispatchEvent(ptr('pointerup', 1, 50, 60));
    expect(calls.tap).toHaveLength(0);
  });

  it('pinch then single-finger release never produces a tap or long-press', () => {
    const { target, calls, engine } = setup();
    target.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    target.dispatchEvent(ptr('pointerdown', 2, 200, 100));
    expect(engine.getState()).toBe('multitouch');
    expect(engine.canActivateStarKnife(true)).toBe(false);
    target.dispatchEvent(ptr('pointerup', 2, 200, 100));
    expect(engine.getState()).toBe('camera_drag');
    clock += 2000;
    vi.advanceTimersByTime(2000);
    target.dispatchEvent(ptr('pointerup', 1, 100, 100));
    expect(calls.tap).toHaveLength(0);
    expect(calls.longPress).toHaveLength(0);
    expect(engine.canActivateStarKnife(true)).toBe(true);
  });

  it('consumes pen strokes in stylus mode so the camera never orbits, with palm rejection', () => {
    const { target, calls, engine } = setup();
    engine.setStylusDrawingMode(true);
    target.dispatchEvent(ptr('pointerdown', 7, 10, 10, 'pen', 0.3));
    expect(engine.getState()).toBe('stylus_draw');
    // Palm lands mid-stroke: ignored, stroke continues.
    target.dispatchEvent(ptr('pointerdown', 8, 300, 300, 'touch'));
    expect(engine.getState()).toBe('stylus_draw');
    target.dispatchEvent(ptr('pointermove', 7, 20, 12, 'pen', 0.6));
    target.dispatchEvent(ptr('pointermove', 7, 30, 15, 'pen', 0.9));
    target.dispatchEvent(ptr('pointerup', 8, 300, 300, 'touch'));
    target.dispatchEvent(ptr('pointerup', 7, 30, 15, 'pen'));
    expect(calls.strokes).toEqual([3]);
    expect(calls.orbitEvents).toBe(0);
    // Fingers still pan while stylus mode is on.
    target.dispatchEvent(ptr('pointerdown', 9, 100, 100, 'touch'));
    expect(engine.getState()).toBe('candidate_tap');
    expect(calls.orbitEvents).toBe(1);
  });

  it('reports placement taps in precision mode but lets drags orbit', () => {
    const { target, calls, engine } = setup();
    engine.setPrecisionPlacementMode(true);
    target.dispatchEvent(ptr('pointerdown', 1, 40, 40));
    target.dispatchEvent(ptr('pointerup', 1, 41, 40));
    expect(calls.placement).toEqual([[40, 40]]);
    target.dispatchEvent(ptr('pointerdown', 2, 40, 40));
    target.dispatchEvent(ptr('pointermove', 2, 120, 40));
    expect(engine.getState()).toBe('camera_drag');
    target.dispatchEvent(ptr('pointerup', 2, 120, 40));
    expect(calls.placement).toHaveLength(1);
    expect(engine.getState()).toBe('precision_place');
  });

  it('refuses Star Knife confirmation while a gizmo drag owns input, allows it after cancel', () => {
    const { target, engine } = setup();
    engine.setTransformDragging(true);
    expect(engine.canActivateStarKnife(true)).toBe(false);
    engine.setTransformDragging(false);
    target.dispatchEvent(ptr('pointerdown', 1, 10, 10));
    target.dispatchEvent(ptr('pointercancel', 1, 10, 10));
    expect(engine.getState()).toBe('cancelled');
    expect(engine.canActivateStarKnife(true)).toBe(true);
    expect(engine.canActivateStarKnife(false)).toBe(false);
  });

  it('disposes all listeners', () => {
    const { target, calls, dispose } = setup();
    dispose();
    target.dispatchEvent(ptr('pointerdown', 1, 10, 10));
    target.dispatchEvent(ptr('pointerup', 1, 10, 10));
    expect(calls.tap).toHaveLength(0);
  });
});
