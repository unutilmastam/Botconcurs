-- Zavod egasi paneli: alohida hisoblar (SMY Control yaratadi va boshqaradi).
CREATE TABLE IF NOT EXISTS panel_users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  login VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  perms TEXT NOT NULL,
  disabled TINYINT(1) NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_login_at DATETIME(3) NULL,
  last_login_ip VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_panel_login (login)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS panel_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  ip VARCHAR(64) NULL,
  ua VARCHAR(200) NULL,
  KEY ix_ps_user (user_id),
  CONSTRAINT fk_ps_user FOREIGN KEY (user_id) REFERENCES panel_users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
