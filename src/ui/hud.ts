import { OrbitalConstructionEngine } from '../sim/engine';
import { ScenarioId, SEGMENT_COUNT } from '../sim/types';
import { DrakkenStrainId, SystemBodyId } from '../sim/forceComposition';
import { CameraMode } from '../scene/cameraState';
import {
  DRAKKEN_ASSET_REGISTRY,
  getAssetsForStrain,
  getLibraryOnlyAssets,
} from '../scene/drakkenRegistry';
import { makeDraggableSurface } from '../cartographer/draggableSurface';

export interface HudCallbacks {
  onTogglePlay: () => void;
  onStepOnce: () => void;
  onReset: () => void;
  onChangeSpeed: (speed: number) => void;
  onChangeScenario: (scenario: ScenarioId) => void;
  onChangeCameraMode: (mode: CameraMode) => void;
  onSelectSegment: (index: number) => void;
  onSelectPacket: (packetId: number | null) => void;
  onSelectDrakken: (strainId: DrakkenStrainId) => void;
  onSelectSpacecraft: (unitId: string) => void;
  onSwapDrakkenAsset: (strainId: DrakkenStrainId, assetId: string) => void;
  onToggleFeedstockCut: () => void;
  onScrubKeyframe: (index: number) => void;
  onReplayFinalSeam: () => void;
  onDismissTelemetry?: () => void;
}

interface PipelineRowRefs {
  bar: HTMLElement;
  val: HTMLElement;
}

interface GateRowRefs {
  val: HTMLElement;
}

interface ForceRowRefs {
  id: DrakkenStrainId;
  row: HTMLElement;
  stateBadge: HTMLElement;
  targetEl: HTMLElement;
  focusBtn: HTMLButtonElement;
}

const BODY_SHORT_NAMES: Record<SystemBodyId, string> = {
  fallenstar_prime: 'Prime',
  donor_gas_giant: 'Donor Giant',
  surviving_gas_giant: 'Surviving Giant',
  inner_rocky_world: 'Inner Rocky',
  outer_cryo_world: 'Outer Cryo',
};

const PIPELINE_LABELS = [
  'Prepared Feedstock',
  'Queued Material',
  'Atmospheric Transit',
  'Loose Orbital',
  'Shaped Arc',
  'Connected Band',
  'Stabilized Ring',
];

const GATE_LABELS = [
  'Material Inv (>=85%)',
  'Coverage (>=95%)',
  'Seams Welded (72/72)',
  'Integrity (>=85%)',
  'Cooling (>=80%)',
];

export class HudController {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  private hudLayer!: HTMLElement;
  private statusPill!: HTMLElement;
  private scenarioSelect!: HTMLSelectElement;
  private playBtn!: HTMLButtonElement;
  private cutBtn!: HTMLButtonElement;
  private nextPacketBtn!: HTMLButtonElement;
  private collapseBtn!: HTMLButtonElement;
  private canonBtn!: HTMLButtonElement;
  private closeCanonBtn!: HTMLButtonElement;
  private scrubber!: HTMLInputElement;
  private timeLabel!: HTMLElement;
  private telemetryPanel!: HTMLElement;
  private accountingLabel!: HTMLElement;
  private canonModal!: HTMLElement;

  private pipelineRefs: PipelineRowRefs[] = [];
  private gateRefs: GateRowRefs[] = [];
  private inspectorSegLabel!: HTMLElement;
  private inspectorRibVal!: HTMLElement;
  private inspectorInvVal!: HTMLElement;
  private inspectorSeamsVal!: HTMLElement;
  private inspectorCoolVal!: HTMLElement;
  private inspectorArcsVal!: HTMLElement;
  private inspectorTransitVal!: HTMLElement;

  private tabRingBtn!: HTMLButtonElement;
  private tabForceBtn!: HTMLButtonElement;
  private tabFleetBtn!: HTMLButtonElement;
  private ringTabBody!: HTMLElement;
  private forceTabBody!: HTMLElement;
  private fleetTabBody!: HTMLElement;
  private forceGroupVal!: HTMLElement;
  private forceGasVal!: HTMLElement;
  private forceSurvivalVal!: HTMLElement;
  private forceRows: ForceRowRefs[] = [];
  private fleetRows: { id: string; statusEl: HTMLElement; hostEl: HTMLElement }[] = [];

  private speedButtons: Map<number, HTMLButtonElement> = new Map();
  private cameraButtons: Map<CameraMode, HTMLButtonElement> = new Map();

