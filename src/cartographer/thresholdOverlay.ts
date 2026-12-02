import type { StarSystemStore } from '../worldbuilder/starSystemStore';
import type { CartographerFieldbookStore } from './fieldbook';
import { escapeHtml } from './sanitize';
import {
  downloadOfflineArchive,
  getOfflineArchiveStatus,
  type OfflineArchiveStatus,
} from '../livingAll/offlineSupport';
import {
  DiscoveryLedger,
  TOTAL_KNOWN_INTERCEPTS,
} from './observatoryIntercepts';
import {
  loadResumableSession,
  loadThresholdPreferences,
  saveThresholdPreferences,
  type ThresholdAppState,
  type ThresholdPreferences,
  type ThresholdSessionSnapshot,
} from './thresholdState';

export interface ThresholdCallbacks {
  onExplore: () => void;
  onContinue: (session: ThresholdSessionSnapshot) => void;
  onCreateMap: () => void;
  onOpenSystem: (systemId: string) => void;
  onEnterFallenstarPrime: () => void;
  onOpenProduction: () => void;
  onOpenFieldbook: () => void;
  onPreferencesChanged: (prefs: ThresholdPreferences) => void;
}

type ThresholdSubpanel = 'none' | 'library' | 'settings';

/**
 * THE THRESHOLD: The authoritative, touch-native main menu entrance for
 * Starsilk: The Living All — Cartographer Edition.
 */
export class ThresholdOverlay {
  private rootEl: HTMLElement;
  private appState: ThresholdAppState = 'MENU_ACTIVE';
  private subpanel: ThresholdSubpanel = 'none';
  private librarySearch = '';
  private libraryFilter: 'all' | 'canon' | 'working' = 'all';
  private prefs: ThresholdPreferences;
  private backgroundReady = false;
  private backgroundFailed = false;
  private lastFocusedBeforeOpen: HTMLElement | null = null;
  private discoveryLedger = new DiscoveryLedger();

  constructor(
    hostEl: HTMLElement,
    private readonly store: StarSystemStore,
    private readonly fieldbook: CartographerFieldbookStore,
    private readonly callbacks: ThresholdCallbacks,
  ) {
    this.prefs = loadThresholdPreferences();
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'threshold-root';
    this.rootEl.setAttribute('role', 'dialog');
    this.rootEl.setAttribute('aria-modal', 'true');
    this.rootEl.setAttribute('aria-label', 'Starsilk: The Living All — Main Menu');
    hostEl.appendChild(this.rootEl);

    this.applyBodyState(true);
    this.render();
  }

  public isActive(): boolean {
    return this.appState === 'MENU_ACTIVE' || this.appState === 'RECOVERY';
  }

  public getAppState(): ThresholdAppState {
    return this.appState;
  }

  public getPreferences(): ThresholdPreferences {
    return { ...this.prefs };
  }

  public setBackgroundStatus(ready: boolean, failed = false): void {
    this.backgroundReady = ready;
    this.backgroundFailed = failed;
    if (this.isActive()) {
      const badge = this.rootEl.querySelector('#th-bg-status');
      if (badge) {
        badge.textContent = failed
          ? '2D Fallback Backdrop Ready'
          : ready
            ? 'Fallenstar Prime Backdrop Ready'
            : 'Initializing Astronomical Backdrop…';
      }
    }
  }

  public open(): void {
    this.lastFocusedBeforeOpen = document.activeElement as HTMLElement | null;
    this.appState = 'MENU_ACTIVE';
    this.subpanel = 'none';
    this.applyBodyState(true);
    this.render();
    const firstBtn = this.rootEl.querySelector('button, a') as HTMLElement | null;
    firstBtn?.focus();
  }

  public closeToWorkspace(): void {
    this.appState = 'WORKSPACE_ACTIVE';
    this.subpanel = 'none';
    this.applyBodyState(false);
    this.rootEl.style.display = 'none';
  }

  private applyBodyState(menuActive: boolean): void {
    document.body.classList.toggle('threshold-active', menuActive);
    document.body.classList.toggle('threshold-reduced-motion', this.prefs.reducedMotion);
    document.body.dataset.uiScale = this.prefs.uiScale;
    this.rootEl.style.display = menuActive ? 'flex' : 'none';
    if (!menuActive && this.lastFocusedBeforeOpen) {
      this.lastFocusedBeforeOpen = null;
    }
  }

