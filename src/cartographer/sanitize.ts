export const MAX_IMPORT_BYTES = 5_000_000;
export const MAX_IMPORT_ENTITIES = 500;

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function containsScriptLikePayload(input: string): boolean {
  return /<\s*script\b|javascript:/i.test(input);
}

export function sanitizeTextField(input: string, maxLen = 160): string {
  return String(input)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}