  private isHudHidden = true;
  private isPanelCollapsed = typeof window !== 'undefined' && window.innerWidth < 1100;
  private scrubbedKeyframe: number | null = null;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = container;
    this.callbacks = callbacks;
    this.renderShell();
    const header = this.root.querySelector('.hud-header') as HTMLElement | null;
    const dock = this.root.querySelector('.hud-dock') as HTMLElement | null;
    if (header) {
      makeDraggableSurface(header, { storageKey: 'fallenstar_header', ignoreInteractive: true });
    }
    if (this.telemetryPanel) {
      makeDraggableSurface(this.telemetryPanel, { storageKey: 'fallenstar_telemetry', ignoreInteractive: true });
    }
    if (dock) {
      makeDraggableSurface(dock, { storageKey: 'fallenstar_dock', ignoreInteractive: true });
    }
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="hud-layer hud-hidden" id="hud-layer" aria-hidden="true" inert>

        <header class="hud-header hud-collapsible">
          <div class="title-block">
            <h1 class="title-main">THE CLOSING OF FALLENSTAR PRIME</h1>
            <div class="title-sub">Year 3 · Blood Eclipse War · Single Blood Ring</div>
          </div>
          <div class="header-controls">
            <span class="status-pill" id="status-pill" role="status" aria-live="polite">ACTIVE EXTRUSION</span>
            <select id="scenario-select" aria-label="Simulation Scenario">
              <option value="standard">Scenario: Standard Closure</option>
              <option value="interrupted">Scenario: Interrupted Feedstock</option>
            </select>
            <button id="btn-canon" type="button">Canon &amp; Assumptions</button>
            <button id="btn-hide-hud" type="button" title="Toggle HUD (H)">Hide HUD</button>
          </div>
        </header>

        <div class="hud-middle hud-collapsible">
          <aside class="telemetry-panel${this.isPanelCollapsed ? ' collapsed' : ''}" id="telemetry-panel" aria-label="Orbital Telemetry">
            <div class="panel-header">
              <span>Orbital Telemetry</span>
              <button id="btn-collapse-panel" type="button" aria-expanded="${!this.isPanelCollapsed}" aria-controls="telemetry-body">${this.isPanelCollapsed ? 'Expand' : 'Collapse'}</button>
            </div>
            <div class="panel-body" id="telemetry-body">
              <div class="panel-tabs" role="tablist" aria-label="Telemetry Views">
                <button id="tab-ring-telemetry" class="panel-tab active" type="button" role="tab" aria-selected="true">Ring</button>
                <button id="tab-drakken-force" class="panel-tab" type="button" role="tab" aria-selected="false">Drakken (15)</button>
                <button id="tab-fleet-library" class="panel-tab" type="button" role="tab" aria-selected="false">Fleet &amp; Lib</button>
              </div>

              <div id="ring-tab-body" class="tab-pane">
                <div>
                  <div class="section-title">7-Stage Material Pipeline</div>
                  <div id="pipeline-rows"></div>
                  <div class="mono" id="accounting-label" style="margin-top:6px;"></div>
                </div>

                <div>
                  <div class="section-title">Completion Gate (Strict)</div>
                  <div id="gates-list"></div>
                </div>

                <div>
                  <div class="section-title">Segment &amp; Arc Inspector</div>
                  <div class="inspector-actions">
                    <button id="btn-prev-arc" type="button">&lt; Prev Arc</button>
                    <button id="btn-next-arc" type="button">Next Arc &gt;</button>
                    <button id="btn-next-packet" type="button">Next Packet</button>
                    <button id="btn-cut-feed" type="button" aria-pressed="false">Cut Feedstock</button>
                  </div>
                  <div id="inspector-details"></div>
                </div>
              </div>

              <div id="force-tab-body" class="tab-pane hidden">
                <div>
                  <div class="section-title">Campaign Telemetry</div>
                  <div class="gate-row"><span>Arrival Phase</span><span class="mono" id="force-group-val">Group 1</span></div>
                  <div class="gate-row"><span>Donor Gas Giant</span><span class="mono" id="force-gas-val">100%</span></div>
                  <div class="gate-row"><span>Prime Biosphere</span><span class="mono" id="force-survival-val">100.0%</span></div>
                </div>
                <div>
                  <div class="section-title">15-Strain Force Roster</div>
                  <div id="force-roster-list" class="force-roster-list"></div>
                </div>
              </div>

