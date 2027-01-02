import { toast } from 'sonner';
import { create } from 'zustand';

/**
 * Workshop / interview timer. Kept in a store (not component state) so it keeps counting while
 * its controls are closed inside the top bar's Collaborate menu.
 */

export const DEFAULT_TIMER_SECONDS = 15 * 60;
export const MIN_TIMER_SECONDS = 60;
export const MAX_TIMER_SECONDS = 300 * 60;

interface WorkshopTimerState {
  duration: number;
  remaining: number;
  running: boolean;
  /** Stops the timer and sets a new duration (clamped to 1–300 minutes). */
  selectDuration: (seconds: number) => void;
  /** Adds (or with a negative value removes) time from what is left. */
  adjust: (seconds: number) => void;
  toggleRunning: () => void;
  reset: () => void;
}

let tickId: number | null = null;

function stopTicking(): void {
  if (tickId !== null) {
    window.clearInterval(tickId);
    tickId = null;
  }
}

export const useWorkshopTimerStore = create<WorkshopTimerState>((set, get) => {
  // Counts down against a wall-clock deadline so throttled background tabs stay accurate.
  function startTicking(): void {
    stopTicking();
    const endsAt = Date.now() + get().remaining * 1000;
    tickId = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      set({ remaining: next });
      if (next === 0) {
        stopTicking();
        set({ running: false });
        toast.info('Workshop / Interview timer finished!');
      }
    }, 250);
  }

  return {
    duration: DEFAULT_TIMER_SECONDS,
    remaining: DEFAULT_TIMER_SECONDS,
    running: false,
    selectDuration: (seconds) => {
      stopTicking();
      const clamped = Math.max(MIN_TIMER_SECONDS, Math.min(MAX_TIMER_SECONDS, seconds));
      set({ running: false, duration: clamped, remaining: clamped });
    },
    adjust: (seconds) => {
      const remaining = Math.max(0, Math.min(MAX_TIMER_SECONDS, get().remaining + seconds));
      set({ remaining });
      if (get().running) startTicking();
    },
    toggleRunning: () => {
      if (get().running) {
        stopTicking();
        set({ running: false });
        return;
      }
      if (get().remaining === 0) return;
      set({ running: true });
      startTicking();
    },
    reset: () => get().selectDuration(get().duration),
  };
});

/** True while the timer runs or has been started and not reset. */
export function isTimerInUse(
  state: Pick<WorkshopTimerState, 'running' | 'remaining' | 'duration'>,
): boolean {
  return state.running || state.remaining !== state.duration;
}
