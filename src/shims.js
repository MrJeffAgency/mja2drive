import { Buffer } from "buffer";

if (!globalThis.Buffer) globalThis.Buffer = Buffer;
if (!globalThis.global) globalThis.global = globalThis;
if (!globalThis.process) globalThis.process = { env: { DEBUG: undefined }, version: "", browser: true, nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)) };

export { Buffer };
