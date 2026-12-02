/**
 * Offline expedition support (R34): registers the build-generated service worker and
 * exposes the optional full Drakken archive download used by The Threshold settings.
 *
 * The service worker only exists in production builds (`npm run build` → dist/sw.js);
 * in `npm run dev` registration is skipped.
 */

export interface OfflineArchiveStatus {
  supported: boolean;
  active: boolean;
  version?: string;
  cached: number;
  total: number;
}

export interface OfflineArchiveProgress {
  done: number;
  total: number;
  failed: number;
}

const UNSUPPORTED: OfflineArchiveStatus = { supported: false, active: false, cached: 0, total: 0 };

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isOfflineSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof caches !== 'undefined';
}

/**
 * Registers ./sw.js relative to the page (works under the GitHub Pages sub-path).
 * Dispatches `starsilk:offline-update` on window when a new version has been downloaded.
 */
export function registerOfflineSupport(): Promise<ServiceWorkerRegistration | null> {
  if (registrationPromise) return registrationPromise;
  if (!import.meta.env.PROD || !isOfflineSupported()) {
    registrationPromise = Promise.resolve(null);
    return registrationPromise;
  }
  const swUrl = new URL('./sw.js', document.baseURI);
  registrationPromise = navigator.serviceWorker
    .register(swUrl, { scope: './' })
    .then((reg) => {
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            window.dispatchEvent(new CustomEvent('starsilk:offline-update'));
          }
        });
      });
      return reg;
    })
    .catch((err) => {
      console.warn('[offline] service worker registration failed', err);
      return null;
    });
  return registrationPromise;
}

function ask<T>(worker: ServiceWorker, message: unknown, onMessage?: (data: unknown) => boolean | void): Promise<T> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (ev) => {
      const done = onMessage ? onMessage(ev.data) : true;
      if (done !== false) {
        channel.port1.close();
        resolve(ev.data as T);
      }
    };
    worker.postMessage(message, [channel.port2]);
  });
}

async function activeWorker(): Promise<ServiceWorker | null> {
  const reg = await registerOfflineSupport();
  if (!reg) return null;
  return reg.active ?? (await navigator.serviceWorker.ready).active ?? null;
}

export async function getOfflineArchiveStatus(): Promise<OfflineArchiveStatus> {
  if (!isOfflineSupported() || !import.meta.env.PROD) return UNSUPPORTED;
  const worker = await activeWorker();
  if (!worker) return { ...UNSUPPORTED, supported: true };
  const res = await ask<{ version: string; cached: number; total: number }>(worker, { type: 'ARCHIVE_STATUS' });
  return { supported: true, active: true, ...res };
}

/** Downloads every Drakken model and preview into the offline cache (~24 MB). */
export async function downloadOfflineArchive(
  onProgress: (p: OfflineArchiveProgress) => void,
): Promise<OfflineArchiveStatus> {
  const worker = await activeWorker();
  if (!worker) return UNSUPPORTED;
  // Ask the browser not to evict the archive under storage pressure (best-effort).
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* optional */
  }
  const final = await ask<{ type: string; version: string; cached: number; total: number; failed: number }>(
    worker,
    { type: 'PRECACHE_ARCHIVE' },
    (data) => {
      const d = data as { type: string; done?: number; total?: number; failed?: number };
      if (d.type === 'ARCHIVE_PROGRESS') {
        onProgress({ done: d.done ?? 0, total: d.total ?? 0, failed: d.failed ?? 0 });
        return false;
      }
      return true;
    },
  );
  return { supported: true, active: true, version: final.version, cached: final.cached, total: final.total };
}
