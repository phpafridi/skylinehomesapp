-- 017: links for sending a document (receipt, voucher, file papers) to a customer on WhatsApp.
-- Only a fingerprint (SHA-256) of each link is kept, so the links cannot be read back from the database.
CREATE TABLE IF NOT EXISTS share_links (
  id INT AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  kind VARCHAR(20) NOT NULL,
  ref_id INT NOT NULL,
  label VARCHAR(200) NULL,
  phone VARCHAR(20) NULL,
  created_by VARCHAR(60) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  revoked_by VARCHAR(60) NULL,
  views INT NOT NULL DEFAULT 0,
  last_view_at DATETIME NULL,
  UNIQUE KEY uq_share_token (token_hash),
  KEY idx_share_doc (kind, ref_id),
  KEY idx_share_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
