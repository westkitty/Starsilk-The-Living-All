export interface ContentAddressedAssetRecord {
  contentHash: string;
  logicalKey: string;
  originalFilename: string;
  byteSize: number;
  format: 'glb' | 'json' | 'bin';
  bytes: Uint8Array;
  mapRefs: Set<string>;
}

/**
 * Computes a deterministic FNV-1a 64-bit hex digest over raw asset bytes
 * synchronously so both browser and Node/Vitest environments produce identical hashes.
 */
export function computeBytesContentHash(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `sha_fnv_${p1}${p2}_${bytes.length}`;
}

/**
 * C06 — Content-Addressed Asset Vault: deduplicates identical asset bytes
 * across maps while keeping distinct assets with the same filename separate,
 * and manages map-scoped temporary Blob URL lifetimes.
 */
export class ContentAddressedAssetVault {
  private records = new Map<string, ContentAddressedAssetRecord>();
  private mapToHashes = new Map<string, Set<string>>();
  private activeBlobUrls = new Map<string, Map<string, string>>(); // mapId -> (contentHash -> blobUrl)

  public putAsset(
    mapId: string,
    logicalKey: string,
    originalFilename: string,
    bytes: Uint8Array,
    format: ContentAddressedAssetRecord['format'] = 'glb',
  ): ContentAddressedAssetRecord {
    const contentHash = computeBytesContentHash(bytes);
    let rec = this.records.get(contentHash);
    if (!rec) {
      rec = {
        contentHash,
        logicalKey,
        originalFilename,
        byteSize: bytes.byteLength,
        format,
        bytes: new Uint8Array(bytes),
        mapRefs: new Set([mapId]),
      };
      this.records.set(contentHash, rec);
    } else {
      rec.mapRefs.add(mapId);
    }

    let hashes = this.mapToHashes.get(mapId);
    if (!hashes) {
      hashes = new Set();
      this.mapToHashes.set(mapId, hashes);
    }
    hashes.add(contentHash);
    return rec;
  }

  public getByHash(contentHash: string): ContentAddressedAssetRecord | undefined {
    return this.records.get(contentHash);
  }

  public listUniqueAssets(): ContentAddressedAssetRecord[] {
    return Array.from(this.records.values());
  }

  public getTotalStoredBytes(): number {
    let total = 0;
    for (const r of this.records.values()) total += r.byteSize;
    return total;
  }

  public acquireBlobUrl(mapId: string, contentHash: string): string | null {
    const rec = this.records.get(contentHash);
    if (!rec) return null;
    let mapUrls = this.activeBlobUrls.get(mapId);
    if (!mapUrls) {
      mapUrls = new Map();
      this.activeBlobUrls.set(mapId, mapUrls);
    }
    const existing = mapUrls.get(contentHash);
    if (existing) return existing;

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const copy = new Uint8Array(rec.bytes.byteLength);
      copy.set(rec.bytes);
      const blob = new Blob([copy.buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      mapUrls.set(contentHash, url);
      return url;
    }
    const synthetic = `blob:cartographer/${mapId}/${contentHash}`;
    mapUrls.set(contentHash, synthetic);
    return synthetic;
  }

  public releaseMapResources(mapId: string): number {
    const mapUrls = this.activeBlobUrls.get(mapId);
    if (!mapUrls) return 0;
    let released = 0;
    for (const url of mapUrls.values()) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && url.startsWith('blob:') && !url.startsWith('blob:cartographer/')) {
        URL.revokeObjectURL(url);
      }
      released += 1;
    }
    this.activeBlobUrls.delete(mapId);
    return released;
  }

  public getActiveBlobCount(mapId?: string): number {
    if (mapId) return this.activeBlobUrls.get(mapId)?.size ?? 0;
    let total = 0;
    for (const m of this.activeBlobUrls.values()) total += m.size;
    return total;
  }
}