              <div id="fleet-tab-body" class="tab-pane hidden">
                <div>
                  <div class="section-title">Starsilk Fleet &amp; Platforms (6)</div>
                  <div id="fleet-roster-list" class="force-roster-list"></div>
                </div>
                <div>
                  <div class="section-title">Asset Library (${DRAKKEN_ASSET_REGISTRY.length} Active / 65 DRAXIS)</div>
                  <a href="./draxis.html" style="display:inline-block;margin:4px 0 8px;padding:4px 10px;border:1px solid #38bdf8;border-radius:4px;color:#7dd3fc;text-decoration:none;font-size:12px;">Open DRAXIS Laboratory &rarr;</a>
                  <div id="library-roster-list" class="force-roster-list"></div>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <nav class="hud-dock hud-collapsible" aria-label="Simulation and Camera Controls">
          <div class="dock-row">
            <div class="btn-group">
              <button id="btn-play" class="btn-primary" type="button" aria-pressed="true">Pause</button>
              <button id="btn-step" class="btn-ghost" type="button">Step</button>
              <button id="btn-reset" class="btn-ghost" type="button">Reset</button>
              <div class="segmented-group" role="group" aria-label="Simulation Speed">
                <button class="speed-btn" type="button" data-speed="0.25" aria-pressed="false">0.25x</button>
                <button class="speed-btn active" type="button" data-speed="1" aria-pressed="true">1x</button>
                <button class="speed-btn" type="button" data-speed="3" aria-pressed="false">3x</button>
                <button class="speed-btn" type="button" data-speed="8" aria-pressed="false">8x</button>
              </div>
            </div>

            <div class="scrubber-wrap">
              <span class="mono" id="time-label">t = 0.0s</span>
              <input id="timeline-scrubber" type="range" min="0" max="0" value="0" aria-label="Timeline Scrubber" />
            </div>

            <button id="btn-replay-seam" class="btn-accent" type="button">Replay Final Seam</button>
          </div>

          <div class="dock-row">
            <div class="cam-tablist" id="camera-btn-group" role="tablist" aria-label="Camera Views">
              <button class="cam-btn active" type="button" role="tab" aria-selected="true" data-mode="system">0 System View</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="overview">1 Overview</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="equatorial">2 Equatorial</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="follow_packet">3 Follow Packet</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="inspect_arc">4 Inspect Arc</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="sectional">5 Sectional View</button>
              <button class="cam-btn" type="button" role="tab" aria-selected="false" data-mode="final_seam">6 Final Seam</button>
            </div>
            <div class="dock-hint">Click Drakken, planet, segment or packet · 0–6: Views · Space: Play/Pause · H: HUD</div>
          </div>
        </nav>
      </div>

