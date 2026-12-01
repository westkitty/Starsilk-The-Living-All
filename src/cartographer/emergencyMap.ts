import type { StarSystemDefinition } from '../worldbuilder/types';
import type { ExplicitRouteRecord } from '../livingAll/sectorAtlas';
import type { StylusAnnotation } from './measurementAndStylus';
import { escapeHtml } from './sanitize';

/**
 * C08 — Emergency Cartographic Mode: renderer-independent 2D SVG map surface
 * reading the exact same StarSystemDefinition without a WebGL context.
 */
export function renderEmergency2DMapHtml(
  sys: StarSystemDefinition,
  selectedId: string | null,
  annotations: StylusAnnotation[],
  routes: ExplicitRouteRecord[],
): string {
  const star = sys.stars[0];
  return `
    <div class="cg-emg-header">
      <div>
        <strong style="color:#fbbf24;letter-spacing:0.08em;">EMERGENCY 2D CARTOGRAPHY — ${escapeHtml(sys.name)}</strong>
        <span style="margin-left:8px;font-size:10px;color:#94a3b8;">${sys.isCanon ? 'CANONICAL' : 'WORKING DRAFT'} · ${sys.bodies.length}B / ${sys.entities.length}E</span>
      </div>
      <div style="display:flex;gap:6px;">
        <button id="cg-emg-note" class="wb-bar-btn" type="button">+ Add Note</button>
        <button id="cg-emg-save" class="wb-bar-btn" type="button">Save Map</button>
        <button id="cg-emg-restore3d" class="wb-bar-btn" type="button" style="border-color:#38bdf8;">Restore 3D View</button>
      </div>
    </div>
    <svg viewBox="-160 -120 320 240" width="100%" height="calc(100% - 88px)" style="background:#04060c;border:1px solid #1e293b;border-radius:8px;">
      ${star ? `<circle cx="0" cy="0" r="${Math.max(5, Math.min(14, star.radius * 0.7))}" fill="#fbbf24" />` : ''}
      ${sys.bodies
        .map((b) => {
          const r = Math.min(110, b.orbit.semiMajorAxis * 0.65);
          const x = Math.cos(b.orbit.phaseRad) * r;
          const y = Math.sin(b.orbit.phaseRad) * r;
          const sel = b.id === selectedId;
          return `
            <circle cx="0" cy="0" r="${r}" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="0.7" />
            <circle class="cg-emg-pick" data-id="${escapeHtml(b.id)}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${sel ? 6.5 : 4.5}" fill="${sel ? '#38bdf8' : '#cbd5e1'}" stroke="#0f172a" stroke-width="1" style="cursor:pointer;" />
            <text x="${x.toFixed(1)}" y="${(y + 11).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="6.5">${escapeHtml(b.name.slice(0, 16))}</text>
          `;
        })
        .join('')}
      ${sys.entities
        .map((e) => {
          const x = Math.max(-145, Math.min(145, e.position[0] * 0.8));
          const y = Math.max(-105, Math.min(105, e.position[2] * 0.8));
          const sel = e.id === selectedId;
          return `
            <rect class="cg-emg-pick" data-id="${escapeHtml(e.id)}" x="${(x - 3).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="6" height="6" fill="${sel ? '#f43f5e' : '#38bdf8'}" style="cursor:pointer;" />
            <text x="${x.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="#7dd3fc" font-size="5.5">${escapeHtml(e.name.slice(0, 14))}</text>
          `;
        })
        .join('')}
    </svg>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:11px;color:#94a3b8;">
      <span>Selected: <strong style="color:#e2e8f0;">${escapeHtml(selectedId || 'None')}</strong> · Annotations: ${annotations.length} · Explicit Routes: ${routes.length}</span>
      <span>Renderer-independent fallback; spatial truth preserved</span>
    </div>
  `;
}
