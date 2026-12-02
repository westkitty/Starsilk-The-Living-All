import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM build script without type declarations
import { buildPrecacheLists, renderServiceWorker } from '../scripts/sw/build_service_worker.mjs';
import template from '../scripts/sw/sw-template.js?raw';

describe('Offline service worker generation (R34)', () => {
  const files = [
    'index.html',
    'draxis.html',
    'manifest.webmanifest',
    'assets/main-abc123.js',
    'assets/main-abc123.js.map',
    'assets/main-def456.css',
    'icons/icon-192.png',
    'draxis/registry.json',
    'draxis/registry.schema.json',
    'draxis/validation-report.json',
    'draxis/packages/README.md',
    'draxis/previews/001_magma_pleuron.svg',
    'models/drakken/001_magma_pleuron.glb',
    '.DS_Store',
  ];

  it('precaches the app shell and defers the Drakken archive', () => {
    const { shell, archive } = buildPrecacheLists(files);
    expect(shell[0]).toBe('./');
    expect(shell).toEqual(
      expect.arrayContaining(['./index.html', './draxis.html', './manifest.webmanifest', './assets/main-abc123.js', './assets/main-def456.css', './icons/icon-192.png', './draxis/registry.json']),
    );
    expect(shell.some((u: string) => u.endsWith('.map') || u.includes('validation-report') || u.includes('packages/') || u.includes('.DS_Store'))).toBe(false);
    expect(archive).toEqual(['./draxis/previews/001_magma_pleuron.svg', './models/drakken/001_magma_pleuron.glb']);
  });

  it('renders a versioned worker so every deploy is detected as an update', () => {
    const a = renderServiceWorker(template, { version: 'v1', shell: ['./'], archive: [] });
    const b = renderServiceWorker(template, { version: 'v2', shell: ['./'], archive: [] });
    expect(a).not.toBe(b);
    expect(a).toContain('const VERSION = "v1"');
    expect(a).not.toMatch(/__(VERSION|SHELL|ARCHIVE)__/);
    // Must parse as JavaScript.
    expect(() => new Function(a)).not.toThrow();
  });
});
