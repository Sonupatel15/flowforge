import type { StoryStep } from '@flowforge/shared';
import { create } from 'zustand';

/** A story being built by clicking cards and connections on the canvas. */
export interface StoryRecording {
  storyId: string;
  name: string;
  /** True when the story does not exist yet and is created on Done. */
  isNew: boolean;
  /** Steps the story already had when recording started (kept, never undone). */
  baseSteps: StoryStep[];
  /** Steps added by clicking during this recording. */
  recordedSteps: StoryStep[];
}

export interface StoryExportProgress {
  storyName: string;
  /** Images captured so far (title slide included). */
  done: number;
  total: number;
  cancelRequested: boolean;
}

interface StoryToolsState {
  recording: StoryRecording | null;
  exportProgress: StoryExportProgress | null;
  startRecording: (recording: Omit<StoryRecording, 'recordedSteps'>) => void;
  appendRecordedStep: (step: StoryStep) => void;
  undoRecordedStep: () => void;
  stopRecording: () => void;
  setExportProgress: (progress: StoryExportProgress | null) => void;
  requestExportCancel: () => void;
}

export const useStoryToolsStore = create<StoryToolsState>((set) => ({
  recording: null,
  exportProgress: null,
  startRecording: (recording) => set({ recording: { ...recording, recordedSteps: [] } }),
  appendRecordedStep: (step) =>
    set((state) =>
      state.recording
        ? {
            recording: {
              ...state.recording,
              recordedSteps: [...state.recording.recordedSteps, step],
            },
          }
        : {},
    ),
  undoRecordedStep: () =>
    set((state) =>
      state.recording
        ? {
            recording: {
              ...state.recording,
              recordedSteps: state.recording.recordedSteps.slice(0, -1),
            },
          }
        : {},
    ),
  stopRecording: () => set({ recording: null }),
  setExportProgress: (exportProgress) => set({ exportProgress }),
  requestExportCancel: () =>
    set((state) =>
      state.exportProgress
        ? { exportProgress: { ...state.exportProgress, cancelRequested: true } }
        : {},
    ),
}));
