-- QuickShip Migration: 0001_baseline
-- Source of Truth: contracts/schema.sql (MySQL 8.4 / UTC)
-- Managed by P3 (Database, Auth, Orders)

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  role ENUM('SENDER','DRIVER','DISPATCHER','ADMIN') NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  id CHAR(36) PRIMARY KEY,
  tracking_code VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  sender_id CHAR(36) NOT NULL,
  current_driver_id CHAR(36) NULL,
  pickup_contact_name VARCHAR(100) NOT NULL,
  pickup_phone VARCHAR(20) NOT NULL,
  pickup_address VARCHAR(500) NOT NULL,
  recipient_name VARCHAR(100) NOT NULL,
  recipient_phone VARCHAR(20) NOT NULL,
  delivery_address VARCHAR(500) NOT NULL,
  weight_gram INT UNSIGNED NOT NULL,
  fee_vnd INT UNSIGNED NOT NULL,
  note VARCHAR(1000) NULL,
  status ENUM('PENDING','ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERED','DELIVERY_FAILED','RETURNED','CANCELLED') NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  FOREIGN KEY(sender_id) REFERENCES users(id),
  FOREIGN KEY(current_driver_id) REFERENCES users(id),
  CHECK(weight_gram BETWEEN 1 AND 30000),
  INDEX idx_sender_created(sender_id, created_at, id),
  INDEX idx_driver_status(current_driver_id, status),
  INDEX idx_status_created(status, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assignments (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  driver_id CHAR(36) NOT NULL,
  assigned_by CHAR(36) NOT NULL,
  assigned_at DATETIME(3) NOT NULL,
  ended_at DATETIME(3) NULL,
  end_reason VARCHAR(100) NULL,
  active_order_id CHAR(36) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN order_id ELSE NULL END) STORED,
  UNIQUE KEY one_active_assignment(active_order_id),
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(driver_id) REFERENCES users(id),
  FOREIGN KEY(assigned_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tracking_events (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  actor_id CHAR(36) NULL,
  event_type VARCHAR(50) NOT NULL,
  order_status VARCHAR(30) NOT NULL,
  public_message VARCHAR(255) NOT NULL,
  internal_note VARCHAR(1000) NULL,
  created_at DATETIME(3) NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(actor_id) REFERENCES users(id),
  INDEX idx_event_timeline(order_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS delivery_proofs (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  uploaded_by CHAR(36) NOT NULL,
  object_key VARCHAR(512) NOT NULL UNIQUE,
  mime_type VARCHAR(50) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(uploaded_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS document_jobs (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL UNIQUE,
  status ENUM('PENDING','PROCESSING','READY','FAILED') NOT NULL,
  payload_json JSON NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME(3) NOT NULL,
  lease_until DATETIME(3) NULL,
  lease_token CHAR(36) NULL,
  object_key VARCHAR(512) NULL,
  sha256 CHAR(64) NULL,
  last_error_code VARCHAR(100) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id),
  INDEX idx_job_claim(status, next_attempt_at, lease_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS incidents (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  reported_by CHAR(36) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('OPEN','RESOLVED') NOT NULL,
  created_at DATETIME(3) NOT NULL,
  resolved_at DATETIME(3) NULL,
  active_order_id CHAR(36) GENERATED ALWAYS AS (CASE WHEN status='OPEN' THEN order_id ELSE NULL END) STORED,
  UNIQUE KEY one_open_incident(active_order_id),
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(reported_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS handovers (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  incident_id CHAR(36) NOT NULL,
  from_driver_id CHAR(36) NOT NULL,
  to_driver_id CHAR(36) NOT NULL,
  created_by CHAR(36) NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  failed_attempts INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('PENDING','CONFIRMED','EXPIRED','LOCKED','CANCELLED') NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  confirmed_at DATETIME(3) NULL,
  active_order_id CHAR(36) GENERATED ALWAYS AS (CASE WHEN status='PENDING' THEN order_id ELSE NULL END) STORED,
  UNIQUE KEY one_pending_handover(active_order_id),
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(incident_id) REFERENCES incidents(id),
  FOREIGN KEY(from_driver_id) REFERENCES users(id),
  FOREIGN KEY(to_driver_id) REFERENCES users(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  CHECK(from_driver_id <> to_driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS idempotency_records (
  scope_hash CHAR(64) PRIMARY KEY,
  actor_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_status SMALLINT UNSIGNED NOT NULL,
  response_body JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  FOREIGN KEY(actor_id) REFERENCES users(id),
  INDEX idx_idempotency_expiry(expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
