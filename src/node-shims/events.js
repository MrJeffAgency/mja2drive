export class EventEmitter {
  constructor(){ this._e = {}; }
  on(ev, fn){ (this._e[ev]||(this._e[ev]=[])).push(fn); return this; }
  off(ev, fn){ const a=this._e[ev]; if(a) this._e[ev]=a.filter(f=>f!==fn); return this; }
  removeListener(ev, fn){ return this.off(ev, fn); }
  addListener(ev, fn){ return this.on(ev, fn); }
  once(ev, fn){ const w=(...a)=>{ this.off(ev,w); fn(...a); }; w._orig=fn; return this.on(ev,w); }
  emit(ev, ...args){ const a=this._e[ev]||[]; for(const fn of [...a]) fn(...args); return a.length>0; }
  removeAllListeners(ev){ if(ev) delete this._e[ev]; else this._e={}; return this; }
  listenerCount(ev){ return (this._e[ev]||[]).length; }
  listeners(ev){ return [...(this._e[ev]||[])]; }
  setMaxListeners(){ return this; }
}
export default EventEmitter;
