import type { StarSystemDefinition } from '../worldbuilder/types';
import type { WorkspaceModeId, SpatialLensId } from './commandRegistry';
import type { CartographicLayerManager, MapRepresentationId } from './cartographicLayers';
import { getRepresentationSupport } from './cartographicLayers';
import type { NavigationHistoryManager } from './navigationHistory';
import type { CartographerFieldbookStore } from './fieldbook';
import type { StylusAnnotation, SpatialMeasurement } from './measurementAndStylus';
import type { ExplicitRouteRecord } from '../livingAll/sectorAtlas';
import type { DeclarativeExtensionRegistry } from './extensionPackages';
import type { AdaptiveRenderGovernor, QualityPresetId } from './renderGovernor';
import { listSpatialLenses } from './spatialLenses';
import { buildSpatialHierarchy } from './spatialCore';
import { querySpatialRecords } from './spatialSearch';
import { CANON_FALLENSTAR_ERAS, buildKnowledgeGraphEdges, compareHistoricalStates } from './historicalAtlas';
import { previewEntityImpact } from './dependencyGraph';
import { buildSectorGraph } from '../livingAll/sectorAtlas';
import { escapeHtml } from './sanitize';

export interface CartographerWorkspaceState {
  workspace: WorkspaceModeId;
  activeLens: SpatialLensId;
  representation: MapRepresentationId;
  historicalYear: number;
  searchQuery: string;
  snapGridSize: number;
  stylusMode: boolean;
  precisionCrosshair: boolean;
  leftHanded: boolean;
  secondaryViewMode: 'overhead' | 'sector' | 'comparison';
  annotations: StylusAnnotation[];
  measurements: SpatialMeasurement[];
  explicitRoutes: ExplicitRouteRecord[];
  compareTargetId: string;
}

