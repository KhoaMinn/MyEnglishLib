// ==========================================================================
// MYENGLISHLIB - CENTRALIZED EVENT BUS
// Provides pub/sub messaging with event constants, decoupled communications,
// and auto-bridging to window CustomEvents for backward compatibility.
// ==========================================================================

export const EVENTS = {
  AUTH_STATE_CHANGED: 'auth-state-changed',
  TEST_COMPLETED: 'test-completed',
  STUDY_TIME_TICK: 'study-time-tick',
  LEADERBOARD_SYNCED: 'leaderboard-synced',
  THEME_CHANGED: 'myenglishlib-theme-changed',
  DATA_LOAD_ERROR: 'data-load-error',
  WORD_PROGRESS_UPDATED: 'word_progress_updated',
  STAGES_UPDATED: 'stages_updated',
  CHECKPOINT_FINISHED: 'checkpoint_finished'
};

class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  /**
   * Subscribe to an event.
   * @param {string} event - Event name
   * @param {Function} callback - Handler function receives event detail/payload
   * @returns {Function} Unsubscribe function
   */
  on(event, callback) {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  /**
   * Subscribe to an event once.
   * @param {string} event
   * @param {Function} callback
   * @returns {Function} Unsubscribe function
   */
  once(event, callback) {
    const unsubscribe = this.on(event, (data) => {
      unsubscribe();
      callback(data);
    });
    return unsubscribe;
  }

  /**
   * Unsubscribe from an event.
   * @param {string} event
   * @param {Function} callback
   */
  off(event, callback) {
    if (this._listeners.has(event)) {
      this._listeners.get(event).delete(callback);
    }
  }

  /**
   * Emit an event to all subscribers and dispatch to window for backward compatibility.
   * @param {string} event
   * @param {any} data
   */
  emit(event, data = {}) {
    if (this._listeners.has(event)) {
      this._listeners.get(event).forEach(fn => {
        try {
          fn(data);
        } catch (err) {
          console.error(`[EventBus] Error in handler for event "${event}":`, err);
        }
      });
    }

    // Bridge to window CustomEvent so existing DOM listeners remain intact
    try {
      window.dispatchEvent(new CustomEvent(event, { detail: data }));
    } catch (e) {}
  }
}

export const eventBus = new EventBus();
