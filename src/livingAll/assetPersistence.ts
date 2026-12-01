import type { EmbeddedAssetBlob } from './locationTypes';

/**
 * Converts a user-imported .glb File into a portable Base64 payload
 * so custom models survive scene export and browser reload.
 */
export async function encodeGlbFileToBase64(file: File, assetKey: string): Promise<EmbeddedAssetBlob> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return {
    assetKey,
    filename: file.name,
    base64Glb: btoa(binary),
  };
}

export function decodeBase64GlbToBlobUrl(blobMeta: EmbeddedAssetBlob): string {
  const binary = atob(blobMeta.base64Glb);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'model/gltf-binary' });
  return URL.createObjectURL(blob);
}
