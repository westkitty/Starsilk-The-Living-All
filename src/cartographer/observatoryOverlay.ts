import { escapeHtml } from './sanitize';
import {
  makeDraggableSurface,
  type DraggableSurfaceHandle,
} from './draggableSurface';
import {
  DiscoveryLedger,
  resolveObservatoryIntercept,
  type EscalationMilestone,
  type InterceptLayerNum,
  type ObservatoryIntercept,
} from './observatoryIntercepts';

export interface ObservatoryOverlayCallbacks {
  onLayerDecrypted?: (layer: InterceptLayerNum) => void;
}

/**
 * Diegetic Observatory Overlay:
 * - `#observatory-dossier`: hidden & inert by default (preserves Pure Observation).
 *   Appears ONLY when the viewer inspects an entity in the 3D viewport, revealing
 *   3 progressive layers of observation -> structural purpose -> systemic implication.
 * - `#observatory-whisper`: non-interactive top-center typographic escalation notice
 *   that appears briefly at irreversible canonical moments and fades quietly.
 */
export class ObservatoryOverlay {
  private dossierEl: HTMLElement;
  private whisperEl: HTMLElement;
  private dragHandle: DraggableSurfaceHandle;
  private currentIntercept: ObservatoryIntercept | null = null;
  private currentLayer: InterceptLayerNum = 1;
  private whisperTimer: number | null = null;

