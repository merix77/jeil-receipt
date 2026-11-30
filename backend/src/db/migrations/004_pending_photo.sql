-- Preserve pending purchase photos across Render restarts; clear after verified Drive archive.
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS pending_image BYTEA;
