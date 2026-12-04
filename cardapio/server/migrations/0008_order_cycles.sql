CREATE TABLE order_cycle_settings(id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL CHECK(mode IN ('DAILY','WEEKLY')), effectiveFrom TEXT NOT NULL, nextMode TEXT CHECK(nextMode IN ('DAILY','WEEKLY')), switchAt TEXT, revision INTEGER NOT NULL DEFAULT 0);
INSERT INTO order_cycle_settings(id,mode,effectiveFrom) VALUES(1,'DAILY','');
ALTER TABLE orders ADD COLUMN displayNumber INTEGER;
ALTER TABLE orders ADD COLUMN periodStart TEXT;
ALTER TABLE orders ADD COLUMN periodType TEXT CHECK(periodType IN ('DAILY','WEEKLY'));
-- The original installation dates from 2026, during the UTC-03 regime in São Paulo.
UPDATE orders SET displayNumber=number,periodStart=strftime('%Y-%m-%dT03:00:00.000Z',createdAt,'-3 hours'),periodType='DAILY';
CREATE UNIQUE INDEX order_period_number ON orders(periodStart,displayNumber);
CREATE TABLE order_counters(periodStart TEXT PRIMARY KEY, lastNumber INTEGER NOT NULL);
INSERT INTO order_counters SELECT periodStart,max(displayNumber) FROM orders WHERE periodStart IS NOT NULL GROUP BY periodStart;
CREATE TABLE order_daily_counts(localDate TEXT PRIMARY KEY, ordersCount INTEGER NOT NULL);
INSERT INTO order_daily_counts SELECT date(createdAt,'-3 hours'),count(*) FROM orders WHERE date(createdAt,'-3 hours') IS NOT NULL GROUP BY date(createdAt,'-3 hours');
CREATE TABLE retired_order_requests(tableId TEXT NOT NULL, requestKey TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(tableId,requestKey));
CREATE INDEX retired_order_requests_expiry ON retired_order_requests(expires);
CREATE TRIGGER purge_order_dependencies BEFORE DELETE ON orders BEGIN
  INSERT OR IGNORE INTO retired_order_requests VALUES(OLD.tableId,OLD.requestKey,unixepoch('now')*1000+86400000);
  DELETE FROM audit_logs WHERE action LIKE 'order.%' AND target=OLD.id;
  DELETE FROM audit_logs WHERE action='print.reprint' AND target IN (SELECT id FROM print_jobs WHERE orderId=OLD.id);
  DELETE FROM print_attempts WHERE jobId IN (SELECT id FROM print_jobs WHERE orderId=OLD.id);
  DELETE FROM print_jobs WHERE orderId=OLD.id;
  DELETE FROM order_options WHERE itemId IN (SELECT id FROM order_items WHERE orderId=OLD.id);
  DELETE FROM order_items WHERE orderId=OLD.id;
  DELETE FROM order_history WHERE orderId=OLD.id;
END;