export function renderCartographerSectionHtml(
  sys: StarSystemDefinition,
  allSystems: StarSystemDefinition[],
  selectedId: string | null,
  state: CartographerWorkspaceState,
  layers: CartographicLayerManager,
  navHistory: NavigationHistoryManager,
  fieldbook: CartographerFieldbookStore,
  extensions: DeclarativeExtensionRegistry,
  governor: AdaptiveRenderGovernor,
): string {
  const breadcrumbs = navHistory.getBreadcrumbs();
  const hierarchy = buildSpatialHierarchy(sys);
  const lenses = listSpatialLenses();
  const reps = getRepresentationSupport(sys.id === 'fallenstar_prime_canon');

  const tabBar = `
    <div class="wb-sec">
      <div class="wb-h">Cartographer Workspace &amp; Spatial Lens</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
        ${(['survey', 'construct', 'inspect', 'produce'] as WorkspaceModeId[])
          .map(
            (w) =>
              `<button class="cg-ws-btn wb-b" data-ws="${w}" type="button" style="${state.workspace === w ? 'border-color:#38bdf8;background:#0c2740;' : ''}">${w.toUpperCase()}</button>`,
          )
          .join('')}
      </div>
      <label>Spatial Lens (S01)
        <select id="cg-lens-sel" class="wb-in">
          ${lenses.map((l) => `<option value="${l.id}" ${l.id === state.activeLens ? 'selected' : ''}>${l.label}</option>`).join('')}
        </select>
      </label>
      <label>Representation (R05)
        <select id="cg-rep-sel" class="wb-in">
          ${reps.map((r) => `<option value="${r.id}" ${r.id === state.representation ? 'selected' : ''} ${r.supported ? '' : 'disabled'}>${r.label}${r.supported ? '' : ' [Unsupported here]'}</option>`).join('')}
        </select>
      </label>
    </div>
  `;

  if (state.workspace === 'survey') {
    const searchResults = state.searchQuery.trim()
      ? querySpatialRecords(sys, { text: state.searchQuery })
      : [];
    const entries = fieldbook.list(sys.id);
    return (
      tabBar +
      `
      <div class="wb-sec">
        <div class="wb-h">Infinite Survey &amp; History (S02 / R32)</div>
        <div style="display:flex;gap:4px;align-items:center;">
          <button id="cg-nav-back" class="wb-b" type="button" ${navHistory.canGoBack() ? '' : 'disabled'}>← Back</button>
          <button id="cg-nav-fwd" class="wb-b" type="button" ${navHistory.canGoForward() ? '' : 'disabled'}>Fwd →</button>
          <span style="font-size:10px;color:#94a3b8;">${breadcrumbs.length || 1} depth(s) · ${hierarchy.length} nodes</span>
        </div>
        <div style="font-size:10px;color:#94a3b8;">Unmapped lower depths remain explicitly unmapped until authored.</div>
      </div>

      <div class="wb-sec">
        <div class="wb-h">Spatial Search (R20 — Offline)</div>
        <input id="cg-search-in" class="wb-in" type="text" value="${escapeHtml(state.searchQuery)}" placeholder="Search stars, bodies, entities, events..." />
        ${
          searchResults.length > 0
            ? `<div style="max-height:80px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;">
                ${searchResults.slice(0, 8).map((m) => `<button class="cg-search-hit wb-b" data-id="${escapeHtml(m.id)}" type="button" style="text-align:left;">[${escapeHtml(m.category)}] ${escapeHtml(m.name)} (${escapeHtml(m.evidenceStatus)})</button>`).join('')}
               </div>`
            : state.searchQuery.trim()
              ? `<div style="font-size:10px;color:#94a3b8;">No matching records in ${escapeHtml(sys.name)}.</div>`
              : ''
        }
      </div>

      <div class="wb-sec">
        <div class="wb-h">Cartographic Layers (R03)</div>
        <div style="display:flex;flex-direction:column;gap:3px;">
          ${layers.listLayers().map((l) => `
            <label style="display:flex;align-items:center;justify-content:space-between;font-size:11px;">
              <span><input class="cg-layer-chk" data-lid="${l.id}" type="checkbox" ${l.visible ? 'checked' : ''} /> ${l.name}</span>
              <span style="color:#94a3b8;">${Math.round(l.opacity * 100)}%</span>
            </label>
          `).join('')}
        </div>
        <button id="cg-layer-save-preset" class="wb-b" type="button">Save Layer Preset</button>
      </div>

      <div class="wb-sec">
        <div class="wb-h">Measurement &amp; Stylus (R17 / R31)</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button id="cg-meas-dist" class="wb-b" type="button">Measure Origin→Sel</button>
          <button id="cg-stylus-toggle" class="wb-b" type="button" style="${state.stylusMode ? 'border-color:#38bdf8;' : ''}">Stylus Annotate: ${state.stylusMode ? 'ON' : 'OFF'}</button>
          <button id="cg-add-note" class="wb-b" type="button">+ Pin Note</button>
        </div>
        <div style="font-size:10px;color:#94a3b8;">Measurements: ${state.measurements.length} · Annotations: ${state.annotations.length}</div>
        ${state.measurements.slice(-2).map((m) => `<div style="font-size:10px;color:#7dd3fc;">${m.label}: ${m.value} ${m.unit} [${m.scaleKind}]</div>`).join('')}
      </div>

      <div class="wb-sec">
        <div class="wb-h">Cartographer's Fieldbook (S03 — ${entries.length})</div>
        <button id="cg-fb-save" class="wb-b" type="button">+ Save Survey Entry</button>
        ${entries.slice(0, 4).map((e) => `
          <button class="cg-fb-load wb-b" data-fid="${escapeHtml(e.id)}" type="button" style="text-align:left;">
            ${escapeHtml(e.title)} · Y${e.historicalYear} (${escapeHtml(e.activeLens)})
          </button>
        `).join('')}
      </div>
    `
    );
  }

  if (state.workspace === 'construct') {
    const extCats = extensions.listCategories();
    return (
      tabBar +
      `
      <div class="wb-sec">
        <div class="wb-h">Precision Touch Construction (R11 / R13 / R29)</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button id="cg-crosshair-btn" class="wb-b" type="button" style="${state.precisionCrosshair ? 'border-color:#38bdf8;' : ''}">Crosshair Place: ${state.precisionCrosshair ? 'ON' : 'OFF'}</button>
          <button id="cg-regen-unlocked" class="wb-b" type="button" ${sys.isCanon ? 'disabled' : ''}>Regenerate Unlocked</button>
        </div>
        <label>Snap Grid (scene_u)
          <input id="cg-snap-in" class="wb-in" type="number" step="0.5" min="0" value="${state.snapGridSize}" />
        </label>
      </div>
      <div class="wb-sec">
        <div class="wb-h">Declarative Extensions (R15 — ${extCats.length} Custom Categories)</div>
        <label class="wb-b" style="cursor:pointer;text-align:center;">Import Extension JSON<input id="cg-ext-file" type="file" accept=".json" style="display:none;"/></label>
        ${extCats.map((c) => `<button class="cg-ext-place wb-b" data-cid="${escapeHtml(c.id)}" type="button">+ Place ${escapeHtml(c.label)}</button>`).join('')}
      </div>
    `
    );
  }

  if (state.workspace === 'inspect') {
    const edges = buildKnowledgeGraphEdges(sys).filter(
      (e) => !selectedId || e.fromId === selectedId || e.toId === selectedId,
    );
    const compareTarget = allSystems.find((s) => s.id === state.compareTargetId) || allSystems[0];
    const diff = compareTarget ? compareHistoricalStates(compareTarget, sys) : null;
    return (
      tabBar +
      `
      <div class="wb-sec">
        <div class="wb-h">Historical Atlas Cursor (R06 / R07)</div>
        <label>Historical Year: <strong>${state.historicalYear.toFixed(1)}</strong>
          <input id="cg-hist-year" type="range" min="1" max="10" step="0.1" value="${state.historicalYear}" />
        </label>
        <div style="display:flex;flex-direction:column;gap:2px;">
          ${CANON_FALLENSTAR_ERAS.map((er) => `<div style="font-size:10px;color:#94a3b8;">• ${er.eraLabel}</div>`).join('')}
        </div>
        <label>Compare Against
          <select id="cg-cmp-sys" class="wb-in">
            ${allSystems.map((s) => `<option value="${s.id}" ${s.id === compareTarget?.id ? 'selected' : ''}>${s.name}</option>`).join('')}
          </select>
        </label>
        ${
          diff
            ? `<div style="font-size:10px;background:#09111e;padding:5px;border-radius:4px;color:#cbd5e1;">
                +${diff.addedIds.length} added · -${diff.removedIds.length} removed · ~${diff.changedIds.length} changed · ?${diff.unresolvedIds.length} provisional/unresolved
               </div>`
            : ''
        }
      </div>
      <div class="wb-sec">
        <div class="wb-h">Canon Knowledge Graph (R23 — ${edges.length} Links)</div>
        <div style="max-height:95px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;">
          ${edges.slice(0, 8).map((e) => `<div style="font-size:10px;color:#cbd5e1;">${escapeHtml(e.fromId)} <em>${escapeHtml(e.relation)}</em> ${escapeHtml(e.toId)} [${escapeHtml(e.evidenceStatus)}]</div>`).join('')}
        </div>
      </div>
      ${
        selectedId
          ? (() => {
              const imp = previewEntityImpact(sys, selectedId, state.explicitRoutes, fieldbook.list(sys.id));
              return `<div class="wb-sec">
                <div class="wb-h">Dependency Impact Preview (C07)</div>
                <div style="font-size:10px;color:#cbd5e1;">
                  Direct: ${imp.directCount} · Indirect: ${imp.indirectCount} · Unknown External: ${imp.unknownExternalCount}
                </div>
              </div>`;
            })()
          : ''
      }
    `
    );
  }

  // PRODUCE workspace
  const telemetry = governor.getTelemetry();
  return (
    tabBar +
    `
    <div class="wb-sec">
      <div class="wb-h">Adaptive Render Governor (R33)</div>
      <label>Quality Preset
        <select id="cg-qual-sel" class="wb-in">
          ${(['battery', 'balanced', 'high_fidelity', 'custom'] as QualityPresetId[])
            .map((q) => `<option value="${q}" ${q === telemetry.presetId ? 'selected' : ''}>${q}</option>`)
            .join('')}
        </select>
      </label>
      <label style="display:flex;align-items:center;gap:6px;">
        <input id="cg-qual-auto" type="checkbox" ${governor.isAutoAdapt() ? 'checked' : ''}/> Auto-adapt (never above ${governor.getCeiling()})
      </label>
      <div style="font-size:10px;font-family:monospace;color:#7dd3fc;">
        ${telemetry.sampleCount > 0 ? `${telemetry.estimatedFps} FPS · median ${telemetry.medianFrameMs}ms · p95 ${telemetry.p95FrameMs}ms` : 'Collecting frame samples…'}
        <br/>${telemetry.drawCalls} draw calls · ${telemetry.geometries} geometries · ${telemetry.textures} textures${telemetry.contextLost ? ' · <span style="color:#f87171;">CONTEXT LOST</span>' : ''}
        ${(() => {
          const d = governor.getLastDecision();
          return d ? `<br/>Last auto change: ${d.from} → ${d.to} (${d.reason})` : '';
        })()}
      </div>
    </div>
    <div class="wb-sec">
      <div class="wb-h">Shared Spatial Interchange (R25) &amp; Atlas (C09)</div>
      <button id="cg-interchange-exp" class="wb-b" type="button">Export Interchange v1 (.json)</button>
      <button id="cg-atlas-pub-exp" class="wb-b" type="button">Export Read-Only Atlas (.html)</button>
      <label class="wb-b" style="cursor:pointer;text-align:center;">Import Interchange v1<input id="cg-interchange-imp" type="file" accept=".json" style="display:none;"/></label>
    </div>
  `
  );
}