  private render(): void {
    const resume = loadResumableSession(this.store);
    const systems = this.store.list();
    const fbCount = this.fieldbook.list().length;
    const bgStatusText = this.backgroundFailed
      ? '2D Fallback Backdrop Ready'
      : this.backgroundReady
        ? 'Fallenstar Prime Backdrop Ready'
        : 'Initializing Astronomical Backdrop…';

    const filteredSystems = systems.filter((s) => {
      if (this.libraryFilter === 'canon' && !s.isCanon) return false;
      if (this.libraryFilter === 'working' && s.isCanon) return false;
      if (this.librarySearch.trim()) {
        const q = this.librarySearch.trim().toLowerCase();
        return s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q);
      }
      return true;
    });

    const discStats = this.discoveryLedger.getStats();
    this.rootEl.innerHTML = `
      <div class="th-backdrop-scrim" aria-hidden="true"></div>
      <div class="th-reticle-ring" aria-hidden="true"></div>
      <div class="th-shell">
        <header class="th-header">
          <div class="th-overline">OBSERVATORY LINK 04-F · STARSILK</div>
          <h1 class="th-title">THE LIVING ALL</h1>
          <div class="th-subtitle">CARTOGRAPHER EDITION · ${discStats.discoveredCount}/${TOTAL_KNOWN_INTERCEPTS} INTERCEPTS</div>
          <p class="th-tagline">Astronomical cartography, historical investigation &amp; worldbuilding</p>
          <div id="th-bg-status" class="th-bg-status">${escapeHtml(bgStatusText)}</div>
        </header>

        <div class="th-content">
          <nav class="th-nav" aria-label="Main Destinations">
            <div class="th-primary-grid">
              <button id="th-btn-explore" class="th-card th-card-primary" type="button">
                <span class="th-card-kicker">01 · CARTOGRAPHY</span>
                <span class="th-card-title">EXPLORE THE ALL</span>
                <span class="th-card-desc">Enter the survey workstation, spatial lenses &amp; sector atlas</span>
              </button>

              ${
                resume.session
                  ? `<button id="th-btn-continue" class="th-card th-card-continue" type="button">
                      <span class="th-card-kicker">02 · RESUME SESSION</span>
                      <span class="th-card-title">CONTINUE</span>
                      <span class="th-card-desc">${escapeHtml(resume.session.systemName)} · ${resume.session.isCanon ? 'Canonical' : 'Working'} · ${escapeHtml(resume.session.workspace.toUpperCase())} (${escapeHtml(resume.session.activeLens)})</span>
                    </button>`
                  : `<button id="th-btn-continue-empty" class="th-card th-card-muted" type="button">
                      <span class="th-card-kicker">02 · SESSION</span>
                      <span class="th-card-title">CONTINUE</span>
                      <span class="th-card-desc">${
                        resume.corrupted || resume.missingTarget
                          ? 'Previous workspace unavailable — open Map Library or start fresh'
                          : 'No prior session — start exploring or create a map'
                      }</span>
                    </button>`
              }

              <button id="th-btn-create" class="th-card" type="button">
                <span class="th-card-kicker">03 · CONSTRUCT</span>
                <span class="th-card-title">CREATE A MAP</span>
                <span class="th-card-desc">Author a new star system from validated Starsilk templates</span>
              </button>

              <button id="th-btn-library" class="th-card ${this.subpanel === 'library' ? 'th-card-active' : ''}" type="button">
                <span class="th-card-kicker">04 · ARCHIVE (${systems.length})</span>
                <span class="th-card-title">MAP LIBRARY</span>
                <span class="th-card-desc">Browse, search, fork &amp; open stored locations and drafts</span>
              </button>
            </div>

            <div class="th-secondary-row">
              <button id="th-btn-fallenstar" class="th-sec-btn" type="button">FALLENSTAR PRIME</button>
              <a id="th-btn-draxis" class="th-sec-btn" href="./draxis.html">DRAXIS (65)</a>
              <button id="th-btn-production" class="th-sec-btn" type="button">PRODUCTION STUDIO</button>
              <button id="th-btn-fieldbook" class="th-sec-btn" type="button">FIELDBOOK (${fbCount})</button>
              <button id="th-btn-settings" class="th-sec-btn ${this.subpanel === 'settings' ? 'th-sec-active' : ''}" type="button">SETTINGS</button>
            </div>
          </nav>

          ${
            this.subpanel === 'library'
              ? `<section class="th-subpanel" aria-label="Map Library">
                  <div class="th-sub-head">
                    <strong>MAP LIBRARY (${filteredSystems.length})</strong>
                    <button id="th-sub-close" class="th-mini-btn" type="button">Close</button>
                  </div>
                  <div class="th-lib-controls">
                    <input id="th-lib-search" class="th-input" type="search" value="${escapeHtml(this.librarySearch)}" placeholder="Search maps, canon &amp; working copies..." />
                    <div class="th-filter-row">
                      ${(['all', 'canon', 'working'] as const)
                        .map(
                          (f) =>
                            `<button class="th-filter-btn ${this.libraryFilter === f ? 'active' : ''}" data-f="${f}" type="button">${f.toUpperCase()}</button>`,
                        )
                        .join('')}
                    </div>
                  </div>
                  <div class="th-lib-list">
                    ${filteredSystems
                      .map(
                        (s) => `
                        <div class="th-lib-item">
                          <div class="th-lib-meta">
                            <strong>${escapeHtml(s.name)}</strong>
                            <span>${s.isCanon ? 'CANONICAL' : 'WORKING / DRAFT'} · ${s.bodies.length}B / ${s.entities.length}E</span>
                          </div>
                          <div class="th-lib-actions">
                            <button class="th-mini-btn th-lib-open" data-id="${escapeHtml(s.id)}" type="button">Open</button>
                            <button class="th-mini-btn th-lib-fork" data-id="${escapeHtml(s.id)}" type="button">Fork</button>
                            ${!s.isCanon ? `<button class="th-mini-btn th-lib-del" data-id="${escapeHtml(s.id)}" type="button">Delete</button>` : ''}
                          </div>
                        </div>`,
                      )
                      .join('')}
                  </div>
                </section>`
              : ''
          }

          ${
            this.subpanel === 'settings'
              ? `<section class="th-subpanel" aria-label="Settings">
                  <div class="th-sub-head">
                    <strong>SETTINGS &amp; ACCESSIBILITY</strong>
                    <button id="th-sub-close" class="th-mini-btn" type="button">Close</button>
                  </div>
                  <div class="th-settings-grid">
                    <label class="th-set-row">Rendering Quality
                      <select id="th-set-quality" class="th-input">
                        <option value="battery" ${this.prefs.qualityPreset === 'battery' ? 'selected' : ''}>Battery Saver (Mobile)</option>
                        <option value="balanced" ${this.prefs.qualityPreset === 'balanced' ? 'selected' : ''}>Balanced</option>
                        <option value="high_fidelity" ${this.prefs.qualityPreset === 'high_fidelity' ? 'selected' : ''}>High Fidelity</option>
                      </select>
                    </label>
                    <label class="th-set-row">Interface Scale
                      <select id="th-set-scale" class="th-input">
                        <option value="compact" ${this.prefs.uiScale === 'compact' ? 'selected' : ''}>Compact</option>
                        <option value="standard" ${this.prefs.uiScale === 'standard' ? 'selected' : ''}>Standard</option>
                        <option value="large" ${this.prefs.uiScale === 'large' ? 'selected' : ''}>Large Touch</option>
                      </select>
                    </label>
                    <label class="th-set-chk"><input id="th-set-bganim" type="checkbox" ${this.prefs.backgroundAnimation ? 'checked' : ''} /> Animate Backdrop</label>
                    <label class="th-set-chk"><input id="th-set-reduced" type="checkbox" ${this.prefs.reducedMotion ? 'checked' : ''} /> Reduced Motion</label>
                    <label class="th-set-chk"><input id="th-set-left" type="checkbox" ${this.prefs.leftHanded ? 'checked' : ''} /> Left-Handed Dock</label>
                    <label class="th-set-chk"><input id="th-set-audio" type="checkbox" ${this.prefs.audioEnabled ? 'checked' : ''} /> Opt-In Audio</label>
                    <div class="th-set-row th-offline-row">
                      <span>Offline Expeditions</span>
                      <span id="th-offline-status" class="th-offline-status" aria-live="polite">Checking offline cache…</span>
                      <button id="th-offline-dl" class="th-mini-btn" type="button" disabled>Download Drakken archive</button>
                    </div>
                  </div>
                </section>`
              : ''
          }
        </div>
      </div>
    `;

