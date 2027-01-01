-- K14: konkurs sovg'alari (rasm bilan). Bot foydalanuvchilarga ko'rsatadi; SMY Control va BARFF admin boshqaradi.
CREATE TABLE IF NOT EXISTS prizes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  image MEDIUMBLOB NOT NULL,
  tg_file_id VARCHAR(200) NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