export function renderSecondaryViewportHtml(
  sys: StarSystemDefinition,
  allSystems: StarSystemDefinition[],
  selectedId: string | null,
  state: CartographerWorkspaceState,
): string {
  const graph = buildSectorGraph(allSystems, state.explicitRoutes);
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong style="font-size:11px;color:#7dd3fc;letter-spacing:0.06em;">SYNCHRONIZED 2ND VIEWPORT (${state.secondaryViewMode.toUpperCase()})</strong>
      <div style="display:flex;gap:4px;">
        <button id="cg-sv-mode" class="wb-bar-btn" type="button">Mode</button>
        <button id="cg-sv-close" class="wb-bar-btn" type="button">×</button>
      </div>
    </div>
    ${
      state.secondaryViewMode === 'sector'
        ? `<svg viewBox="0 0 320 220" width="100%" height="170" style="background:#04060c;border:1px solid #1e293b;border-radius:6px;">
            ${graph.edges.map((e) => {
              const a = graph.nodes.find((n) => n.systemId === e.fromSystemId);
              const b = graph.nodes.find((n) => n.systemId === e.toSystemId);
              if (!a || !b) return '';
              return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${e.severed ? '#ef4444' : '#38bdf8'}" stroke-width="1.5" />`;
            }).join('')}
            ${graph.nodes.map((n) => `
              <circle cx="${n.x}" cy="${n.y}" r="7" fill="${n.systemId === sys.id ? '#fbbf24' : '#38bdf8'}" stroke="#e2e8f0" stroke-width="1" />
              <text x="${n.x}" y="${n.y + 15}" text-anchor="middle" fill="#cbd5e1" font-size="7">${n.name.slice(0, 14)}</text>
            `).join('')}
           </svg>
           <div style="font-size:10px;color:#94a3b8;margin-top:4px;">Schematic positions only; explicit routes: ${graph.edges.length}</div>`
        : `<svg viewBox="-140 -140 280 280" width="100%" height="170" style="background:#04060c;border:1px solid #1e293b;border-radius:6px;">
            <circle cx="0" cy="0" r="6" fill="#fbbf24" />
            ${sys.bodies.map((b) => `
              <circle cx="0" cy="0" r="${Math.min(125, b.orbit.semiMajorAxis * 0.7)}" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="0.8" />
              <circle cx="${Math.cos(b.orbit.phaseRad) * Math.min(125, b.orbit.semiMajorAxis * 0.7)}" cy="${Math.sin(b.orbit.phaseRad) * Math.min(125, b.orbit.semiMajorAxis * 0.7)}" r="${b.id === selectedId ? 5.5 : 3.5}" fill="${b.id === selectedId ? '#38bdf8' : '#cbd5e1'}" />
            `).join('')}
           </svg>
           <div style="font-size:10px;color:#94a3b8;margin-top:4px;">Overhead Sync · Selected: ${selectedId || 'None'} · Year ${state.historicalYear.toFixed(1)}</div>`
    }
  `;
}
