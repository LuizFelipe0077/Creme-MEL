CREATE INDEX IF NOT EXISTS jobs_created ON print_jobs(createdAt);
CREATE INDEX IF NOT EXISTS audit_target_action ON audit_logs(target,action);
CREATE INDEX IF NOT EXISTS audit_operational_time ON audit_logs(createdAt)
  WHERE action GLOB 'order.*' OR action GLOB 'print.*';

CREATE TRIGGER purge_print_job_dependencies BEFORE DELETE ON print_jobs BEGIN
  DELETE FROM audit_logs WHERE target=OLD.id AND action GLOB 'print.*';
  DELETE FROM print_attempts WHERE jobId=OLD.id;
END;

CREATE TRIGGER purge_order_dependencies BEFORE DELETE ON orders BEGIN
  DELETE FROM audit_logs WHERE target=OLD.id AND action GLOB 'order.*';
  DELETE FROM print_jobs WHERE orderId=OLD.id;
  DELETE FROM order_options WHERE itemId IN (SELECT id FROM order_items WHERE orderId=OLD.id);
  DELETE FROM order_items WHERE orderId=OLD.id;
  DELETE FROM order_history WHERE orderId=OLD.id;
END;
