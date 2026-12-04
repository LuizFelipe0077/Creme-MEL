-- Disable the previous automatic purge mechanism. Existing rows and identifiers stay intact.
DROP TRIGGER IF EXISTS purge_order_dependencies;
CREATE INDEX IF NOT EXISTS orders_table_time ON orders(tableId,createdAt);
CREATE INDEX IF NOT EXISTS jobs_unresolved_order ON print_jobs(orderId) WHERE orderId IS NOT NULL AND status IN ('pending','reserved','sending','reprint_requested','failed','uncertain');
