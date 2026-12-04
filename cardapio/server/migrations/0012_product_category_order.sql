WITH ranked AS MATERIALIZED (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY category ORDER BY position,name,id) AS position
  FROM products
)
UPDATE products
SET position = (SELECT ranked.position FROM ranked WHERE ranked.id=products.id);
