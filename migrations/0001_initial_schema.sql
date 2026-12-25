-- Datas em milissegundos Unix, como Date.now() no leitor.
CREATE TABLE users (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128 AND id NOT GLOB '*[^a-zA-Z0-9_-]*'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (email = trim(email) AND email LIKE '_%@_%'),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

CREATE TABLE books (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128 AND id NOT GLOB '*[^a-zA-Z0-9_-]*'),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  local_id TEXT CHECK (length(trim(local_id)) > 0),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  author TEXT,
  language TEXT,
  format TEXT NOT NULL CHECK (format IN ('pdf','epub')),
  original_filename TEXT NOT NULL CHECK (length(trim(original_filename)) > 0),
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  file_hash TEXT CHECK (length(file_hash) = 64 AND file_hash NOT GLOB '*[^a-f0-9]*'),
  storage_key TEXT CHECK (storage_key = 'users/' || user_id || '/books/' || id || '/original.' || format),
  cover_key TEXT CHECK (cover_key = 'users/' || user_id || '/books/' || id || '/cover.webp'),
  content_key TEXT CHECK (content_key = 'users/' || user_id || '/books/' || id || '/content.json'),
  processing_version INTEGER NOT NULL CHECK (processing_version >= 1),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  UNIQUE (user_id, local_id)
) STRICT;

CREATE INDEX books_user_updated ON books(user_id, updated_at DESC);
CREATE INDEX books_user_hash ON books(user_id, file_hash) WHERE file_hash IS NOT NULL;

CREATE TABLE reading_progress (
  book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  position_json TEXT NOT NULL CHECK (
    json_valid(position_json)
    AND json_type(position_json, '$.position') IS 'integer'
    AND json_extract(position_json, '$.position') >= 0
    AND (json_type(position_json, '$.image') IS NULL OR
      (json_type(position_json, '$.image') = 'integer' AND json_extract(position_json, '$.image') >= 0))
  ),
  progress_percent REAL NOT NULL CHECK (progress_percent BETWEEN 0 AND 100),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
) STRICT;

CREATE TABLE preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL CHECK (json_valid(settings_json) AND json_type(settings_json) = 'object'),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
) STRICT;

CREATE TABLE reading_profiles (
  id TEXT PRIMARY KEY CHECK (length(trim(id)) > 0),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND name = trim(name)),
  settings_json TEXT NOT NULL CHECK (json_valid(settings_json) AND json_type(settings_json) = 'object'),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  UNIQUE (user_id, name)
) STRICT;
