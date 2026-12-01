export type InteractionOwnerState =
  | 'idle'
  | 'candidate_tap'
  | 'camera_drag'
  | 'multitouch'
  | 'context_menu'
  | 'precision_place'
  | 'stylus_draw'
  | 'transform_drag'
  | 'ui_scroll'
  | 'cancelled';

export type PointerInputKind = 'mouse' | 'touch' | 'pen';

export interface ActivePointer {
  pointerId: number;
  pointerType: PointerInputKind;
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTimeMs: number;
  pressure: number;
}

export interface PickCandidate {
  id: string;
  label: string;
  kind: string;
  screenDistPx: number;
}

export interface TouchTransitionResult {
  state: InteractionOwnerState;
  tapCandidate?: { x: number; y: number; pointerType: PointerInputKind };
  longPressReady?: { x: number; y: number };
  ghostClickSuppressed: boolean;
  starKnifeAllowed: boolean;
}

const TAP_MAX_DIST_PX = 12;
const LONG_PRESS_MS = 520;

/**
 * Authoritative input-ownership and gesture-arbitration state machine (R26, R28, R29).
 * Ensures one owner per gesture, clean pointer cancellation, second-finger transitions,
 * pen vs finger distinction, and Star Knife safety against accidental gestures.
 */
export class TouchInteractionEngine {
  private state: InteractionOwnerState = 'idle';
  private pointers = new Map<number, ActivePointer>();
  private lastGestureEndMs = 0;
  private transformLocked = false;
  private precisionMode = false;
  private stylusMode = false;

  public getState(): InteractionOwnerState {
    return this.state;
  }

  public getPointerCount(): number {
    return this.pointers.size;
  }

  public setPrecisionPlacementMode(enabled: boolean): void {
    this.precisionMode = enabled;
    if (enabled && this.pointers.size === 0) {
      this.state = 'precision_place';
    } else if (!enabled && this.state === 'precision_place') {
      this.state = 'idle';
    }
  }

  public setStylusDrawingMode(enabled: boolean): void {
    this.stylusMode = enabled;
    if (!enabled && this.state === 'stylus_draw') {
      this.state = 'idle';
    }
  }

  public setTransformDragging(active: boolean): void {
    this.transformLocked = active;
    if (active) {
      this.state = 'transform_drag';
    } else if (this.state === 'transform_drag') {
      this.state = this.pointers.size > 0 ? 'camera_drag' : 'idle';
    }
  }

  public notifyUiScrollStart(): void {
    this.state = 'ui_scroll';
  }

  public notifyUiScrollEnd(): void {
    if (this.state === 'ui_scroll') {
      this.state = 'idle';
    }
  }

  public onPointerDown(
    pointerId: number,
    rawType: string,
    x: number,
    y: number,
    nowMs: number,
    pressure = 0.5,
  ): TouchTransitionResult {
    const pointerType: PointerInputKind =
      rawType === 'pen' ? 'pen' : rawType === 'touch' ? 'touch' : 'mouse';

    this.pointers.set(pointerId, {
      pointerId,
      pointerType,
      x,
      y,
      startX: x,
      startY: y,
      startTimeMs: nowMs,
      pressure,
    });

    if (this.transformLocked) {
      this.state = 'transform_drag';
    } else if (this.precisionMode && this.pointers.size === 1) {
      this.state = 'precision_place';
    } else if (pointerType === 'pen' && this.stylusMode && this.pointers.size === 1) {
      this.state = 'stylus_draw';
    } else if (this.pointers.size >= 2) {
      this.state = 'multitouch';
    } else {
      this.state = 'candidate_tap';
    }

    return {
      state: this.state,
      ghostClickSuppressed: false,
      starKnifeAllowed: false,
    };
  }

  public onPointerMove(
    pointerId: number,
    x: number,
    y: number,
    nowMs: number,
    pressure = 0.5,
  ): TouchTransitionResult {
    const ptr = this.pointers.get(pointerId);
    if (!ptr) {
      return { state: this.state, ghostClickSuppressed: false, starKnifeAllowed: false };
    }
    ptr.x = x;
    ptr.y = y;
    ptr.pressure = pressure;

    if (this.state === 'candidate_tap') {
      const dist = Math.hypot(x - ptr.startX, y - ptr.startY);
      if (dist > TAP_MAX_DIST_PX) {
        this.state = 'camera_drag';
      } else if (nowMs - ptr.startTimeMs >= LONG_PRESS_MS) {
        this.state = 'context_menu';
        return {
          state: this.state,
          longPressReady: { x, y },
          ghostClickSuppressed: true,
          starKnifeAllowed: false,
        };
      }
    }

    return {
      state: this.state,
      ghostClickSuppressed: false,
      starKnifeAllowed: false,
    };
  }

  public onPointerUp(pointerId: number, nowMs: number): TouchTransitionResult {
    const ptr = this.pointers.get(pointerId);
    this.pointers.delete(pointerId);

    const prevState = this.state;
    let tapCandidate: TouchTransitionResult['tapCandidate'];
    let ghostClickSuppressed = false;

    if (ptr && prevState === 'candidate_tap') {
      const dist = Math.hypot(ptr.x - ptr.startX, ptr.y - ptr.startY);
      if (dist <= TAP_MAX_DIST_PX && nowMs - ptr.startTimeMs < LONG_PRESS_MS) {
        tapCandidate = { x: ptr.x, y: ptr.y, pointerType: ptr.pointerType };
      }
    } else if (prevState === 'camera_drag' || prevState === 'multitouch' || prevState === 'context_menu') {
      ghostClickSuppressed = true;
      this.lastGestureEndMs = nowMs;
    }

    if (this.pointers.size === 0) {
      this.state = this.precisionMode ? 'precision_place' : 'idle';
    } else if (this.pointers.size === 1 && prevState === 'multitouch') {
      // One finger left a pinch -> cleanly transition to camera_drag without ghost tap
      this.state = 'camera_drag';
    }

    return {
      state: this.state,
      tapCandidate,
      ghostClickSuppressed,
      starKnifeAllowed: false,
    };
  }

  public onPointerCancel(pointerId: number, nowMs: number): TouchTransitionResult {
    this.pointers.delete(pointerId);
    this.lastGestureEndMs = nowMs;
    if (this.pointers.size === 0) {
      this.state = 'cancelled';
    }
    return {
      state: this.state,
      ghostClickSuppressed: true,
      starKnifeAllowed: false,
    };
  }

  public resetToIdle(): void {
    this.pointers.clear();
    this.transformLocked = false;
    this.state = this.precisionMode ? 'precision_place' : 'idle';
  }

  public shouldSuppressSyntheticClick(nowMs: number): boolean {
    return nowMs - this.lastGestureEndMs < 350;
  }

  /**
   * Star Knife extraction requires deliberate confirmation and is NEVER triggered
   * by routine inspection, multitouch, drag, or contextual long-press.
   */
  public canActivateStarKnife(explicitButtonConfirmed: boolean): boolean {
    if (!explicitButtonConfirmed) return false;
    return this.state === 'idle' || this.state === 'candidate_tap' || this.state === 'context_menu';
  }

  /**
   * Returns overlapping pick candidates sorted by screen-space distance within tolerance.
   */
  public static rankOverlappingCandidates(
    candidates: PickCandidate[],
    maxTolerancePx = 36,
  ): PickCandidate[] {
    return candidates
      .filter((c) => c.screenDistPx <= maxTolerancePx)
      .sort((a, b) => a.screenDistPx - b.screenDistPx);
  }
}
