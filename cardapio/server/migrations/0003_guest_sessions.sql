CREATE TABLE guest_sessions(id TEXT PRIMARY KEY,tokenHash TEXT NOT NULL UNIQUE,createdAt INTEGER NOT NULL,expires INTEGER NOT NULL,lastOrderAt INTEGER);
CREATE INDEX guest_expiry ON guest_sessions(expires);
ALTER TABLE orders ADD COLUMN guestId TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL;
CREATE INDEX orders_guest_number ON orders(guestId,number DESC);
UPDATE settings SET data=json_insert(data,'$.tableOrderingEnabled',json('true'),'$.guestHistoryHours',4) WHERE id=1;
UPDATE revision SET value=value+1 WHERE id=1;
