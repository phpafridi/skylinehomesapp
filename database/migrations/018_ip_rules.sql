-- 018: block or always-allow single IP addresses.
-- BLOCK + LOGIN = may not sign in or open shared links (automatic after too many wrong passwords).
-- BLOCK + ALL   = may not use the app at all (set by the Super Admin).
-- ALLOW         = never blocked automatically (e.g. the office internet connection).
CREATE TABLE IF NOT EXISTS ip_rules (
  ip VARCHAR(64) NOT NULL PRIMARY KEY,
  action ENUM('BLOCK','ALLOW') NOT NULL DEFAULT 'BLOCK',
  scope ENUM('LOGIN','ALL') NOT NULL DEFAULT 'LOGIN',
  until DATETIME NULL,
  reason VARCHAR(255) NULL,
  auto TINYINT(1) NOT NULL DEFAULT 0,
  blocks_count INT NOT NULL DEFAULT 0,
  last_blocked_at DATETIME NULL,
  created_by VARCHAR(60) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_ip_rules_until (action, until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
