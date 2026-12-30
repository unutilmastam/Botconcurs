-- BARFF Grand Giveaway: boshlang'ich sxema. Vaqtlar UTC.
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tg_id BIGINT NOT NULL,
  username VARCHAR(64) NULL,
  first_name VARCHAR(128) NULL,
  last_name VARCHAR(128) NULL,
  lang VARCHAR(8) NULL,
  full_name VARCHAR(80) NULL,
  phone VARCHAR(20) NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'new',
  registered_at DATETIME(3) NULL,
  bot_blocked TINYINT(1) NOT NULL DEFAULT 0,
  banned TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_users_tg (tg_id),
  KEY ix_users_phone (phone),
  KEY ix_users_registered (registered_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS counters (
  name VARCHAR(32) PRIMARY KEY,
  value BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO counters (name, value) VALUES ('participant', 0);

CREATE TABLE IF NOT EXISTS participants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  seq BIGINT UNSIGNED NOT NULL,
  code VARCHAR(20) NOT NULL,
  status ENUM('active','suspicious','cancelled') NOT NULL DEFAULT 'active',
  screen_score DECIMAL(6,3) NULL,
  note VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_part_user (user_id),
  UNIQUE KEY uq_part_seq (seq),
  UNIQUE KEY uq_part_code (code),
  KEY ix_part_status (status, created_at),
  CONSTRAINT fk_part_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  participant_id BIGINT UNSIGNED NOT NULL,
  status ENUM('queued','stored','failed') NOT NULL DEFAULT 'queued',
  tmp_path VARCHAR(255) NULL,
  width INT NOT NULL,
  height INT NOT NULL,
  bytes INT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  screen_score DECIMAL(6,3) NULL,
  storage_channel_id VARCHAR(32) NULL,
  telegram_file_id VARCHAR(255) NULL,
  telegram_message_id BIGINT NULL,
  attempts INT NOT NULL DEFAULT 0,
  next_try_at DATETIME(3) NOT NULL,
  last_error VARCHAR(300) NULL,
  user_notified TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  stored_at DATETIME(3) NULL,
  UNIQUE KEY uq_photo_part (participant_id),
  UNIQUE KEY uq_photo_sha (sha256),
  KEY ix_photo_queue (status, next_try_at),
  CONSTRAINT fk_photo_part FOREIGN KEY (participant_id) REFERENCES participants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS photo_rejections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(32) NOT NULL,
  score DECIMAL(6,3) NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_rej_user (user_id, created_at),
  CONSTRAINT fk_rej_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS capture_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_cap_user (user_id, created_at),
  CONSTRAINT fk_cap_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS admin_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(80) NULL,
  action VARCHAR(40) NOT NULL,
  target VARCHAR(64) NULL,
  details TEXT NULL,
  ip VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_logs_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(40) PRIMARY KEY,
  v MEDIUMTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS broadcasts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(80) NULL,
  audience ENUM('participants','registered','all') NOT NULL,
  text TEXT NOT NULL,
  status ENUM('running','done','stopped') NOT NULL DEFAULT 'running',
  total INT NOT NULL DEFAULT 0,
  sent INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0,
  cursor_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
  next_try_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  KEY ix_bc_status (status, next_try_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS draws (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(80) NULL,
  title VARCHAR(120) NOT NULL,
  winners_count INT UNSIGNED NOT NULL,
  pool_size INT UNSIGNED NOT NULL,
  include_suspicious TINYINT(1) NOT NULL DEFAULT 0,
  result JSON NOT NULL,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