    this.bindEvents(resume.session);
  }

  private bindOfflineControls(): void {
    const statusEl = this.rootEl.querySelector<HTMLElement>('#th-offline-status');
    const btn = this.rootEl.querySelector<HTMLButtonElement>('#th-offline-dl');
    if (!statusEl || !btn) return;
    const describe = (st: OfflineArchiveStatus): string => {
      if (!st.supported) return 'Unavailable in this browser or dev build';
      if (!st.active) return 'Installing offline support…';
      return st.cached >= st.total
        ? `App and all ${st.total} Drakken assets available offline`
        : `App available offline · ${st.cached}/${st.total} Drakken assets cached (viewed assets cache automatically)`;
    };
    void getOfflineArchiveStatus().then((st) => {
      statusEl.textContent = describe(st);
      btn.disabled = !st.active || st.cached >= st.total;
    });
    btn.addEventListener('click', () => {
      btn.disabled = true;
      statusEl.textContent = 'Starting download…';
      void downloadOfflineArchive((p) => {
        statusEl.textContent = `Downloading ${p.done}/${p.total}${p.failed ? ` (${p.failed} failed)` : ''}…`;
      }).then((st) => {
        statusEl.textContent = describe(st);
        btn.disabled = st.cached >= st.total;
      });
    });
  }

  private bindEvents(session: ThresholdSessionSnapshot | null): void {
    this.rootEl.querySelector('#th-btn-explore')?.addEventListener('click', () => {
      this.closeToWorkspace();
      this.callbacks.onExplore();
    });

    this.rootEl.querySelector('#th-btn-continue')?.addEventListener('click', () => {
      if (!session) return;
      this.closeToWorkspace();
      this.callbacks.onContinue(session);
    });

    this.rootEl.querySelector('#th-btn-continue-empty')?.addEventListener('click', () => {
      this.subpanel = 'library';
      this.render();
    });

    this.rootEl.querySelector('#th-btn-create')?.addEventListener('click', () => {
      this.closeToWorkspace();
      this.callbacks.onCreateMap();
    });

    this.rootEl.querySelector('#th-btn-library')?.addEventListener('click', () => {
      this.subpanel = this.subpanel === 'library' ? 'none' : 'library';
      this.render();
    });

    this.rootEl.querySelector('#th-btn-fallenstar')?.addEventListener('click', () => {
      this.closeToWorkspace();
      this.callbacks.onEnterFallenstarPrime();
    });

    this.rootEl.querySelector('#th-btn-production')?.addEventListener('click', () => {
      this.closeToWorkspace();
      this.callbacks.onOpenProduction();
    });

    this.rootEl.querySelector('#th-btn-fieldbook')?.addEventListener('click', () => {
      this.closeToWorkspace();
      this.callbacks.onOpenFieldbook();
    });

    this.rootEl.querySelector('#th-btn-settings')?.addEventListener('click', () => {
      this.subpanel = this.subpanel === 'settings' ? 'none' : 'settings';
      this.render();
    });

    this.rootEl.querySelector('#th-sub-close')?.addEventListener('click', () => {
      this.subpanel = 'none';
      this.render();
    });

    // Library controls
    this.rootEl.querySelector('#th-lib-search')?.addEventListener('input', (e) => {
      this.librarySearch = (e.target as HTMLInputElement).value;
      this.render();
      const inp = this.rootEl.querySelector('#th-lib-search') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    this.rootEl.querySelectorAll('.th-filter-btn').forEach((b) => {
      b.addEventListener('click', () => {
        this.libraryFilter = (b as HTMLElement).dataset.f as 'all' | 'canon' | 'working';
        this.render();
      });
    });

    this.rootEl.querySelectorAll('.th-lib-open').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.id!;
        this.closeToWorkspace();
        this.callbacks.onOpenSystem(id);
      });
    });

    this.rootEl.querySelectorAll('.th-lib-fork').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.id!;
        const copy = this.store.duplicate(id);
        if (copy) {
          this.closeToWorkspace();
          this.callbacks.onOpenSystem(copy.id);
        }
      });
    });

    this.rootEl.querySelectorAll('.th-lib-del').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.id!;
        this.store.remove(id);
        this.render();
      });
    });

    // Offline expedition archive (R34)
    if (this.subpanel === 'settings') this.bindOfflineControls();

    // Settings controls
    const syncPrefs = () => {
      saveThresholdPreferences(this.prefs);
      this.applyBodyState(this.isActive());
      this.callbacks.onPreferencesChanged({ ...this.prefs });
    };

    this.rootEl.querySelector('#th-set-quality')?.addEventListener('change', (e) => {
      this.prefs.qualityPreset = (e.target as HTMLSelectElement).value as ThresholdPreferences['qualityPreset'];
      syncPrefs();
    });
    this.rootEl.querySelector('#th-set-scale')?.addEventListener('change', (e) => {
      this.prefs.uiScale = (e.target as HTMLSelectElement).value as ThresholdPreferences['uiScale'];
      syncPrefs();
    });
    this.rootEl.querySelector('#th-set-bganim')?.addEventListener('change', (e) => {
      this.prefs.backgroundAnimation = (e.target as HTMLInputElement).checked;
      syncPrefs();
    });
    this.rootEl.querySelector('#th-set-reduced')?.addEventListener('change', (e) => {
      this.prefs.reducedMotion = (e.target as HTMLInputElement).checked;
      syncPrefs();
    });
    this.rootEl.querySelector('#th-set-left')?.addEventListener('change', (e) => {
      this.prefs.leftHanded = (e.target as HTMLInputElement).checked;
      syncPrefs();
    });
    this.rootEl.querySelector('#th-set-audio')?.addEventListener('change', (e) => {
      this.prefs.audioEnabled = (e.target as HTMLInputElement).checked;
      syncPrefs();
    });
  }
}
