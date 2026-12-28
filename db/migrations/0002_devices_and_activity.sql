-- Signed-in devices ("sign out everywhere") and the per-sheet activity log.

ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;

CREATE TABLE IF NOT EXISTS board_activity (
  id         TEXT PRIMARY KEY,
  board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  -- NULL for open sheets / deleted accounts; actor_name keeps the name shown at the time
  actor_id   TEXT,
  actor_name TEXT NOT NULL DEFAULT '',
  -- created | renamed | edited | shared | role-changed | unshared | left | owner-changed
  action     TEXT NOT NULL,
  -- JSON with action details, e.g. {"added":2,"changed":5,"removed":1} or {"email":"…","role":"edit"}
  detail     TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_board_activity_board ON board_activity(board_id, updated_at);
