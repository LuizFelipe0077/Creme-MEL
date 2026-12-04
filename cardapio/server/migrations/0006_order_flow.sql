CREATE TABLE IF NOT EXISTS order_reads(orderId TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE, adminUnread INTEGER NOT NULL CHECK(adminUnread IN (0,1)), version INTEGER NOT NULL DEFAULT 1, readVersion INTEGER NOT NULL DEFAULT 0 CHECK(readVersion BETWEEN 0 AND version));
CREATE INDEX IF NOT EXISTS unread_admin_orders ON order_reads(orderId) WHERE adminUnread=1;
-- Pedidos anteriores não tinham registro de leitura. A conversão não gera avisos nem comandas.
INSERT OR IGNORE INTO order_reads(orderId,adminUnread,readVersion) SELECT id,0,1 FROM orders;
INSERT INTO order_history(orderId,status,actor,reason,createdAt) SELECT id,CASE status WHEN 'pronto' THEN 'finalizado' ELSE 'em_preparacao' END,'Sistema','Migração do fluxo de pedidos',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM orders WHERE status IN ('novo','confirmado','pronto');
UPDATE orders SET status=CASE status WHEN 'pronto' THEN 'finalizado' ELSE 'em_preparacao' END WHERE status IN ('novo','confirmado','pronto');
