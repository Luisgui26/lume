-- Os timestamps originais continuam em milissegundos. Better Auth usa datas ISO no SQLite.
ALTER TABLE users ADD COLUMN emailVerified INTEGER NOT NULL DEFAULT 0 CHECK (emailVerified IN (0,1));
ALTER TABLE users ADD COLUMN image TEXT;
ALTER TABLE users ADD COLUMN auth_created TEXT;
ALTER TABLE users ADD COLUMN auth_updated TEXT;
UPDATE users SET auth_created = strftime('%Y-%m-%dT%H:%M:%fZ',created_at/1000.0,'unixepoch'),
                 auth_updated = strftime('%Y-%m-%dT%H:%M:%fZ',updated_at/1000.0,'unixepoch');

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  ipAddress TEXT,
  userAgent TEXT
) STRICT;
CREATE INDEX session_user ON session(userId);
CREATE INDEX session_expiry ON session(expiresAt);

CREATE TABLE account (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL CHECK (providerId = 'google'),
  accessToken TEXT CHECK (accessToken IS NULL),
  refreshToken TEXT CHECK (refreshToken IS NULL),
  idToken TEXT CHECK (idToken IS NULL),
  accessTokenExpiresAt TEXT,
  refreshTokenExpiresAt TEXT,
  scope TEXT,
  password TEXT CHECK (password IS NULL),
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE (providerId, accountId),
  UNIQUE (userId, providerId)
) STRICT;

CREATE TABLE verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
) STRICT;
CREATE INDEX verification_identifier ON verification(identifier);
CREATE INDEX verification_expiry ON verification(expiresAt);

CREATE TABLE rateLimit (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  lastRequest INTEGER NOT NULL
) STRICT;
CREATE INDEX rate_expiry ON rateLimit(lastRequest);
