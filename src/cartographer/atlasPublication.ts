import type { StarSystemDefinition } from '../worldbuilder/types';
import type { StylusAnnotation } from './measurementAndStylus';
import type { HistoricalSnapshotRecord } from './historicalAtlas';
import { escapeHtml } from './sanitize';

export interface AtlasPublicationInput {
  system: StarSystemDefinition;
  title: string;
  authorNote: string;
  annotations: StylusAnnotation[];
  historicalRecords: HistoricalSnapshotRecord[];
}

/**
 * C09 — Portable Atlas Publications: generates a standalone, offline,
 * read-only HTML Atlas Edition pinned to a specific map revision without
 * distributing an editable authoring workspace.
 */
export function exportStandaloneAtlasHtml(input: AtlasPublicationInput): string {
  const { system, title, authorNote, annotations, historicalRecords } = input;
  const canonBadge = system.isCanon ? 'CANONICAL BASELINE' : 'WORKING / DRAFT EDITION';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Starsilk Portable Atlas</title>
  <style>
    body { margin: 0; padding: 24px; background: #06070a; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.5; }
    .card { max-width: 880px; margin: 0 auto 18px; padding: 18px; border-radius: 10px; background: #0b101b; border: 1px solid #1e293b; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #0c2740; color: #7dd3fc; border: 1px solid #38bdf8; }
    h1, h2 { color: #7dd3fc; margin-top: 0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #1e293b; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${escapeHtml(canonBadge)} · READ-ONLY PUBLICATION</span>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(authorNote)}</p>
    <p style="font-size:12px;color:#94a3b8;">System ID: <code>${escapeHtml(system.id)}</code> · Pinned Revision: <code>${escapeHtml(system.updatedAt)}</code></p>
  </div>

  <div class="card">
    <h2>Legend &amp; Mapped Bodies (${system.bodies.length})</h2>
    <table>
      <thead><tr><th>Name</th><th>Type</th><th>Semi-Major Axis</th><th>Eccentricity</th><th>Provenance</th></tr></thead>
      <tbody>
        ${system.bodies
          .map(
            (b) => `<tr><td>${escapeHtml(b.name)}</td><td>${escapeHtml(b.planetType)}</td><td>${b.orbit.semiMajorAxis}</td><td>${b.orbit.eccentricity}</td><td>${system.isCanon ? 'Confirmed' : 'Draft'}</td></tr>`,
          )
          .join('')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>Viewpoints (${system.bookmarks.length}) &amp; Historical Records (${historicalRecords.length})</h2>
    <ul>
      ${system.bookmarks.map((bm) => `<li><strong>${escapeHtml(bm.name)}</strong> — FOV ${bm.fov}°</li>`).join('')}
      ${historicalRecords.map((h) => `<li><strong>${escapeHtml(h.eraLabel)}</strong>: ${escapeHtml(h.summary)} <em>[${escapeHtml(h.evidenceStatus)}]</em></li>`).join('')}
    </ul>
  </div>

  <div class="card">
    <h2>Annotations (${annotations.length})</h2>
    <ul>
      ${annotations.map((a) => `<li><strong>${escapeHtml(a.title)}</strong> (${escapeHtml(a.inputSource)}): ${escapeHtml(a.note)}</li>`).join('')}
    </ul>
  </div>
</body>
</html>`;
}
