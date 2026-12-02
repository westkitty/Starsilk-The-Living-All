import { LONG_PRESS_MS, type PointerInputKind, type TouchInteractionEngine } from './touchEngine';

export interface StylusStrokeSample {
  x: number;
  y: number;
  pressure: number;
}

export interface CanvasInputHandlers {
  /** Short, still tap (selection / clear selection). */
  onTap?: (x: number, y: number, pointerType: PointerInputKind) => void;
  /** Stationary press held for LONG_PRESS_MS (contextual actions, Star Knife *prompt* only). */
  onLongPress?: (x: number, y: number) => void;
  /** Tap while precision placement mode is active. */
  onPlacementTap?: (x: number, y: number, pointerType: PointerInputKind) => void;
  /** Pen stroke drawn while stylus mode is active (screen-space samples with pressure). */
  onStylusStroke?: (samples: StylusStrokeSample[]) => void;
  /** Live stroke preview while the pen is still down. */
  onStylusProgress?: (samples: StylusStrokeSample[]) => void;
}

export interface CanvasInputBindingOptions {
  /** Element whose listeners are registered (capture phase). */
  listenOn: EventTarget;
  /** Filter for events that belong to the canvas (e.g. `e.target === canvas`). */
  accept?: (e: Event) => boolean;
  /** Converts client coordinates into canvas-local coordinates. */
  toLocal?: (clientX: number, clientY: number) => { x: number; y: number };
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface PointerLike extends Event {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  pressure: number;
}

/**
 * Routes real canvas pointer events through the authoritative {@link TouchInteractionEngine}
 * (R26/R29/R31). Listeners are registered in the capture phase on a parent element so the
 * engine sees every gesture before OrbitControls / TransformControls; pen strokes in stylus
 * mode are consumed here so they never orbit the camera.
 */
export function bindCanvasInput(
  engine: TouchInteractionEngine,
  handlers: CanvasInputHandlers,
  opts: CanvasInputBindingOptions,
): () => void {
  const accept = opts.accept ?? (() => true);
  const toLocal = opts.toLocal ?? ((x: number, y: number) => ({ x, y }));
  const now = opts.now ?? (() => performance.now());
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let longPressTimer: unknown = null;
  let stroke: StylusStrokeSample[] | null = null;
  let strokePointerId: number | null = null;
  const consumed = new Set<number>();

  const cancelTimer = () => {
    if (longPressTimer !== null) {
      clearTimer(longPressTimer);
      longPressTimer = null;
    }
  };

  const consume = (e: Event) => {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };

  const onDown = (ev: Event) => {
    if (!accept(ev)) return;
    const e = ev as PointerLike;
    const p = toLocal(e.clientX, e.clientY);
    const res = engine.onPointerDown(e.pointerId, e.pointerType, p.x, p.y, now(), e.pressure || 0.5);
    cancelTimer();

    if (res.ignored) {
      consumed.add(e.pointerId);
      consume(e);
      return;
    }
    if (res.state === 'stylus_draw') {
      stroke = [{ x: p.x, y: p.y, pressure: e.pressure || 0.5 }];
      strokePointerId = e.pointerId;
      consumed.add(e.pointerId);
      try {
        (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
      consume(e);
      return;
    }
    if (res.state === 'candidate_tap') {
      longPressTimer = setTimer(() => {
        longPressTimer = null;
        const lp = engine.pollLongPress(now());
        if (lp.longPressReady) handlers.onLongPress?.(lp.longPressReady.x, lp.longPressReady.y);
      }, LONG_PRESS_MS + 10);
    }
  };

  const onMove = (ev: Event) => {
    if (!accept(ev)) return;
    const e = ev as PointerLike;
    if (engine.getPointerCount() === 0 && !consumed.has(e.pointerId)) return; // hover
    const p = toLocal(e.clientX, e.clientY);
    const res = engine.onPointerMove(e.pointerId, p.x, p.y, now(), e.pressure || 0.5);
    if (res.state !== 'candidate_tap') cancelTimer();
    if (stroke && strokePointerId === e.pointerId) {
      stroke.push({ x: p.x, y: p.y, pressure: e.pressure || 0.5 });
      handlers.onStylusProgress?.(stroke);
    }
    if (consumed.has(e.pointerId)) consume(e);
  };

  const finish = (ev: Event, cancelled: boolean) => {
    if (!accept(ev)) return;
    const e = ev as PointerLike;
    cancelTimer();
    const res = cancelled ? engine.onPointerCancel(e.pointerId, now()) : engine.onPointerUp(e.pointerId, now());
    const wasConsumed = consumed.delete(e.pointerId);

    if (stroke && strokePointerId === e.pointerId) {
      const finished = stroke;
      stroke = null;
      strokePointerId = null;
      if (!cancelled && finished.length >= 2) handlers.onStylusStroke?.(finished);
      else handlers.onStylusProgress?.([]);
    } else if (!cancelled && res.placementTap) {
      handlers.onPlacementTap?.(res.placementTap.x, res.placementTap.y, res.placementTap.pointerType);
    } else if (!cancelled && res.tapCandidate) {
      handlers.onTap?.(res.tapCandidate.x, res.tapCandidate.y, res.tapCandidate.pointerType);
    }
    if (wasConsumed) consume(e);
  };

  const onUp = (ev: Event) => finish(ev, false);
  const onCancel = (ev: Event) => finish(ev, true);

  // Ghost-click suppression after drags, pinches, long-presses and pen strokes.
  const onClick = (ev: Event) => {
    if (!accept(ev)) return;
    if (engine.shouldSuppressSyntheticClick(now())) consume(ev);
  };
  // Long-press must not open the browser context menu over the canvas on touch devices.
  const onContextMenu = (ev: Event) => {
    if (!accept(ev)) return;
    if (ev.cancelable) ev.preventDefault();
  };

  const t = opts.listenOn;
  const cap: AddEventListenerOptions = { capture: true };
  t.addEventListener('pointerdown', onDown, cap);
  t.addEventListener('pointermove', onMove, cap);
  t.addEventListener('pointerup', onUp, cap);
  t.addEventListener('pointercancel', onCancel, cap);
  t.addEventListener('click', onClick, cap);
  t.addEventListener('contextmenu', onContextMenu, cap);

  return () => {
    cancelTimer();
    t.removeEventListener('pointerdown', onDown, cap);
    t.removeEventListener('pointermove', onMove, cap);
    t.removeEventListener('pointerup', onUp, cap);
    t.removeEventListener('pointercancel', onCancel, cap);
    t.removeEventListener('click', onClick, cap);
    t.removeEventListener('contextmenu', onContextMenu, cap);
    engine.resetToIdle();
  };
}
