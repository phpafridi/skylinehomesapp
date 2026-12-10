-- 005: login protection (lockout, session revoke) and departments on GLs

-- every sign-in attempt, used to block brute-force by username and by IP
CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ip VARCHAR(64) NOT NULL,
  username VARCHAR(60) NOT NULL,
  ok TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_la_ip (ip, created_at),
  INDEX idx_la_user (username, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- locked_until: set after too many wrong passwords; session_ver: raising it signs the user out everywhere
ALTER TABLE users ADD COLUMN locked_until DATETIME NULL;
ALTER TABLE users ADD COLUMN session_ver INT NOT NULL DEFAULT 1;

-- departments: can be renamed and switched off; a GL can have a default department
ALTER TABLE fin_dept ADD COLUMN active TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE fin_gl ADD COLUMN dept_code INT NULL;
