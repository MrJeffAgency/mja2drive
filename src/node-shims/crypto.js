export function randomBytes(size) {
  const b = new Uint8Array(size);
  (globalThis.crypto || window.crypto).getRandomValues(b);
  return globalThis.Buffer.from(b);
}
export function createHash() { throw new Error('createHash not available in browser shim'); }
export default { randomBytes, createHash, webcrypto: globalThis.crypto };
