#!/usr/bin/env node
/**
 * Asset gate (Visual Proposal #10 — Frame Budget Contract).
 *
 * Fast, dependency-free checks over every Drakken GLB in public/models/drakken:
 *  - triangle budget per canonical scale class
 *  - estimated draw calls after load-time merging (materials + articulated pivots)
 *  - unique geometry (no two strains share identical vertex data)
 *  - at least one emissive channel (Starsilk material standard)
 *  - required SOCKET_* nodes for generated (non-Blender) models
 *  - total archive size
 *
 * Usage: node scripts/validate_asset_budgets.mjs [--strict] [--json]
 *   --strict  treat warnings as errors
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL_DIR = path.resolve(__dirname, '../public/models/drakken');
const REGISTRY = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../public/draxis/registry.json'), 'utf8')).entries;

export const TRIANGLE_BUDGETS = [
  { maxMeters: 2000, triangles: 40_000, label: 'small (<2 km)' },
  { maxMeters: 20000, triangles: 70_000, label: 'large (<20 km)' },
  { maxMeters: Infinity, triangles: 90_000, label: 'titan' },
];
/** Hand-authored Blender hero assets are canonical: never decimated, LOD'd at runtime instead. */
export const AUTHORED_HERO_TRIANGLES = 90_000;
/**
 * Known debt: strains that currently share geometry with a sibling. Visual Proposal #6
 * (Anatomy From Lore) regenerates them; once this list is empty the check is a hard error.
 */
export const KNOWN_DUPLICATE_DEBT = new Set(['025_shelfcarver','026_glacierthroat','027_veilcurrent','034_umbrakrael','035_cinderverge','036_singulararch','038_gridsaint','039_spiremolt','040_roadthorn','041_habitarch','042_archivore','053_spinal_loop','054_cradle_exe','055_foldhowl','057_gloryfail']);
export const MAX_ESTIMATED_DRAWS = 40; // 24 pivots + material groups
export const MAX_ARCHIVE_BYTES = 40 * 1024 * 1024;
const MAX_PIVOTS = 24;

export function readGlb(file) {
  const buf = fs.readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOffset = 20 + jsonLen;
  const bin = binOffset + 8 <= buf.length ? buf.subarray(binOffset + 8, binOffset + 8 + buf.readUInt32LE(binOffset)) : Buffer.alloc(0);
  return { json, bin, bytes: buf.length };
}

export function analyzeGlb({ json, bin }) {
  let triangles = 0;
  const hash = crypto.createHash('sha1');
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives) {
      const pos = json.accessors[prim.attributes.POSITION];
      triangles += prim.indices !== undefined ? json.accessors[prim.indices].count / 3 : pos.count / 3;
      const bv = json.bufferViews[pos.bufferView];
      const start = (bv.byteOffset || 0) + (pos.byteOffset || 0);
      hash.update(bin.subarray(start, start + pos.count * 12));
    }
  }
  const nodes = json.nodes || [];
  const meshNodes = nodes.filter((n) => n.mesh !== undefined).length;
  const groupNodes = nodes.filter((n) => n.mesh === undefined && (n.children || []).length > 0).length;
  const materials = (json.materials || []).length;
  const pivots = Math.min(MAX_PIVOTS, meshNodes + groupNodes);
  const emissive = (json.materials || []).some(
    (m) => (m.emissiveFactor && m.emissiveFactor.some((v) => v > 0)) || m.emissiveTexture,
  );
  return {
    triangles: Math.round(triangles),
    meshNodes,
    estimatedDraws: Math.min(meshNodes, pivots + materials),
    geometryHash: hash.digest('hex').slice(0, 16),
    emissive,
    sockets: nodes.filter((n) => /^SOCKET_/.test(n.name || '')).length,
    generator: json.asset?.generator || '',
  };
}

export function triangleBudgetFor(meters) {
  return TRIANGLE_BUDGETS.find((b) => meters < b.maxMeters) ?? TRIANGLE_BUDGETS[TRIANGLE_BUDGETS.length - 1];
}

function main() {
  const strict = process.argv.includes('--strict');
  const asJson = process.argv.includes('--json');
  const errors = [];
  const warnings = [];
  const byHash = new Map();
  let totalBytes = 0;
  const rows = [];

  for (const entry of REGISTRY) {
    const file = path.join(MODEL_DIR, path.basename(entry.glbPath));
    if (!fs.existsSync(file)) {
      errors.push(`${entry.id}: missing ${entry.glbPath}`);
      continue;
    }
    const glb = readGlb(file);
    totalBytes += glb.bytes;
    const a = analyzeGlb(glb);
    const meters = entry.visualContract?.canonicalScaleMeters ?? 1000;
    const isAuthored = /Blend/i.test(a.generator);
    const budget = isAuthored
      ? { triangles: AUTHORED_HERO_TRIANGLES, label: 'authored hero' }
      : triangleBudgetFor(meters);
    rows.push({ id: entry.id, ...a, budget: budget.triangles });

    if (a.triangles > budget.triangles) {
      errors.push(`${entry.id}: ${a.triangles} triangles exceeds ${budget.label} budget ${budget.triangles}`);
    }
    if (a.estimatedDraws > MAX_ESTIMATED_DRAWS) {
      warnings.push(`${entry.id}: ~${a.estimatedDraws} draws after merging (budget ${MAX_ESTIMATED_DRAWS})`);
    }
    if (!a.emissive) warnings.push(`${entry.id}: no emissive channel (material standard)`);
    if (!isAuthored && a.sockets === 0) warnings.push(`${entry.id}: generated model without SOCKET_* nodes`);
    const dup = byHash.get(a.geometryHash);
    if (dup) (KNOWN_DUPLICATE_DEBT.has(entry.id) ? warnings : errors).push(`${entry.id}: identical geometry to ${dup}`);
    else byHash.set(a.geometryHash, entry.id);
  }

  if (totalBytes > MAX_ARCHIVE_BYTES) errors.push(`archive ${totalBytes} bytes exceeds ${MAX_ARCHIVE_BYTES}`);

  if (asJson) console.log(JSON.stringify({ rows, errors, warnings, totalBytes }, null, 2));
  else {
    console.log(`[asset-gate] ${rows.length} models, ${(totalBytes / 1048576).toFixed(2)} MB`);
    warnings.forEach((w) => console.log(`  warn  ${w}`));
    errors.forEach((e) => console.log(`  ERROR ${e}`));
    console.log(`[asset-gate] ${errors.length} errors, ${warnings.length} warnings`);
  }
  const failed = errors.length > 0 || (strict && warnings.length > 0);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
