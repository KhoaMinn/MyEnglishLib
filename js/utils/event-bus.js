// ==========================================================================
// MYENGLISHLIB - CENTRALIZED EVENT BUS
// Provides pub/sub messaging with event constants and decoupled communications.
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
  CHECKPOINT_FINISHED: 'checkpoint_finished',
  DAILY_GOAL_REACHED: 'daily_goal_reached'
};

class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  /**
   * Subscribe to an event.
   * @param {string} event - Event name
   * @param {Function} callback - Handler function receives event detail/payload
   */
  on(event, callback) {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event).add(callback);
  }

  /**
   * Emit an event to all subscribers.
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
  }
}

export const eventBus = new EventBus();
