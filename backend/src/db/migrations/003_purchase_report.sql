-- Additive only; preserves existing legal ledger data.
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS raw_product_name TEXT;
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS storage_state TEXT;
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS brand TEXT;
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS unit_price_kg NUMERIC(14,2);
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS line_amount NUMERIC(14,2);
ALTER TABLE receipt_items ADD COLUMN IF NOT EXISTS price_status TEXT;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS purchase_reviewed_at TIMESTAMP;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS drive_file_id TEXT;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS report_synced_at TIMESTAMP;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS archive_error TEXT;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS ledger_write_started_at TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_receipt_items_trade_date ON receipt_items (trade_date);

-- Unreadable draft dates remain NULL; confirmation validates a real date.
ALTER TABLE receipt_items ALTER COLUMN trade_date DROP NOT NULL;
