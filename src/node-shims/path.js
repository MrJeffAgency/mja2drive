export const sep = '/';
export const join = (...a) => a.filter(Boolean).join('/').replace(/\/+/g,'/');
export const resolve = (...a) => join(...a);
export const basename = (p='') => String(p).split('/').pop();
export const dirname = (p='') => String(p).split('/').slice(0,-1).join('/') || '.';
export const extname = (p='') => { const b = basename(p); const i = b.lastIndexOf('.'); return i>0?b.slice(i):''; };
export default { sep, join, resolve, basename, dirname, extname };
