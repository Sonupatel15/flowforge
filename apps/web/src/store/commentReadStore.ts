import { create } from 'zustand';

/**
 * When the person last looked at each sheet's comments (kept in this browser), so the Comments
 * button can show how many are new.
 */

const SEEN_KEY = 'flowforge:commentsSeen';

function readSeen(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch (error) {
    // Unreadable or unavailable storage: start fresh (everything counts as seen from now on).
    console.warn('Could not read which comments were seen', error);
    return {};
  }
}

function writeSeen(seen: Record<string, string>): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch (error) {
    // The unread count then resets on the next visit.
    console.warn('Could not save which comments were seen', error);
  }
}

interface CommentReadState {
  /** Sheet id → ISO time the person last opened its comments. */
  seen: Record<string, string>;
  /** Comments posted from this browser in this session (never unread). */
  ownIds: Set<string>;
  /** First visit to a sheet: comments already there count as seen. */
  ensureBoard: (boardId: string) => void;
  markSeen: (boardId: string) => void;
  markOwn: (commentId: string) => void;
}

export const useCommentReadStore = create<CommentReadState>()((set, get) => ({
  seen: readSeen(),
  ownIds: new Set(),
  ensureBoard: (boardId) => {
    if (get().seen[boardId]) return;
    get().markSeen(boardId);
  },
  markSeen: (boardId) => {
    const seen = { ...get().seen, [boardId]: new Date().toISOString() };
    writeSeen(seen);
    set({ seen });
  },
  markOwn: (commentId) => set({ ownIds: new Set([...get().ownIds, commentId]) }),
}));
