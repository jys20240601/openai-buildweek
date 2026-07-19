export function clientId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint32Array(4);
  globalThis.crypto?.getRandomValues?.(bytes);
  return `c-${Date.now().toString(36)}-${Array.from(bytes, (value) => value.toString(36)).join("") || Math.random().toString(36).slice(2)}`;
}

console.assert(clientId().length > 12, "client id generation failed");