  constructor(
    hostEl: HTMLElement,
    private readonly ledger: DiscoveryLedger,
    private readonly callbacks: ObservatoryOverlayCallbacks = {},
  ) {
    this.dossierEl = document.createElement('aside');
    this.dossierEl.id = 'observatory-dossier';
    this.dossierEl.setAttribute('aria-label', 'Observatory Intercept Dossier');
    this.dossierEl.setAttribute('aria-hidden', 'true');
    (this.dossierEl as HTMLElement & { inert: boolean }).inert = true;
    this.dossierEl.style.display = 'none';

    this.whisperEl = document.createElement('div');
    this.whisperEl.id = 'observatory-whisper';
    this.whisperEl.setAttribute('aria-live', 'polite');
    this.whisperEl.style.display = 'none';

    hostEl.append(this.dossierEl, this.whisperEl);
    this.dragHandle = makeDraggableSurface(this.dossierEl, {
      storageKey: 'observatory_dossier',
      ignoreInteractive: true,
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isDossierOpen()) {
        this.closeDossier();
      }
    });
  }

  public openIntercept(
    kind: 'body' | 'drakken' | 'spacecraft' | 'segment' | 'packet',
    id: string,
  ): void {
    const intercept = resolveObservatoryIntercept(kind, id);
    this.currentIntercept = intercept;
    const prevMax = this.ledger.getMaxLayer(intercept.id);
    this.currentLayer = prevMax === 0 ? 1 : prevMax;
    this.ledger.recordInspection(intercept.id, this.currentLayer);
    this.callbacks.onLayerDecrypted?.(this.currentLayer);

    this.dossierEl.style.display = 'flex';
    this.dossierEl.setAttribute('aria-hidden', 'false');
    (this.dossierEl as HTMLElement & { inert: boolean }).inert = false;
    this.renderDossier();
    this.dragHandle.clampToViewport();
  }

  public closeDossier(): void {
    this.currentIntercept = null;
    this.dossierEl.style.display = 'none';
    this.dossierEl.setAttribute('aria-hidden', 'true');
    (this.dossierEl as HTMLElement & { inert: boolean }).inert = true;
    this.dossierEl.innerHTML = '';
  }

  public isDossierOpen(): boolean {
    return this.currentIntercept !== null;
  }

  public showMilestoneWhisper(m: EscalationMilestone): void {
    if (this.whisperTimer !== null) {
      window.clearTimeout(this.whisperTimer);
      this.whisperTimer = null;
    }
    this.whisperEl.innerHTML = `
      <div class="obs-w-code">${escapeHtml(m.code)}</div>
      <div class="obs-w-head">${escapeHtml(m.headline)}</div>
      <div class="obs-w-sub">${escapeHtml(m.subline)}</div>
    `;
    this.whisperEl.style.display = 'block';
    this.whisperEl.classList.remove('obs-w-fade');
    void this.whisperEl.offsetWidth;
    this.whisperEl.classList.add('obs-w-active');

    this.whisperTimer = window.setTimeout(() => {
      this.whisperEl.classList.remove('obs-w-active');
      this.whisperEl.classList.add('obs-w-fade');
      window.setTimeout(() => {
        if (this.whisperEl.classList.contains('obs-w-fade')) {
          this.whisperEl.style.display = 'none';
        }
      }, 600);
      this.whisperTimer = null;
    }, 5200);
  }

  public hideWhisper(): void {
    if (this.whisperTimer !== null) {
      window.clearTimeout(this.whisperTimer);
      this.whisperTimer = null;
    }
    this.whisperEl.style.display = 'none';
    this.whisperEl.classList.remove('obs-w-active', 'obs-w-fade');
  }

  private renderDossier(): void {
    const d = this.currentIntercept;
    if (!d) return;

    const stats = this.ledger.getStats();
    const visibleLayers = d.layers.slice(0, this.currentLayer);
    const nextLayer: InterceptLayerNum | null =
      this.currentLayer === 1 ? 2 : this.currentLayer === 2 ? 3 : null;
    const pct = Math.max(4, Math.min(100, Math.round(d.scaleComparison.barFraction * 100)));

    this.dossierEl.innerHTML = `
      <div class="obs-d-head">
        <div class="obs-d-head-left">
          <span class="hud-drag-grip" title="Drag dossier" aria-label="Drag Dossier">⋮⋮</span>
          <div>
            <div class="obs-d-desig">${escapeHtml(d.designation)}</div>
            <div class="obs-d-class">${escapeHtml(d.classification)}</div>
          </div>
        </div>
        <button id="obs-d-close" class="obs-d-close" type="button" aria-label="Close Intercept">×</button>
      </div>

      <div class="obs-d-scale">
        <div class="obs-d-scale-row">
          <span>${escapeHtml(d.scaleComparison.label)}</span>
          <span class="obs-d-ratio">${escapeHtml(d.scaleComparison.ratioText)}</span>
        </div>
        <div class="obs-d-bar-track"><div class="obs-d-bar-fill" style="width:${pct}%"></div></div>
      </div>

      <div class="obs-d-layers">
        ${visibleLayers
          .map(
            (layer, idx) => `
          <div class="obs-d-layer obs-d-layer-${idx + 1}">
            <div class="obs-d-ltitle">LAYER 0${idx + 1} · ${escapeHtml(layer.title.toUpperCase())}</div>
            <div class="obs-d-lbody">${escapeHtml(layer.body)}</div>
            ${layer.implicationQuestion ? `<div class="obs-d-q">${escapeHtml(layer.implicationQuestion)}</div>` : ''}
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="obs-d-foot">
        <span class="obs-d-count">ARCHIVE ${stats.discoveredCount}/${stats.totalKnown} · DEEP ${stats.fullyDecryptedCount}</span>
        ${
          nextLayer
            ? `<button id="obs-d-probe" class="obs-d-probe" type="button">${
                nextLayer === 2
                  ? 'PROBE LAYER 02 · PURPOSE'
                  : 'TRACE LAYER 03 · IMPLICATION'
              }</button>`
            : `<span class="obs-d-complete">ALL LAYERS DECRYPTED</span>`
        }
      </div>
    `;

    this.dossierEl.querySelector('#obs-d-close')?.addEventListener('click', () => {
      this.closeDossier();
    });

    this.dossierEl.querySelector('#obs-d-probe')?.addEventListener('click', () => {
      if (!nextLayer || !this.currentIntercept) return;
      this.currentLayer = nextLayer;
      this.ledger.recordInspection(this.currentIntercept.id, nextLayer);
      this.callbacks.onLayerDecrypted?.(nextLayer);
      this.renderDossier();
      this.dragHandle.clampToViewport();
    });
  }
}
