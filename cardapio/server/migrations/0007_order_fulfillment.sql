ALTER TABLE orders ADD COLUMN fulfillmentMode TEXT NOT NULL DEFAULT 'COUNTER_PICKUP' CHECK(fulfillmentMode IN ('COUNTER_PICKUP','TABLE_DELIVERY'));
ALTER TABLE orders ADD COLUMN cancellationReasonPublic TEXT CHECK(length(cancellationReasonPublic)<=180);
ALTER TABLE orders ADD COLUMN cancelledAt TEXT;
ALTER TABLE orders ADD COLUMN finalizedAt TEXT;
UPDATE orders SET cancelledAt=(SELECT createdAt FROM order_history WHERE orderId=orders.id AND status='cancelado' ORDER BY id DESC LIMIT 1) WHERE status='cancelado';
UPDATE orders SET finalizedAt=(SELECT createdAt FROM order_history WHERE orderId=orders.id AND status='finalizado' ORDER BY id DESC LIMIT 1) WHERE status='finalizado';
UPDATE order_reads SET readVersion=1 WHERE version=1 AND readVersion=0 AND orderId IN (SELECT id FROM orders WHERE status='em_preparacao');
