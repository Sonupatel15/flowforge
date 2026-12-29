import { PanOnScrollMode } from '@xyflow/react';
import { create } from 'zustand';

/**
 * Per-browser canvas input preferences. `wheelMode` picks how the mouse wheel / trackpad moves
 * the canvas: `mouse` zooms with the wheel, `trackpad` pans with two-finger scroll and zooms with
 * pinch (or Ctrl + wheel), `auto` keeps React Flow's default behaviour.
 */

export const WHEEL_MODES = ['auto', 'trackpad', 'mouse'] as const;
export type WheelMode = (typeof WHEEL_MODES)[number];

export const WHEEL_MODE_KEY = 'flowforge:wheelMode';

/** A stored value as a wheel mode; anything unknown falls back to `auto`. */
export function parseWheelMode(value: unknown): WheelMode {
  return WHEEL_MODES.find((mode) => mode === value) ?? 'auto';
}

/** The React Flow props that implement a wheel mode. */
export interface WheelModeFlowProps {
  zoomOnScroll: boolean;
  zoomOnPinch: boolean;
  panOnScroll: boolean;
  panOnScrollMode: PanOnScrollMode;
}

export function wheelModeFlowProps(mode: WheelMode): WheelModeFlowProps {
  if (mode === 'trackpad') {
    return {
      zoomOnScroll: false,
      zoomOnPinch: true,
      panOnScroll: true,
      panOnScrollMode: PanOnScrollMode.Free,
    };
  }
  // `mouse` and `auto` both zoom with the wheel and pan by dragging (React Flow's defaults).
  return {
    zoomOnScroll: true,
    zoomOnPinch: true,
    panOnScroll: false,
    panOnScrollMode: PanOnScrollMode.Free,
  };
}

function readWheelMode(): WheelMode {
  if (typeof localStorage === 'undefined') {
    return 'auto';
  }
  try {
    return parseWheelMode(localStorage.getItem(WHEEL_MODE_KEY));
  } catch (error) {
    // Storage can be unavailable (private mode, sandboxed frames, tests): use the default.
    console.warn('Could not read the wheel mode preference', error);
    return 'auto';
  }
}

interface CanvasPrefsState {
  wheelMode: WheelMode;
  setWheelMode: (mode: WheelMode) => void;
}

export const useCanvasPrefsStore = create<CanvasPrefsState>()((set) => ({
  wheelMode: readWheelMode(),
  setWheelMode: (wheelMode) => {
    try {
      localStorage.setItem(WHEEL_MODE_KEY, wheelMode);
    } catch (error) {
      // The choice then lasts for this session only.
      console.warn('Could not save the wheel mode preference', error);
    }
    set({ wheelMode });
  },
}));
