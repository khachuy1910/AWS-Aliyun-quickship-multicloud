/**
 * Canonical JSON Serializer for QuickShip
 * Adheres strictly to docs/05-api-integration.md line 46:
 * - Recursive sorting of object keys
 * - Array order preserved
 * - UTF-8 without whitespace
 * - No undefined / NaN
 */

export function canonicalJsonStringify(obj: unknown): string {
  if (obj === null || obj === undefined) {
    return 'null';
  }
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) {
      throw new TypeError('Cannot serialize non-finite numbers into canonical JSON');
    }
    return obj.toString();
  }
  if (typeof obj === 'boolean' || typeof obj === 'string') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    const elements = obj.map(item => canonicalJsonStringify(item));
    return `[${elements.join(',')}]`;
  }
  if (typeof obj === 'object') {
    const keys = Object.keys(obj as Record<string, unknown>).sort();
    const pairs = keys
      .filter(k => (obj as Record<string, unknown>)[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${canonicalJsonStringify((obj as Record<string, unknown>)[k])}`);
    return `{${pairs.join(',')}}`;
  }
  throw new TypeError(`Cannot serialize type ${typeof obj} into canonical JSON`);
}
