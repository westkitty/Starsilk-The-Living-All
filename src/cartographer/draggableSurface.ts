export interface DraggablePosition {
  x: number;
  y: number;
}

export interface DraggableSurfaceOptions {
  storageKey: string;
  clickThresholdPx?: number;
  ignoreInteractive?: boolean;
  marginPx?: number;
}

export interface DraggableSurfaceHandle {
  resetPosition(): void;
  clampToViewport(): void;
  destroy(): void;
}

const STORAGE_PREFIX = 'starsilk_hud_pos_v1:';

export function clampPositionToViewport(
  x: number,
  y: number,
  elWidth: number,
  elHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  marginPx = 8,
): DraggablePosition {
  const maxX = Math.max(marginPx, viewportWidth - elWidth - marginPx);
  const maxY = Math.max(marginPx, viewportHeight - elHeight - marginPx);
  return {
    x: Math.round(Math.max(marginPx, Math.min(maxX, x))),
    y: Math.round(Math.max(marginPx, Math.min(maxY, y))),
  };
}

function loadSavedPosition(storageKey: string): DraggablePosition | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_PREFIX + storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraggablePosition>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function savePosition(storageKey: string, pos: DraggablePosition): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_PREFIX + storageKey, JSON.stringify(pos));
  } catch {
    // Ignore quota or private browsing errors
  }
}

function clearSavedPosition(storageKey: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(STORAGE_PREFIX + storageKey);
  } catch {
    // Ignore
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('.hud-drag-grip')) return false;
  return Boolean(target.closest('button, input, select, textarea, option, a, label'));
}

/**
 * Makes any fixed-position HUD surface draggable by mouse, touch, or stylus,
 * preserving normal click/tap behavior below `clickThresholdPx` and persisting
 * viewport-clamped coordinates across sessions.
 */
export function makeDraggableSurface(
  el: HTMLElement,
  options: DraggableSurfaceOptions,
): DraggableSurfaceHandle {
  const threshold = options.clickThresholdPx ?? 6;
  const ignoreInteractive = options.ignoreInteractive ?? true;
  const margin = options.marginPx ?? 8;

  el.dataset.draggable = 'true';

  let activePointerId: number | null = null;
  let startClientX = 0;
  let startClientY = 0;
  let startLeft = 0;
  let startTop = 0;
  let didDrag = false;
  let suppressNextClick = false;
  let currentPos: DraggablePosition | null = loadSavedPosition(options.storageKey);

  const applyPosition = (pos: DraggablePosition) => {
    const rect = el.getBoundingClientRect();
    const w = rect.width || el.offsetWidth || 120;
    const h = rect.height || el.offsetHeight || 44;
    const clamped = clampPositionToViewport(
      pos.x,
      pos.y,
      w,
      h,
      window.innerWidth,
      window.innerHeight,
      margin,
    );
    currentPos = clamped;
    el.style.position = 'fixed';
    el.style.left = `${clamped.x}px`;
    el.style.top = `${clamped.y}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
  };

  if (currentPos && typeof window !== 'undefined') {
    applyPosition(currentPos);
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (ignoreInteractive && isInteractiveTarget(e.target)) return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    activePointerId = e.pointerId;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startLeft = rect.left;
    startTop = rect.top;
    didDrag = false;

    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events in tests may not support pointer capture
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startClientX;
    const dy = e.clientY - startClientY;
    if (!didDrag && Math.hypot(dx, dy) < threshold) return;

    if (!didDrag) {
      didDrag = true;
      el.classList.add('is-dragging');
    }
    applyPosition({ x: startLeft + dx, y: startTop + dy });
  };

  const finishDrag = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    activePointerId = null;
    el.classList.remove('is-dragging');
    try {
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    if (didDrag && currentPos) {
      suppressNextClick = true;
      savePosition(options.storageKey, currentPos);
      window.setTimeout(() => {
        suppressNextClick = false;
      }, 80);
    }
    didDrag = false;
  };

  const onClickCapture = (e: MouseEvent) => {
    if (!suppressNextClick) return;
    suppressNextClick = false;
    e.stopImmediatePropagation();
    e.preventDefault();
  };

  const onResize = () => {
    if (!currentPos) return;
    if (el.style.display === 'none') return;
    applyPosition(currentPos);
  };

  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', finishDrag);
  el.addEventListener('pointercancel', finishDrag);
  el.addEventListener('click', onClickCapture, true);
  window.addEventListener('resize', onResize);

  return {
    resetPosition() {
      currentPos = null;
      clearSavedPosition(options.storageKey);
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
      el.style.transform = '';
    },
    clampToViewport() {
      if (!currentPos) return;
      applyPosition(currentPos);
    },
    destroy() {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', finishDrag);
      el.removeEventListener('pointercancel', finishDrag);
      el.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('resize', onResize);
    },
  };
}
