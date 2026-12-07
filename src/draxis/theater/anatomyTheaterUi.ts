/**
 * Comparative Anatomy Theater — DOM + renderer lifecycle.
 *
 * Lifecycle contract (mirrors how DRAXIS swaps modes):
 *   activate()   creates ONE WebGLRenderer (both specimens share it via scissored halves),
 *                OrbitControls on the shared camera, and reloads the remembered specimens.
 *   deactivate() disposes models, overlays, controls and the renderer, and releases its WebGL
 *                context, so an inactive theater holds no GPU resources.
 * The host DRAXIS loop calls update(dt) and render() only while the theater is active.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DraxisModelEntry, DraxisSemanticAnimation } from '../draxisRegistry';
import { getDraxisEntry } from '../draxisRegistry';
import { TheaterEngine, type TheaterEngineDeps } from './theaterEngine';
import { THEATER_BUDGET, escapeHtml, type SectionAxis, type SpecimenCard, type TheaterView } from './theaterCore';

const VIEW_LABEL: Record<TheaterView, string> = {
  perspective: 'Perspective',
  ortho_front: 'Ortho front',
  ortho_side: 'Ortho side',
  ortho_top: 'Ortho top',
};

function download(filename: string, content: BlobPart, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class AnatomyTheaterUi {
  private engine: TheaterEngine | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private controls: OrbitControls | null = null;
  private stage: HTMLElement | null = null;
  private activeSlot: 0 | 1 = 1;
  private specimenIds: [string, string];
  private trackedNames: [string[], string[]] = [[], []];
  private inspectorQueued = false;
  /** Host re-renders its inspector panel when this fires. */
  onInspectorInvalidated: (() => void) | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly deps: TheaterEngineDeps,
    initialIds: [string, string],
  ) {
    this.specimenIds = initialIds;
  }

  get isActive(): boolean {
    return this.engine !== null;
  }

  // ---------------------------------------------------------------- lifecycle

  activate(): void {
    if (this.engine) return;
    this.container.innerHTML = this.shellHtml();
    this.stage = this.container.querySelector('.dx-theater-stage');
    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, THEATER_BUDGET.maxPixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.info.autoReset = false; // four render passes per frame; reset once per frame
    renderer.domElement.className = 'dx-theater-canvas';
    this.stage!.insertBefore(renderer.domElement, this.stage!.firstChild);
    this.renderer = renderer;

    const engine = new TheaterEngine(this.deps);
    this.engine = engine;
    this.controls = new OrbitControls(engine.perspCam, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    engine.onFrame = () => this.syncControlsToCamera();
    engine.onChange = () => {
      this.syncControls();
      this.queueInspector();
    };
    this.bindToolbar();
    this.resize();
    this.syncControls();
    this.specimenIds.forEach((id, i) => {
      const entry = getDraxisEntry(id);
      if (entry) void this.loadSlot(i as 0 | 1, entry);
    });
  }

  deactivate(): void {
    if (!this.engine) return;
    this.engine.dispose();
    this.engine = null;
    this.controls?.dispose();
    this.controls = null;
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.stage = null;
    this.container.innerHTML = '';
  }

  // ---------------------------------------------------------------- specimen selection

  /** Archive clicks in theater mode load into the currently targeted slot (A or B). */
  loadIntoActiveSlot(entry: DraxisModelEntry): void {
    void this.loadSlot(this.activeSlot, entry);
  }

  private async loadSlot(index: 0 | 1, entry: DraxisModelEntry): Promise<void> {
    this.specimenIds[index] = entry.id;
    this.trackedNames[index] = [];
    const engine = this.engine;
    if (!engine) return;
    await engine.loadSpecimen(index, entry);
    if (engine !== this.engine || engine.slots[index]?.entry.id !== entry.id) return;
    // Re-apply silhouette override to the freshly loaded model.
    if (engine.silhouette) engine.setSilhouette(true);
    if (engine.slots[index]?.trackable.length) this.trackedNames[index] = engine.autoTrack(index);
  }

  get selectedIds(): [string, string] {
    return [...this.specimenIds] as [string, string];
  }

  // ---------------------------------------------------------------- frame loop

  update(dt: number): void {
    if (!this.engine) return;
    this.controls?.update();
    this.engine.update(dt);
  }

  render(): void {
    if (!this.engine || !this.renderer) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.renderer.info.reset();
    this.engine.render(this.renderer, size.x, size.y);
  }

  resize(): void {
    if (!this.renderer || !this.stage || !this.engine) return;
    const w = Math.max(200, this.stage.clientWidth);
    const h = Math.max(150, this.stage.clientHeight);
    this.renderer.setSize(w, h, false);
    this.engine.setAspect(w / 2 / h);
  }

  handleKey(key: string): boolean {
    if (!this.engine) return false;
    if (key === ' ') {
      this.engine.setPlaying(!this.engine.playback.state.playing);
      return true;
    }
    if (key.toLowerCase() === 'r') {
      this.engine.frame();
      return true;
    }
    return false;
  }

  debugSnapshot(): Record<string, unknown> | null {
    if (!this.engine) return { active: false, renderer: false };
    const info = this.renderer?.info;
    return {
      active: true,
      renderer: Boolean(this.renderer),
      activeSlot: this.activeSlot,
      gpu: info ? { geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls, triangles: info.render.triangles } : null,
      ...this.engine.debugSnapshot(),
    };
  }

  /** Test/automation hook: direct access to the engine while active. */
  get engineForAutomation(): TheaterEngine | null {
    return this.engine;
  }

  // ---------------------------------------------------------------- camera sync with controls

  private syncControlsToCamera(): void {
    if (!this.engine || !this.controls) return;
    this.controls.object = this.engine.activeCamera;
    this.controls.target.copy(this.engine.target);
    this.controls.update();
  }

  // ---------------------------------------------------------------- DOM

  private shellHtml(): string {
    const views = (Object.keys(VIEW_LABEL) as TheaterView[])
      .map((v) => `<button class="dx-btn dx-th-view" data-view="${v}" type="button">${VIEW_LABEL[v]}</button>`)
      .join('');
    return `
      <div class="dx-theater-toolbar">
        <div class="dx-th-group" role="group" aria-label="Archive target slot">
          <span class="dx-th-label">Archive loads into</span>
          <button class="dx-btn dx-th-slot" data-slot="0" type="button">Slot A</button>
          <button class="dx-btn dx-th-slot" data-slot="1" type="button">Slot B</button>
        </div>
        <div class="dx-th-group" role="group" aria-label="Scale comparison">
          <button class="dx-btn dx-th-scale" data-scale="canonical" type="button">Canonical scale</button>
          <button class="dx-btn dx-th-scale" data-scale="normalized" type="button">Normalized size</button>
          <select class="dx-select dx-th-align" title="Comparison alignment">
            <option value="baseline">Align: common baseline</option>
            <option value="center">Align: centres</option>
          </select>
        </div>
        <div class="dx-th-group" role="group" aria-label="View">${views}</div>
        <div class="dx-th-group" role="group" aria-label="Inspection">
          <button class="dx-btn dx-th-sil" type="button">Silhouette</button>
          <button class="dx-btn dx-th-bounds" type="button">Bounds</button>
          <button class="dx-btn dx-th-sec" type="button">Section</button>
          <select class="dx-select dx-th-sec-axis" title="Section axis">
            <option value="x">Cut X</option><option value="y">Cut Y</option><option value="z">Cut Z</option>
          </select>
          <input class="dx-th-sec-pos" type="range" min="0" max="100" value="50" title="Section position (% of each specimen's own bounds)" />
          <button class="dx-btn dx-th-trails" type="button">Trails</button>
          <button class="dx-btn dx-th-plate" type="button">Export plate</button>
        </div>
      </div>
      <div class="dx-theater-stage">
        <div class="dx-theater-labels">
          <div class="dx-th-half" data-half="0"></div>
          <div class="dx-th-half" data-half="1"></div>
        </div>
        <div class="dx-th-banner"></div>
      </div>
      <div class="dx-theater-playbar">
        <button class="dx-btn dx-th-play" type="button">Pause</button>
        <button class="dx-btn dx-th-restart" type="button">Restart both</button>
        <select class="dx-select dx-th-sem" title="Synchronized behaviour"></select>
        <select class="dx-select dx-th-speed" title="Shared speed">
          ${[0.25, 0.5, 1, 2].map((s) => `<option value="${s}">${s}x</option>`).join('')}
        </select>
        <input class="dx-th-scrub" type="range" min="0" max="100" value="0" title="Scrub both (normalized time)" />
        <span class="dx-th-play-note"></span>
      </div>
    `;
  }

  private q<T extends Element>(sel: string): T | null {
    return this.container.querySelector<T>(sel);
  }

  private bindToolbar(): void {
    const c = this.container;
    c.querySelectorAll<HTMLButtonElement>('.dx-th-slot').forEach((b) =>
      b.addEventListener('click', () => {
        this.activeSlot = Number(b.dataset.slot) as 0 | 1;
        this.syncControls();
      }),
    );
    c.querySelectorAll<HTMLButtonElement>('.dx-th-scale').forEach((b) =>
      b.addEventListener('click', () => this.engine?.setScaleMode(b.dataset.scale as 'canonical' | 'normalized')),
    );
    this.q<HTMLSelectElement>('.dx-th-align')?.addEventListener('change', (e) =>
      this.engine?.setAlignment((e.target as HTMLSelectElement).value as 'baseline' | 'center'),
    );
    c.querySelectorAll<HTMLButtonElement>('.dx-th-view').forEach((b) =>
      b.addEventListener('click', () => this.engine?.setView(b.dataset.view as TheaterView)),
    );
    this.q('.dx-th-sil')?.addEventListener('click', () => this.engine?.setSilhouette(!this.engine.silhouette));
    this.q('.dx-th-bounds')?.addEventListener('click', () => this.engine?.setShowBounds(!this.engine.showBounds));
    this.q('.dx-th-sec')?.addEventListener('click', () => this.engine?.setSection({ enabled: !this.engine.section.enabled }));
    this.q<HTMLSelectElement>('.dx-th-sec-axis')?.addEventListener('change', (e) =>
      this.engine?.setSection({ axis: (e.target as HTMLSelectElement).value as SectionAxis }),
    );
    this.q<HTMLInputElement>('.dx-th-sec-pos')?.addEventListener('input', (e) =>
      this.engine?.setSection({ fraction: Number((e.target as HTMLInputElement).value) / 100 }),
    );
    this.q('.dx-th-trails')?.addEventListener('click', () => this.engine?.setTrailsEnabled(!this.engine.trailsEnabled));
    this.q('.dx-th-plate')?.addEventListener('click', () => void this.exportPlate());
    this.q('.dx-th-play')?.addEventListener('click', () => this.engine?.setPlaying(!this.engine.playback.state.playing));
    this.q('.dx-th-restart')?.addEventListener('click', () => this.engine?.restart());
    this.q<HTMLSelectElement>('.dx-th-sem')?.addEventListener('change', (e) =>
      this.engine?.selectBehaviour((e.target as HTMLSelectElement).value as DraxisSemanticAnimation),
    );
    this.q<HTMLSelectElement>('.dx-th-speed')?.addEventListener('change', (e) =>
      this.engine?.setSpeed(Number((e.target as HTMLSelectElement).value)),
    );
    this.q<HTMLInputElement>('.dx-th-scrub')?.addEventListener('input', (e) =>
      this.engine?.scrub(Number((e.target as HTMLInputElement).value) / 100),
    );
  }

  /** Reflects engine state into the persistent toolbar without rebuilding it. */
  private syncControls(): void {
    const e = this.engine;
    if (!e) return;
    const c = this.container;
    c.querySelectorAll<HTMLButtonElement>('.dx-th-slot').forEach((b) => b.classList.toggle('active', Number(b.dataset.slot) === this.activeSlot));
    c.querySelectorAll<HTMLButtonElement>('.dx-th-scale').forEach((b) => b.classList.toggle('active', b.dataset.scale === e.scaleMode));
    c.querySelectorAll<HTMLButtonElement>('.dx-th-view').forEach((b) => b.classList.toggle('active', b.dataset.view === e.view));
    const align = this.q<HTMLSelectElement>('.dx-th-align');
    if (align) align.value = e.alignment;
    this.q('.dx-th-sil')?.classList.toggle('active', e.silhouette);
    this.q('.dx-th-bounds')?.classList.toggle('active', e.showBounds);
    this.q('.dx-th-sec')?.classList.toggle('active', e.section.enabled);
    this.q('.dx-th-trails')?.classList.toggle('active', e.trailsEnabled);
    const axis = this.q<HTMLSelectElement>('.dx-th-sec-axis');
    if (axis) axis.value = e.section.axis;

    const play = this.q<HTMLButtonElement>('.dx-th-play');
    if (play) play.textContent = e.playback.state.playing ? 'Pause both' : 'Play both';
    const speed = this.q<HTMLSelectElement>('.dx-th-speed');
    if (speed) speed.value = String(e.playback.state.speed);
    const sem = this.q<HTMLSelectElement>('.dx-th-sem');
    const shared = e.sharedBehaviours();
    if (sem) {
      const html = shared.length
        ? shared.map((s) => `<option value="${s}" ${s === e.playback.state.semantic ? 'selected' : ''}>Behaviour: ${s}</option>`).join('')
        : '<option value="">No shared behaviour available</option>';
      if (sem.innerHTML !== html) sem.innerHTML = html;
      sem.disabled = shared.length === 0;
    }
    const note = this.q('.dx-th-play-note');
    if (note) {
      const loaded = e.loadedSlots();
      note.textContent = loaded.length === 0
        ? 'Playback unavailable: no specimens loaded.'
        : loaded.map((s) => `${s.index === 0 ? 'A' : 'B'}: ${s.animator.state.activeClipName ? `clip "${s.animator.state.activeClipName}"` : 'procedural'} (${s.animator.state.duration.toFixed(1)}s)`).join(' · ');
    }

    // Per-half labels and explicit loading / error / empty states.
    for (const i of [0, 1] as const) {
      const el = c.querySelector<HTMLElement>(`.dx-th-half[data-half="${i}"]`);
      if (!el) continue;
      const slot = e.slots[i];
      const tag = i === 0 ? 'A' : 'B';
      if (e.errors[i]) el.innerHTML = `<strong>${tag}</strong> <span class="dx-th-unavail">${escapeHtml(e.errors[i]!)}</span>`;
      else if (e.loading[i]) el.innerHTML = `<strong>${tag}</strong> Loading ${escapeHtml(e.loading[i]!)}…`;
      else if (!slot) el.innerHTML = `<strong>${tag}</strong> <span class="dx-th-unavail">Empty — choose "Slot ${tag}" and pick a specimen from the archive.</span>`;
      else {
        const selected = slot.components.components.find((c) => c.nodeName === slot.selectedComponent);
        const comp = selected ? ` · inspecting <em>${escapeHtml(selected.name)}</em> (${e.componentBoxSource(slot)} bounds)` : '';
        el.innerHTML = `<strong>${tag}</strong> ${escapeHtml(slot.entry.code)} ${escapeHtml(slot.entry.name)} · ×${slot.outer.scale.x.toPrecision(3)}${comp}`;
      }
    }

    const banner = this.q<HTMLElement>('.dx-th-banner');
    if (banner) {
      const s = e.scale;
      const cell = 0.5; // ground grid: 12 units / 24 divisions
      let html: string;
      if (s.mode === 'canonical' && s.available && s.unitsPerMeter) {
        html = `<span class="dx-th-mode canonical">${escapeHtml(s.label)}</span> · grid cell = ${(cell / s.unitsPerMeter).toPrecision(3)} m`;
      } else if (s.mode === 'canonical') {
        html = `<span class="dx-th-unavail">${escapeHtml(s.reason ?? 'Canonical scale unavailable.')}</span> Showing <span class="dx-th-mode normalized">NORMALIZED SIZE — NOT to scale</span>.`;
      } else {
        html = `<span class="dx-th-mode normalized">${escapeHtml(s.label)}</span> · grid cells are display units, not metres`;
      }
      if (e.section.enabled) html += ' · <span class="dx-th-note">Section: authored surface geometry only — no interior anatomy implied.</span>';
      banner.innerHTML = html;
    }
  }

  private queueInspector(): void {
    if (this.inspectorQueued) return;
    this.inspectorQueued = true;
    queueMicrotask(() => {
      this.inspectorQueued = false;
      this.onInspectorInvalidated?.();
    });
  }

  // ---------------------------------------------------------------- inspector panel

  renderInspector(el: HTMLElement): void {
    const e = this.engine;
    if (!e) {
      el.innerHTML = '';
      return;
    }
    const cards = e.cards();
    const cardHtml = (card: SpecimenCard) => `
      <div class="dx-section dx-th-card">
        <h3>${escapeHtml(card.title)}</h3>
        <div class="dx-th-sub">Canonical record (DRAXIS registry)</div>
        ${card.canonical.map((r) => `<div class="dx-kv"><span>${escapeHtml(r.label)}</span><span>${escapeHtml(r.value)}</span></div>`).join('')}
        <div class="dx-th-sub">Measured model geometry (GLB, rest pose)</div>
        ${card.measured.map((r) => `<div class="dx-kv"><span>${escapeHtml(r.label)}</span><span>${escapeHtml(r.value)}</span></div>`).join('')}
        ${card.unavailable.length ? `<div class="dx-th-sub">Unavailable</div>${card.unavailable.map((u) => `<div class="dx-th-unavail">${escapeHtml(u)}</div>`).join('')}` : ''}
      </div>`;

    const componentHtml = e.loadedSlots()
      .map((slot) => {
        const tag = slot.index === 0 ? 'A' : 'B';
        const comps = slot.components;
        const tracked = new Set(slot.tracked.map((t) => t.name));
        const list = comps.unavailableReason
          ? `<div class="dx-th-unavail">${escapeHtml(comps.unavailableReason)}</div>`
          : comps.components
              .map((c) => {
                const notes = Object.entries(c.notes).map(([k, v]) => `${k}: ${v}`).join(' · ');
                return `<button type="button" class="dx-th-comp ${slot.selectedComponent === c.nodeName ? 'active' : ''}" data-slot="${slot.index}" data-name="${escapeHtml(c.nodeName)}" title="${escapeHtml(notes || 'No authored notes')}">${escapeHtml(c.name)}</button>`;
              })
              .join('');
        const trackList = slot.trackable.length
          ? slot.trackable
              .map((n) => `<label class="dx-th-track"><input type="checkbox" data-slot="${slot.index}" data-name="${escapeHtml(n.name)}" ${tracked.has(n.name) ? 'checked' : ''}/> ${escapeHtml(String(n.userData?.name ?? n.name))}</label>`)
              .join('')
          : '<div class="dx-th-unavail">No named nodes survive in the live model; motion trails unavailable.</div>';
        return `
          <div class="dx-section">
            <h3>${tag} · Named components (${comps.total}${comps.truncated ? `, first ${comps.components.length}` : ''})</h3>
            <div class="dx-th-note">Verbatim GLB node names from the source model. Click to outline its bounds.</div>
            <div class="dx-th-comp-list">${list}</div>
            ${slot.selectedComponent ? `<button type="button" class="dx-btn dx-th-comp-clear" data-slot="${slot.index}">Clear inspection</button>` : ''}
            <h3 style="margin-top:8px;">${tag} · Tracked points (max ${THEATER_BUDGET.maxTrackedPointsPerSpecimen})</h3>
            <div class="dx-th-track-list">${trackList}</div>
          </div>`;
      })
      .join('');

    el.innerHTML = `
      <div class="dx-section">
        <h3>Comparative Anatomy Theater</h3>
        <div class="dx-th-note">Canonical facts are quoted from the strain registry. Measured values describe the 3D model only. Nothing shown here adds anatomy, capabilities or relationships to the record.</div>
      </div>
      ${cards.length ? cards.map(cardHtml).join('') : '<div class="dx-section"><div class="dx-th-unavail">No specimens loaded.</div></div>'}
      ${componentHtml}
    `;

    el.querySelectorAll<HTMLButtonElement>('.dx-th-comp').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.slot) as 0 | 1;
        const name = b.dataset.name ?? null;
        e.selectComponent(idx, e.slots[idx]?.selectedComponent === name ? null : name);
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('.dx-th-comp-clear').forEach((b) =>
      b.addEventListener('click', () => e.selectComponent(Number(b.dataset.slot) as 0 | 1, null)),
    );
    el.querySelectorAll<HTMLInputElement>('.dx-th-track input').forEach((cb) =>
      cb.addEventListener('change', () => {
        const idx = Number(cb.dataset.slot) as 0 | 1;
        const name = cb.dataset.name!;
        const current = new Set(e.slots[idx]?.tracked.map((t) => t.name) ?? []);
        if (cb.checked) current.add(name);
        else current.delete(name);
        const next = [...current].slice(0, THEATER_BUDGET.maxTrackedPointsPerSpecimen);
        this.trackedNames[idx] = next;
        e.setTracked(idx, next);
      }),
    );
  }

  // ---------------------------------------------------------------- research plate

  /** Composes the current comparison into a PNG plate plus a JSON sidecar. */
  async exportPlate(): Promise<{ png: Blob | null; json: string } | null> {
    const e = this.engine;
    const r = this.renderer;
    if (!e || !r) return null;
    this.render(); // the drawing buffer is read synchronously below, in the same task
    const src = r.domElement;
    const doc = e.plateDocument();
    const W = THEATER_BUDGET.plateWidth;
    const pad = 48;
    const imgW = W - pad * 2;
    const imgH = Math.round(imgW * (src.height / Math.max(1, src.width)));
    const colW = (W - pad * 3) / 2;

    const measureCanvas = document.createElement('canvas').getContext('2d')!;
    const wrap = (text: string, font: string, width: number): string[] => {
      measureCanvas.font = font;
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let line = '';
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (measureCanvas.measureText(test).width > width && line) {
          lines.push(line);
          line = w;
        } else line = test;
      }
      if (line) lines.push(line);
      return lines;
    };

    const BODY = '22px ui-monospace, Menlo, Consolas, monospace';
    const HEAD = 'bold 26px -apple-system, Segoe UI, Roboto, sans-serif';
    type Line = { text: string; font: string; color: string; gap: number };
    const cardLines = (card: SpecimenCard): Line[] => {
      const out: Line[] = [{ text: card.title, font: HEAD, color: '#0f172a', gap: 36 }];
      out.push({ text: 'CANONICAL RECORD', font: 'bold 18px sans-serif', color: '#7c2d12', gap: 28 });
      card.canonical.forEach((r) => wrap(`${r.label}: ${r.value}`, BODY, colW).forEach((t) => out.push({ text: t, font: BODY, color: '#1e293b', gap: 28 })));
      out.push({ text: 'MEASURED MODEL GEOMETRY', font: 'bold 18px sans-serif', color: '#0c4a6e', gap: 34 });
      card.measured.forEach((r) => wrap(`${r.label}: ${r.value}`, BODY, colW).forEach((t) => out.push({ text: t, font: BODY, color: '#1e293b', gap: 28 })));
      if (card.unavailable.length) {
        out.push({ text: 'UNAVAILABLE', font: 'bold 18px sans-serif', color: '#991b1b', gap: 34 });
        card.unavailable.forEach((u) => wrap(u, BODY, colW).forEach((t) => out.push({ text: t, font: BODY, color: '#7f1d1d', gap: 28 })));
      }
      return out;
    };
    const columns = doc.cards.map(cardLines);
    const colH = Math.max(0, ...columns.map((c) => c.reduce((s, l) => s + l.gap, 0)));
    const footer = doc.disclaimers.flatMap((d) => wrap(`• ${d}`, BODY, W - pad * 2));
    const headerH = 150;
    const H = headerH + imgH + pad + colH + pad + footer.length * 28 + pad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 40px -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.fillText(doc.title, pad, 64);
    ctx.font = BODY;
    ctx.fillStyle = '#334155';
    const scaleLine = doc.scaleMode.available ? doc.scaleMode.label : `${doc.scaleMode.reason} Shown: ${doc.scaleMode.label}`;
    ctx.fillText(`${scaleLine}`.slice(0, 180), pad, 102);
    ctx.fillText(
      `View: ${VIEW_LABEL[doc.view]} · Alignment: ${doc.alignment} · Behaviour: ${doc.playback.semantic}${doc.section ? ` · Section ${doc.section.axis.toUpperCase()} @ ${Math.round(doc.section.fraction * 100)}%` : ''} · ${doc.createdAt}`,
      pad,
      132,
    );
    ctx.drawImage(src, pad, headerH, imgW, imgH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, headerH, imgW, imgH);
    ctx.beginPath();
    ctx.moveTo(pad + imgW / 2, headerH);
    ctx.lineTo(pad + imgW / 2, headerH + imgH);
    ctx.stroke();

    let colX = pad;
    for (const col of columns) {
      let y = headerH + imgH + pad;
      for (const l of col) {
        y += l.gap;
        ctx.font = l.font;
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, colX, y);
      }
      colX += colW + pad;
    }
    let fy = headerH + imgH + pad + colH + pad;
    ctx.font = BODY;
    ctx.fillStyle = '#475569';
    for (const line of footer) {
      fy += 28;
      ctx.fillText(line, pad, fy);
    }

    const json = JSON.stringify(doc, null, 2);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    const stem = `draxis-plate-${doc.cards.map((c) => c.id).join('-vs-')}`;
    if (png) download(`${stem}.png`, png, 'image/png');
    download(`${stem}.json`, json, 'application/json');
    return { png, json };
  }
}
