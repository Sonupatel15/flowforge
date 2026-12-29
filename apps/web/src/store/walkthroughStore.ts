import { create } from 'zustand';

/** What the recorder was opened for: a story (steps are recorded) or free-form (the viewport is). */
export interface WalkthroughRecorderRequest {
  storyId: string | null;
}

interface WalkthroughState {
  /** Recorder panel shown (set-up, countdown or recording). */
  recorder: WalkthroughRecorderRequest | null;
  /** True between the start of recording and the save, including while paused. */
  isRecording: boolean;
  /** Id of the recording being played back. */
  playerId: string | null;
  libraryOpen: boolean;
  /** Bumped whenever recordings are added, renamed or removed, so lists reload. */
  revision: number;
  openRecorder: (request: WalkthroughRecorderRequest) => void;
  closeRecorder: () => void;
  setRecording: (isRecording: boolean) => void;
  openPlayer: (id: string) => void;
  closePlayer: () => void;
  setLibraryOpen: (open: boolean) => void;
  bumpRevision: () => void;
}

export const useWalkthroughStore = create<WalkthroughState>((set) => ({
  recorder: null,
  isRecording: false,
  playerId: null,
  libraryOpen: false,
  revision: 0,
  openRecorder: (recorder) => set({ recorder, playerId: null, libraryOpen: false }),
  closeRecorder: () => set({ recorder: null, isRecording: false }),
  setRecording: (isRecording) => set({ isRecording }),
  openPlayer: (playerId) => set({ playerId, libraryOpen: false }),
  closePlayer: () => set({ playerId: null }),
  setLibraryOpen: (libraryOpen) => set({ libraryOpen }),
  bumpRevision: () => set((state) => ({ revision: state.revision + 1 })),
}));
