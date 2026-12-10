CREATE TABLE IF NOT EXISTS lupon_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  barangay_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  schedule VARCHAR(160) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lupon_members_id_barangay (id, barangay_id),
  KEY ix_lupon_members_barangay (barangay_id),
  CONSTRAINT fk_lupon_members_barangay FOREIGN KEY (barangay_id) REFERENCES barangays (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE blotters
  ADD COLUMN lupon_member_id BIGINT UNSIGNED NULL,
  ADD CONSTRAINT fk_blotters_lupon_member FOREIGN KEY (lupon_member_id, barangay_id) REFERENCES lupon_members (id, barangay_id);
