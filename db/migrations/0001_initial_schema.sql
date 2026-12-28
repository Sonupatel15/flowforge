-- FlowForge schema, version 1: sheets, accounts and sharing.
-- SQLite dialect (Cloudflare D1 and the local better-sqlite3 file both run it).
-- Never edit a migration that has been applied anywhere; add a new numbered file instead.

CREATE TABLE IF NOT EXISTS boards (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stories     TEXT NOT NULL DEFAULT '[]',
  comments    TEXT NOT NULL DEFAULT '[]',
  -- JSON: sheet settings without their own column (tab colour, folder, drawings, versions…)
  meta        TEXT NOT NULL DEFAULT '{}',
  -- NULL = open sheet (local no-login mode); otherwise only the owner and members can open it
  owner_id    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_boards_owner ON boards(owner_id);

CREATE TABLE IF NOT EXISTS nodes (
  id          TEXT PRIMARY KEY,
  board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  one_liner   TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  inputs      TEXT NOT NULL DEFAULT '[]',
  outputs     TEXT NOT NULL DEFAULT '[]',
  metrics     TEXT NOT NULL DEFAULT '[]',
  outcome     TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL DEFAULT 'custom',
  color       TEXT,
  icon        TEXT NOT NULL DEFAULT 'Circle',
  pos_x       REAL NOT NULL DEFAULT 0,
  pos_y       REAL NOT NULL DEFAULT 0,
  tags        TEXT NOT NULL DEFAULT '[]',
  -- JSON: shape, styling and every other field without its own column
  props       TEXT NOT NULL DEFAULT '{}',
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nodes_board ON nodes(board_id);

CREATE TABLE IF NOT EXISTS edges (
  id          TEXT PRIMARY KEY,
  board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  source      TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  target      TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  label       TEXT NOT NULL DEFAULT '',
  what_flows  TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  outcome     TEXT NOT NULL DEFAULT '',
  type        TEXT NOT NULL DEFAULT 'custom',
  direction   TEXT NOT NULL DEFAULT 'one-way',
  style       TEXT NOT NULL DEFAULT 'solid',
  color       TEXT,
  control_x   REAL,
  control_y   REAL,
  props       TEXT NOT NULL DEFAULT '{}',
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_edges_board ON edges(board_id);

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL DEFAULT '',
  -- PBKDF2-SHA256 hash ("pbkdf2-sha256$iterations$salt$hash"); NULL for Google-only accounts
  password_hash  TEXT,
  google_sub     TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- id = SHA-256 of the cookie token, so a leaked table cannot be replayed as sessions
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Password-reset and email-confirmation links; id = SHA-256 of the emailed token
CREATE TABLE IF NOT EXISTS auth_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, purpose);

-- People a sheet is shared with, by email, so someone can be invited before they sign up
CREATE TABLE IF NOT EXISTS board_members (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  email    TEXT NOT NULL,
  role     TEXT NOT NULL,
  added_by TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL,
  PRIMARY KEY (board_id, email)
);
CREATE INDEX IF NOT EXISTS idx_board_members_email ON board_members(email);
