-- Keep historical order labels while releasing them for new orders after resolution.
ALTER TABLE orders ADD COLUMN labelReserved INTEGER NOT NULL DEFAULT 1 CHECK(labelReserved IN (0,1));
DROP INDEX orders_display_number_unique;
CREATE UNIQUE INDEX orders_display_number_unique ON orders(displayNumber)
  WHERE labelReserved=1 AND displayNumber IS NOT NULL;
CREATE INDEX orders_archive_candidates ON orders(createdAt)
  WHERE labelReserved=1 AND status IN ('finalizado','cancelado');
CREATE INDEX orders_open_number ON orders(number) WHERE status='em_preparacao';

-- A comanda reservada antes de uma troca precisa de nova reserva para iniciar o envio.
ALTER TABLE print_jobs ADD COLUMN authorityGeneration INTEGER;
