export const inspect = (v) => { try { return JSON.stringify(v); } catch { return String(v); } };
export const format = (...a) => a.map(x => typeof x === 'string' ? x : inspect(x)).join(' ');
export const promisify = (fn) => (...args) => new Promise((res, rej) => fn(...args, (e, v) => e ? rej(e) : res(v)));
export const inherits = (ctor, superCtor) => { ctor.prototype = Object.create(superCtor.prototype); ctor.prototype.constructor = ctor; };
export default { inspect, format, promisify, inherits };
