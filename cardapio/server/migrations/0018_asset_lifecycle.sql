-- Only uploads journaled by the application after this migration are eligible.
CREATE TABLE asset_lifecycle (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('uploading','ready','deleting','protected')),
  unreferencedSince INTEGER,
  retryAt INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX asset_lifecycle_candidates ON asset_lifecycle(unreferencedSince,retryAt)
  WHERE unreferencedSince IS NOT NULL;
CREATE INDEX product_images_url ON product_images(url);
CREATE INDEX categories_image_url ON categories(imageUrl);

CREATE VIEW asset_references AS
SELECT url FROM product_images
UNION ALL SELECT imageUrl FROM categories
UNION ALL SELECT key FROM products CROSS JOIN json_each(products.imageFrames,'$.gallery')
UNION ALL SELECT value FROM settings CROSS JOIN json_tree(settings.data) WHERE type='text';

-- Changes and deletion reservations use the same D1 writer transaction.
CREATE VIEW asset_reference_changes AS SELECT NULL AS url, 0 AS attached WHERE 0;
CREATE TRIGGER asset_reference_changed INSTEAD OF INSERT ON asset_reference_changes
WHEN substr(NEW.url,1,11)='/api/media/'
BEGIN
  SELECT RAISE(ABORT,'image_reference_unavailable') WHERE NEW.attached=1 AND (
    NOT EXISTS(SELECT 1 FROM assets WHERE id=substr(NEW.url,12))
    OR EXISTS(SELECT 1 FROM asset_lifecycle WHERE id=substr(NEW.url,12) AND state IN ('uploading','deleting'))
  );
  UPDATE asset_lifecycle
    SET unreferencedSince=CASE NEW.attached WHEN 1 THEN NULL ELSE unixepoch('subsec')*1000 END
    WHERE id=substr(NEW.url,12) AND state='ready'
      AND (NEW.attached=1 OR NOT EXISTS(SELECT 1 FROM asset_references WHERE url=NEW.url));
END;

CREATE TRIGGER product_images_asset_insert AFTER INSERT ON product_images BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT NEW.url AS url) WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER product_images_asset_update AFTER UPDATE OF url ON product_images
WHEN OLD.url IS NOT NEW.url BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT OLD.url AS url) WHERE substr(url,1,11)='/api/media/';
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT NEW.url AS url) WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER product_images_asset_delete AFTER DELETE ON product_images BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT OLD.url AS url) WHERE substr(url,1,11)='/api/media/';
END;

CREATE TRIGGER categories_asset_insert AFTER INSERT ON categories BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT NEW.imageUrl AS url) WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER categories_asset_update AFTER UPDATE OF imageUrl ON categories
WHEN OLD.imageUrl IS NOT NEW.imageUrl BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT OLD.imageUrl AS url) WHERE substr(url,1,11)='/api/media/';
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT NEW.imageUrl AS url) WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER categories_asset_delete AFTER DELETE ON categories BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT OLD.imageUrl AS url) WHERE substr(url,1,11)='/api/media/';
END;

CREATE TRIGGER products_asset_insert AFTER INSERT ON products BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT key AS url FROM json_each(NEW.imageFrames,'$.gallery')) WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER products_asset_update AFTER UPDATE OF imageFrames ON products
WHEN OLD.imageFrames IS NOT NEW.imageFrames BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT key AS url FROM json_each(OLD.imageFrames,'$.gallery')) WHERE substr(url,1,11)='/api/media/'
    EXCEPT SELECT url,0 FROM (SELECT key AS url FROM json_each(NEW.imageFrames,'$.gallery'));
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT key AS url FROM json_each(NEW.imageFrames,'$.gallery')) WHERE substr(url,1,11)='/api/media/'
    EXCEPT SELECT url,1 FROM (SELECT key AS url FROM json_each(OLD.imageFrames,'$.gallery'));
END;
CREATE TRIGGER products_asset_delete AFTER DELETE ON products BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT key AS url FROM json_each(OLD.imageFrames,'$.gallery')) WHERE substr(url,1,11)='/api/media/';
END;

CREATE TRIGGER settings_asset_insert AFTER INSERT ON settings BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT value AS url FROM json_tree(NEW.data) WHERE type='text') WHERE substr(url,1,11)='/api/media/';
END;
CREATE TRIGGER settings_asset_update AFTER UPDATE OF data ON settings
WHEN OLD.data IS NOT NEW.data BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT value AS url FROM json_tree(OLD.data) WHERE type='text') WHERE substr(url,1,11)='/api/media/'
    EXCEPT SELECT url,0 FROM (SELECT value AS url FROM json_tree(NEW.data) WHERE type='text');
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,1 FROM (SELECT value AS url FROM json_tree(NEW.data) WHERE type='text') WHERE substr(url,1,11)='/api/media/'
    EXCEPT SELECT url,1 FROM (SELECT value AS url FROM json_tree(OLD.data) WHERE type='text');
END;
CREATE TRIGGER settings_asset_delete AFTER DELETE ON settings BEGIN
  INSERT INTO asset_reference_changes(url,attached)
    SELECT url,0 FROM (SELECT value AS url FROM json_tree(OLD.data) WHERE type='text') WHERE substr(url,1,11)='/api/media/';
END;
