WITH ranked AS MATERIALIZED (
  SELECT number,
         (coalesce(displayNumber, number) - 1) % 99 + 1 AS label,
         row_number() OVER (
           PARTITION BY (coalesce(displayNumber, number) - 1) % 99 + 1
           ORDER BY number
         ) AS occurrence
  FROM orders
),
assigned AS MATERIALIZED (
  SELECT number, label FROM ranked WHERE occurrence = 1
  UNION ALL
  SELECT number, 99 + row_number() OVER (ORDER BY number)
  FROM ranked WHERE occurrence > 1
)
UPDATE orders
SET displayNumber = (SELECT label FROM assigned WHERE assigned.number = orders.number);

CREATE UNIQUE INDEX orders_display_number_unique ON orders(displayNumber)
  WHERE displayNumber IS NOT NULL;
