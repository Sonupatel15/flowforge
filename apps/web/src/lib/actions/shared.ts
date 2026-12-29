/** Small helpers shared by the action modules. */
export const LAYOUT_ANIMATION_MS = 500;
export const LANE_COLORS = ['#64748b', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444'];

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}