      <div class="canon-modal" id="canon-modal" role="dialog" aria-modal="true" aria-labelledby="canon-title" aria-hidden="true">
        <div class="canon-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
            <h2 id="canon-title">Canon &amp; Reconstruction Assumptions</h2>
            <button id="btn-close-canon" type="button">Close</button>
          </div>
          <h3>Verified Canonical Facts (Drakken Lineage &amp; Starsilk Dossier)</h3>
          <ul>
            <li><strong>15-Strain Force Roster:</strong> Group 1 (<code>005 Tremorhound</code>, <code>007 Quarrymind</code>, <code>032 Lyriboris</code>, <code>033 Helionth</code>), Group 2 (<code>012 Vortenbray</code>, <code>003 Fault-Tongue</code>, <code>009 Cloudmaw</code>), Group 3 (<code>031 Nullthorn</code>), Group 4 (<code>008 Aerokarst</code>, <code>001 Magma Pleuron</code>, <code>010 Atmantid</code>, <code>024 CurrentHalo</code>, <code>043 Harborhex</code> [provisional selection], <code>044 Gorevault</code>, <code>029 Ringthroat</code>).</li>
            <li><strong>Archival Exclusion:</strong> <code>086 GALE-LORD</code> is an unapproved archival alternative and is NOT used; <code>008 AEROKARST</code> handles Donor Gas Giant dismantling.</li>
            <li><strong>Hard Canon Constraints:</strong> All Group 1 scouts physically approach from deep space (no Hookshot/instant entry). <code>031 Nullthorn</code> is mobile across planetary engagements, does NOT construct the Blood Ring, and does NOT destroy the host star. No Starsilk weaponization. Only Fallenstar Prime receives a Blood Ring.</li>
            <li><strong>Biospheric Harvest:</strong> <code>044 Gorevault</code> harvests ~99.5% of Prime's biosphere (~0.5% surviving), supplying feedstock to surface-anchored <code>029 Ringthroat</code>.</li>
          </ul>
          <h3>Provisional &amp; Project-Specific Interpretations</h3>
          <ul>
            <li><strong>043 HARBORHEX (Provisional):</strong> Selected as a documented provisional infrastructure strain for this project; not published as new canon.</li>
            <li><strong>Project Role Assignments:</strong> <code>033 Helionth</code> scout transport (interpretation of housing other strains), <code>031 Nullthorn</code> Titan scale in this force, <code>008 Aerokarst</code> full gas-giant dismantling extension, and <code>001 Magma Pleuron</code> deep geological adjustment.</li>
            <li><strong>The Unfallen Star &amp; Heliocentric System:</strong> The Unfallen Star sits at system center while all 5 planets spin on their axes and orbit the star. All 15 Drakken strains use source-grounded GLB models (9 Blender-exported GLBs from Google Drive plus 6 GLBs built directly from Google Drive solo reference plates and the 105-subject Compendium, with <code>029 Ringthroat</code> mounted on Fallenstar Prime's surface anchor).</li>
            <li><strong>Provisional System Ordering &amp; Metrics:</strong> The 5-body system layout (Fallenstar Prime, Donor Gas Giant, Surviving Gas Giant, Inner Arid Planet, Outer Cryo World &amp; Moons), 72 angular segments, and quantitative rates are demonstration parameters.</li>
          </ul>
        </div>
      </div>
    `;

    this.hudLayer = this.root.querySelector('#hud-layer')!;
    this.statusPill = this.root.querySelector('#status-pill')!;
    this.scenarioSelect = this.root.querySelector('#scenario-select')!;
    this.playBtn = this.root.querySelector('#btn-play')!;
    this.cutBtn = this.root.querySelector('#btn-cut-feed')!;
    this.nextPacketBtn = this.root.querySelector('#btn-next-packet')!;
    this.collapseBtn = this.root.querySelector('#btn-collapse-panel')!;
    this.canonBtn = this.root.querySelector('#btn-canon')!;
    this.closeCanonBtn = this.root.querySelector('#btn-close-canon')!;
    this.scrubber = this.root.querySelector('#timeline-scrubber')!;
    this.timeLabel = this.root.querySelector('#time-label')!;
    this.telemetryPanel = this.root.querySelector('#telemetry-panel')!;
    this.accountingLabel = this.root.querySelector('#accounting-label')!;
    this.canonModal = this.root.querySelector('#canon-modal')!;

    // Build static DOM rows once and cache element references (zero 12Hz innerHTML thrash)
    const pipelineContainer = this.root.querySelector('#pipeline-rows')!;
    this.pipelineRefs = PIPELINE_LABELS.map((label) => {
      const row = document.createElement('div');
      row.className = 'pipeline-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const track = document.createElement('div');
      track.className = 'bar-track';
      const bar = document.createElement('div');
      bar.className = 'bar-fill';
      track.appendChild(bar);
      const val = document.createElement('span');
      val.className = 'mono';
      row.append(lbl, track, val);
      pipelineContainer.appendChild(row);
      return { bar, val };
    });

    const gatesContainer = this.root.querySelector('#gates-list')!;
    this.gateRefs = GATE_LABELS.map((label) => {
      const row = document.createElement('div');
      row.className = 'gate-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = 'gate-fail';
      row.append(lbl, val);
      gatesContainer.appendChild(row);
      return { val };
    });

    const inspectorContainer = this.root.querySelector('#inspector-details')!;
    const makeInspectorRow = (labelText: string): [HTMLElement, HTMLElement] => {
      const row = document.createElement('div');
      row.className = 'gate-row';
      const lbl = document.createElement('span');
      lbl.textContent = labelText;
      const val = document.createElement('span');
      val.className = 'mono';
      row.append(lbl, val);
      inspectorContainer.appendChild(row);
      return [lbl, val];
    };
    [this.inspectorSegLabel, this.inspectorRibVal] = makeInspectorRow('Segment #0');
    [, this.inspectorInvVal] = makeInspectorRow('Inventory / Cov');
    [, this.inspectorSeamsVal] = makeInspectorRow('Seams (L / R)');
    [, this.inspectorCoolVal] = makeInspectorRow('Surface / Core Cool');
    [, this.inspectorArcsVal] = makeInspectorRow('Incomplete Arcs');
    [, this.inspectorTransitVal] = makeInspectorRow('Transit');

    // Drakken Force Roster & Fleet tab refs
    this.tabRingBtn = this.root.querySelector('#tab-ring-telemetry')!;
    this.tabForceBtn = this.root.querySelector('#tab-drakken-force')!;
    this.tabFleetBtn = this.root.querySelector('#tab-fleet-library')!;
    this.ringTabBody = this.root.querySelector('#ring-tab-body')!;
    this.forceTabBody = this.root.querySelector('#force-tab-body')!;
    this.fleetTabBody = this.root.querySelector('#fleet-tab-body')!;
    this.forceGroupVal = this.root.querySelector('#force-group-val')!;
    this.forceGasVal = this.root.querySelector('#force-gas-val')!;
    this.forceSurvivalVal = this.root.querySelector('#force-survival-val')!;

    this.tabRingBtn.addEventListener('click', () => this.switchTelemetryTab('ring'));
    this.tabForceBtn.addEventListener('click', () => this.switchTelemetryTab('force'));
    this.tabFleetBtn.addEventListener('click', () => this.switchTelemetryTab('fleet'));

    // Event listeners
    this.scenarioSelect.addEventListener('change', () => {
      this.scrubbedKeyframe = null;
      this.callbacks.onChangeScenario(this.scenarioSelect.value as ScenarioId);
    });

    this.playBtn.addEventListener('click', () => {
      this.scrubbedKeyframe = null;
      this.callbacks.onTogglePlay();
    });
    this.root.querySelector('#btn-step')!.addEventListener('click', () => {
      this.scrubbedKeyframe = null;
      this.callbacks.onStepOnce();
    });
    this.root.querySelector('#btn-reset')!.addEventListener('click', () => {
      this.scrubbedKeyframe = null;
      this.callbacks.onReset();
    });
    this.cutBtn.addEventListener('click', () => this.callbacks.onToggleFeedstockCut());
    this.root.querySelector('#btn-replay-seam')!.addEventListener('click', () => {
      this.scrubbedKeyframe = null;
      this.callbacks.onReplayFinalSeam();
    });

    this.scrubber.addEventListener('input', () => {
      const kf = Number(this.scrubber.value);
      this.scrubbedKeyframe = kf;
      this.callbacks.onScrubKeyframe(kf);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((btn) => {
      const spd = Number(btn.dataset.speed);
      this.speedButtons.set(spd, btn);
      btn.addEventListener('click', () => this.callbacks.onChangeSpeed(spd));
    });

    this.root.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      const mode = btn.dataset.mode as CameraMode;
      this.cameraButtons.set(mode, btn);
      btn.addEventListener('click', () => this.callbacks.onChangeCameraMode(mode));
    });

    this.collapseBtn.addEventListener('click', () => {
      this.isPanelCollapsed = !this.isPanelCollapsed;
      this.telemetryPanel.classList.toggle('collapsed', this.isPanelCollapsed);
      this.collapseBtn.textContent = this.isPanelCollapsed ? 'Expand' : 'Collapse';
      this.collapseBtn.setAttribute('aria-expanded', String(!this.isPanelCollapsed));
    });

    this.root.querySelector('#btn-hide-hud')!.addEventListener('click', () => {
      if (this.callbacks.onDismissTelemetry) {
        this.callbacks.onDismissTelemetry();
      } else {
        this.setHudVisible(false);
      }
    });

    this.canonBtn.addEventListener('click', () => this.openCanonModal());
    this.closeCanonBtn.addEventListener('click', () => this.closeCanonModal());
    this.canonModal.addEventListener('click', (e) => {
      if (e.target === this.canonModal) {
        this.closeCanonModal();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.canonModal.classList.contains('open')) {
        this.closeCanonModal();
      }
    });

    this.root.querySelector('#btn-prev-arc')!.addEventListener('click', () => this.cycleArc(-1));
    this.root.querySelector('#btn-next-arc')!.addEventListener('click', () => this.cycleArc(1));
    this.nextPacketBtn.addEventListener('click', () => this.cyclePacket());
  }

  private openCanonModal(): void {
    this.canonModal.classList.add('open');
    this.canonModal.setAttribute('aria-hidden', 'false');
    this.closeCanonBtn.focus();
  }

  private closeCanonModal(): void {
    this.canonModal.classList.remove('open');
    this.canonModal.setAttribute('aria-hidden', 'true');
    this.canonBtn.focus();
  }

  private lastEngineRef: OrbitalConstructionEngine | null = null;
  private lastSelectedSegment = 0;
  private lastSelectedPacketId: number | null = null;

  private cycleArc(dir: -1 | 1): void {
    if (!this.lastEngineRef) return;
    const arcs = this.lastEngineRef.getIncompleteArcs();
    if (arcs.length > 0) {
      const currIdx = arcs.findIndex((a) => a.segmentIndices.includes(this.lastSelectedSegment));
      const nextArc = arcs[(currIdx + dir + arcs.length) % arcs.length];
      const midSeg = nextArc.segmentIndices[Math.floor(nextArc.segmentIndices.length / 2)];
      this.callbacks.onSelectSegment(midSeg);
      this.callbacks.onChangeCameraMode('inspect_arc');
    } else {
      const next = (this.lastSelectedSegment + dir * 6 + SEGMENT_COUNT) % SEGMENT_COUNT;
      this.callbacks.onSelectSegment(next);
    }
  }

  private cyclePacket(): void {
    if (!this.lastEngineRef || this.lastEngineRef.packets.length === 0) return;
    const pkts = this.lastEngineRef.packets;
    const idx = pkts.findIndex((p) => p.id === this.lastSelectedPacketId);
    const next = pkts[(idx + 1) % pkts.length];
    this.callbacks.onSelectPacket(next.id);
    this.callbacks.onChangeCameraMode('follow_packet');
  }

  private switchTelemetryTab(tab: 'ring' | 'force' | 'fleet'): void {
    const isRing = tab === 'ring';
    const isForce = tab === 'force';
    const isFleet = tab === 'fleet';
    this.tabRingBtn.classList.toggle('active', isRing);
    this.tabRingBtn.setAttribute('aria-selected', String(isRing));
    this.tabForceBtn.classList.toggle('active', isForce);
    this.tabForceBtn.setAttribute('aria-selected', String(isForce));
    this.tabFleetBtn.classList.toggle('active', isFleet);
    this.tabFleetBtn.setAttribute('aria-selected', String(isFleet));
    this.ringTabBody.classList.toggle('hidden', !isRing);
    this.forceTabBody.classList.toggle('hidden', !isForce);
    this.fleetTabBody.classList.toggle('hidden', !isFleet);
  }

  private ensureForceRowsBuilt(engine: OrbitalConstructionEngine): void {
    if (this.forceRows.length > 0) return;
    const container = this.root.querySelector('#force-roster-list')!;
    let lastGroup = 0;

    for (const unit of engine.campaign.units) {
      if (unit.arrivalGroup !== lastGroup) {
        lastGroup = unit.arrivalGroup;
        const grpHeader = document.createElement('div');
        grpHeader.className = 'force-group-header';
        const titles: Record<number, string> = {
          1: 'Group 1 · Reconnaissance',
          2: 'Group 2 · Principal Invasion',
          3: 'Group 3 · Orbital Titan',
          4: 'Group 4 · Specialists',
        };
        grpHeader.textContent = titles[lastGroup] ?? `Group ${lastGroup}`;
        container.appendChild(grpHeader);
      }

      const row = document.createElement('div');
      row.className = 'force-row';

      const top = document.createElement('div');
      top.className = 'force-row-top';

      const title = document.createElement('span');
      title.className = 'force-name';
      title.textContent = `${unit.code} ${unit.name}`;
      if (unit.catalogStatus === 'provisional') {
        const prov = document.createElement('span');
        prov.className = 'badge-provisional';
        prov.textContent = 'PROV';
        title.appendChild(prov);
      }

      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = 'btn-focus-unit';
      focusBtn.textContent = 'Focus';
      focusBtn.addEventListener('click', () => this.callbacks.onSelectDrakken(unit.id));

      top.append(title, focusBtn);

      const meta = document.createElement('div');
      meta.className = 'force-row-meta';

      const stateBadge = document.createElement('span');
      stateBadge.className = 'force-state';

      const targetEl = document.createElement('span');
      targetEl.className = 'mono';

      meta.append(stateBadge, targetEl);
      row.append(top, meta);

      const candidates = getAssetsForStrain(unit.id);
      if (candidates.length > 1) {
        const sel = document.createElement('select');
        sel.className = 'variant-select';
        sel.setAttribute('aria-label', `${unit.name} model variant`);
        for (const c of candidates) {
          const opt = document.createElement('option');
          opt.value = c.assetId;
          opt.textContent = c.label;
          sel.appendChild(opt);
        }
        sel.addEventListener('change', () => this.callbacks.onSwapDrakkenAsset(unit.id, sel.value));
        row.appendChild(sel);
      }

      container.appendChild(row);

      this.forceRows.push({
        id: unit.id,
        row,
        stateBadge,
        targetEl,
        focusBtn,
      });
    }

    // Build Fleet & Library static rows once
    const fleetList = this.root.querySelector('#fleet-roster-list')!;
    for (const ship of engine.campaign.fleet) {
      const row = document.createElement('div');
      row.className = 'force-row';
      const top = document.createElement('div');
      top.className = 'force-row-top';
      const title = document.createElement('span');
      title.className = 'force-name';
      title.textContent = ship.name.replace(' (Provisional)', '');
      const prov = document.createElement('span');
      prov.className = 'badge-provisional';
      prov.textContent = 'PROV';
      title.appendChild(prov);

      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = 'btn-focus-unit';
      focusBtn.textContent = 'Focus';
      focusBtn.addEventListener('click', () => this.callbacks.onSelectSpacecraft(ship.id));
      top.append(title, focusBtn);

      const meta = document.createElement('div');
      meta.className = 'force-row-meta';
      const statusEl = document.createElement('span');
      statusEl.className = 'force-state';
      const hostEl = document.createElement('span');
      hostEl.className = 'mono';
      meta.append(statusEl, hostEl);
      row.append(top, meta);
      fleetList.appendChild(row);
      this.fleetRows.push({ id: ship.id, statusEl, hostEl });
    }

    const libList = this.root.querySelector('#library-roster-list')!;
    for (const libItem of getLibraryOnlyAssets()) {
      const row = document.createElement('div');
      row.className = 'force-row';
      const top = document.createElement('div');
      top.className = 'force-row-top';
      const title = document.createElement('span');
      title.className = 'force-name';
      title.textContent = `${libItem.strainCode} ${libItem.strainName}`;
      const badge = document.createElement('span');
      badge.className = 'force-state';
      badge.textContent = 'LIBRARY CANON';
      top.append(title, badge);
      row.appendChild(top);
      libList.appendChild(row);
    }
  }

  public clearScrubLock(): void {
    this.scrubbedKeyframe = null;
  }

  public isVisible(): boolean {
    return !this.isHudHidden;
  }

  public toggleHud(): void {
    this.setHudVisible(this.isHudHidden);
  }

  public setHudVisible(visible: boolean): void {
    this.isHudHidden = !visible;
    this.hudLayer.classList.toggle('hud-hidden', this.isHudHidden);
    this.hudLayer.setAttribute('aria-hidden', String(this.isHudHidden));
    (this.hudLayer as HTMLElement & { inert: boolean }).inert = this.isHudHidden;
  }

  public update(
    engine: OrbitalConstructionEngine,
    isPlaying: boolean,
    speed: number,
    cameraMode: CameraMode,
    selectedSegmentIndex: number,
    selectedPacketId: number | null,
  ): void {
    this.lastEngineRef = engine;
    this.lastSelectedSegment = selectedSegmentIndex;
    this.lastSelectedPacketId = selectedPacketId;

    if (isPlaying) {
      this.scrubbedKeyframe = null;
    }

    const status = engine.getCompletionStatus();
    const acc = engine.getMaterialAccounting();

    this.playBtn.textContent = isPlaying ? 'Pause' : 'Play';
    this.playBtn.setAttribute('aria-pressed', String(isPlaying));
    this.scenarioSelect.value = engine.scenario;

    this.cutBtn.textContent = engine.feedstockCut ? 'Resume Feedstock' : 'Cut Feedstock';
    this.cutBtn.classList.toggle('active', engine.feedstockCut);
    this.cutBtn.setAttribute('aria-pressed', String(engine.feedstockCut));

    this.nextPacketBtn.disabled = engine.packets.length === 0;
    this.nextPacketBtn.title =
      engine.packets.length === 0 ? 'No material packets currently in transit' : 'Follow next material packet';

    this.speedButtons.forEach((btn, spd) => {
      const active = spd === speed;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.cameraButtons.forEach((btn, m) => {
      const active = m === cameraMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const maxKf = Math.max(0, engine.getKeyframeCount() - 1);
    this.scrubber.max = String(maxKf);
    if (this.scrubbedKeyframe === null) {
      this.scrubber.value = String(maxKf);
    }
    this.timeLabel.textContent = `t = ${engine.timeElapsed.toFixed(1)}s`;

    // Status pill
    this.statusPill.classList.remove('complete', 'interrupted');
    if (status.isComplete) {
      this.statusPill.textContent = 'STABILIZED BLOOD RING';
      this.statusPill.classList.add('complete');
    } else if (
      engine.feedstockCut ||
      (engine.preparedFeedstock <= 0.1 && engine.queuedMaterial <= 0.1 && engine.packets.length === 0)
    ) {
      this.statusPill.textContent = 'INTERRUPTED — UNFINISHED';
      this.statusPill.classList.add('interrupted');
    } else {
      this.statusPill.textContent = 'ACTIVE EXTRUSION';
    }

    // 7-stage pipeline bars (cached DOM nodes)
    const total = Math.max(1, acc.initialTotalMass);
    const stageValues = [
      acc.preparedFeedstock,
      acc.queuedMaterial,
      acc.atmosphericTransit,
      acc.looseOrbitalMaterial,
      acc.shapedArcMaterial,
      acc.connectedBand,
      acc.stabilizedBloodRing,
    ];
    for (let i = 0; i < stageValues.length; i++) {
      const val = stageValues[i];
      const pct = Math.min(100, (val / total) * 100);
      this.pipelineRefs[i].bar.style.width = `${pct.toFixed(1)}%`;
      this.pipelineRefs[i].val.textContent = val.toFixed(0);
    }

    this.accountingLabel.textContent = `Σ ${acc.accountedTotalMass.toFixed(1)} / ${acc.initialTotalMass.toFixed(1)} (err ${acc.conservationError.toExponential(1)})`;

    // Completion gates (cached DOM nodes)
    const gateStates: [string, boolean][] = [
      [
        `${(status.meanMaterialInventory * 100).toFixed(0)}%`,
        engine.segments.every((s) => s.materialInventory >= 0.85),
      ],
      [`${(status.meanCoverage * 100).toFixed(0)}%`, engine.segments.every((s) => s.coverage >= 0.95)],
      [`${status.closedSeamsCount}/72`, status.closedSeamsCount === SEGMENT_COUNT],
      [`${(status.meanIntegrity * 100).toFixed(0)}%`, engine.segments.every((s) => s.integrity >= 0.85)],
      [`${(status.meanCooling * 100).toFixed(0)}%`, engine.segments.every((s) => s.coolingState >= 0.8)],
    ];
    for (let i = 0; i < gateStates.length; i++) {
      const [valStr, ok] = gateStates[i];
      const el = this.gateRefs[i].val;
      el.className = ok ? 'gate-ok' : 'gate-fail';
      el.textContent = `${valStr} ${ok ? 'PASS' : 'OPEN'}`;
    }

    // Segment & Arc inspector (cached DOM nodes)
    const seg = engine.segments[selectedSegmentIndex];
    const pkt = engine.packets.find((p) => p.id === selectedPacketId);
    const pktText = pkt
      ? `Packet #${pkt.id} (${pkt.stage}, ${(pkt.progress * 100).toFixed(0)}% -> Seg ${pkt.targetSegment})`
      : `${engine.packets.length} packets in flight`;

    this.inspectorSegLabel.textContent = `Segment #${seg.index} (${((seg.angleStart * 180) / Math.PI).toFixed(0)}°–${((seg.angleEnd * 180) / Math.PI).toFixed(0)}°)`;
    this.inspectorRibVal.textContent = seg.hasStabilizationRibs ? 'RIBBED' : 'UNRIBBED';
    this.inspectorInvVal.textContent = `${(seg.materialInventory * 100).toFixed(0)}% / ${(seg.coverage * 100).toFixed(0)}%`;
    this.inspectorSeamsVal.textContent = `${seg.seamLeftClosed ? 'WELDED' : 'OPEN'} / ${seg.seamRightClosed ? 'WELDED' : 'OPEN'}`;
    this.inspectorCoolVal.textContent = `${(seg.surfaceCooling * 100).toFixed(0)}% / ${(seg.coreCooling * 100).toFixed(0)}%`;
    this.inspectorArcsVal.textContent = String(status.incompleteArcCount);
    this.inspectorTransitVal.textContent = pktText;

    // Update Drakken Force Roster (cached DOM nodes)
    this.ensureForceRowsBuilt(engine);
    const camp = engine.campaign;
    this.forceGroupVal.textContent = `Group ${camp.activeGroup} / 4`;
    const donorPct = (camp.bodies.donor_gas_giant.atmosphericMassRatio * 100).toFixed(0);
    this.forceGasVal.textContent = `${donorPct}%${camp.gasTransfer.active ? ' (STREAMING)' : ''}`;
    const survPct = ((1 - camp.bodies.fallenstar_prime.biosphereHarvestedRatio) * 100).toFixed(2);
    this.forceSurvivalVal.textContent = `${survPct}% surviving`;

    for (let i = 0; i < camp.units.length; i++) {
      const unit = camp.units[i];
      const refs = this.forceRows[i];
      if (!refs) continue;
      refs.stateBadge.textContent = unit.activityState.replace(/_/g, ' ');
      refs.stateBadge.className = `force-state state-${unit.activityState}`;
      refs.targetEl.textContent = BODY_SHORT_NAMES[unit.targetBodyId];
    }

    for (let i = 0; i < camp.fleet.length; i++) {
      const ship = camp.fleet[i];
      const fRefs = this.fleetRows[i];
      if (!fRefs) continue;
      fRefs.statusEl.textContent = `${ship.status} (${Math.round(ship.integrity * 100)}%)`;
      fRefs.statusEl.className = `force-state state-${ship.status}`;
      fRefs.hostEl.textContent = BODY_SHORT_NAMES[ship.hostBodyId];
    }
  }
}
