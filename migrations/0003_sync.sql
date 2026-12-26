-- Se houver duplicatas, interromper e revisar os IDs e progressos manualmente.
CREATE UNIQUE INDEX books_owner_digest ON books(user_id,file_hash) WHERE file_hash IS NOT NULL;
ALTER TABLE books ADD COLUMN removed_at INTEGER;

-- Só a versão atual de cada chave. A sequência fornece um cursor inclusive para exclusões.
CREATE TABLE sync_heads (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  operation TEXT NOT NULL,
  modified INTEGER NOT NULL,
  UNIQUE(owner,field),
  UNIQUE(owner,operation)
) STRICT;
CREATE INDEX sync_cursor ON sync_heads(owner,revision);

INSERT INTO sync_heads(owner,field,operation,modified)
 SELECT user_id,'b:'||file_hash,lower(hex(randomblob(16))),updated_at FROM books WHERE file_hash IS NOT NULL;
INSERT INTO sync_heads(owner,field,operation,modified)
 SELECT user_id,'p:'||file_hash,lower(hex(randomblob(16))),p.updated_at FROM books b
 JOIN reading_progress p ON p.book_id=b.id WHERE file_hash IS NOT NULL;
INSERT INTO sync_heads(owner,field,operation,modified)
 SELECT user_id,'r:'||name,lower(hex(randomblob(16))),updated_at FROM reading_profiles;
INSERT INTO sync_heads(owner,field,operation,modified)
 SELECT user_id,'s:'||g.key||'.'||v.key,lower(hex(randomblob(16))),updated_at
 FROM preferences,json_each(settings_json) g,json_each(g.value) v WHERE g.type='object';
