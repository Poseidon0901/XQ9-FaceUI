/**
 * Lightweight, leak-safe publish/subscribe event emitter for the Neon Face Engine.
 * Designed so listener errors or self-unsubscriptions during emit never break
 * the animation loop or skip subsequent listeners.
 */
export class EventEmitter {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
    /** @type {Map<Function, Function>} */
    this._onceWrappers = new Map();
  }

  /**
   * Register an event listener.
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  on(event, callback) {
    if (typeof event !== 'string' || !event.trim()) {
      console.warn('[NeonFace:EventEmitter] Invalid event name:', event);
      return this;
    }
    if (typeof callback !== 'function') {
      console.warn(`[NeonFace:EventEmitter] Listener for "${event}" must be a function.`);
      return this;
    }

    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(callback);
    return this;
  }

  /**
   * Register a one-time event listener.
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  once(event, callback) {
    if (typeof callback !== 'function') {
      console.warn(`[NeonFace:EventEmitter] Listener for "${event}" must be a function.`);
      return this;
    }

    const wrapper = (data) => {
      this.off(event, wrapper);
      this._onceWrappers.delete(callback);
      callback(data);
    };
    this._onceWrappers.set(callback, wrapper);
    return this.on(event, wrapper);
  }

  /**
   * Unregister a previously added listener.
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  off(event, callback) {
    if (typeof event !== 'string' || !event.trim()) {
      return this;
    }
    const set = this._listeners.get(event);
    if (!set) return this;

    set.delete(callback);
    const wrapped = this._onceWrappers.get(callback);
    if (wrapped) {
      set.delete(wrapped);
      this._onceWrappers.delete(callback);
    }

    if (set.size === 0) {
      this._listeners.delete(event);
    }
    return this;
  }

  /**
   * Emit an event synchronously to a snapshot of current listeners.
   * @param {string} event
   * @param {*} [data]
   * @returns {boolean} True if at least one listener was invoked.
   */
  emit(event, data) {
    if (typeof event !== 'string' || !event.trim()) {
      return false;
    }
    const set = this._listeners.get(event);
    if (!set || set.size === 0) {
      return false;
    }

    const snapshot = Array.from(set);
    for (const listener of snapshot) {
      try {
        listener(data);
      } catch (err) {
        console.error(`[NeonFace:EventEmitter] Uncaught error in "${event}" listener:`, err);
      }
    }
    return true;
  }

  /**
   * Remove all listeners for a given event, or all events if omitted.
   * @param {string} [event]
   */
  removeAllListeners(event) {
    if (typeof event === 'string') {
      this._listeners.delete(event);
      return;
    }
    this._listeners.clear();
    this._onceWrappers.clear();
  }

  /**
   * Return the number of registered listeners for an event.
   * @param {string} event
   * @returns {number}
   */
  listenerCount(event) {
    return this._listeners.get(event)?.size ?? 0;
  }
}
