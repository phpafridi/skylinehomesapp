-- Migration 004 – per-user access and complete audit log
-- Run ONCE on a database created before this version. A fresh install from schema.sql already has it.

SET NAMES utf8mb4;

-- Extra permissions for one user, on top of their role
ALTER TABLE users
  ADD COLUMN allow_perms TEXT NULL,   -- JSON array: permissions this user gets even if the role does not have them
  ADD COLUMN deny_perms TEXT NULL;    -- JSON array: permissions this user does NOT get even if the role has them

-- Every login, logout and action, with who / when / where from / what / result
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  user_name VARCHAR(100) NULL,
  username VARCHAR(60) NULL,
  action VARCHAR(80) NOT NULL,
  result VARCHAR(10) NOT NULL,        -- OK | FAILED | DENIED | ERROR
  message VARCHAR(500) NULL,
  details TEXT NULL,                  -- what was entered (passwords are never stored)
  path VARCHAR(255) NULL,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_time (created_at),
  KEY idx_audit_user (user_id),
  KEY idx_audit_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Finer permissions: give existing roles the new ones that match what they could already do
UPDATE roles SET permissions = REPLACE(permissions, '"acc.authenticate"', '"acc.authenticate","acc.reopen","acc.search"') WHERE permissions LIKE '%"acc.authenticate"%';
UPDATE roles SET permissions = REPLACE(permissions, '"acc.vouchers"', '"acc.vouchers","acc.trash","acc.search"') WHERE permissions LIKE '%"acc.vouchers"%';
UPDATE roles SET permissions = REPLACE(permissions, '"reports.view"', '"reports.view","acc.reports","payments.view","agents.view"') WHERE permissions LIKE '%"reports.view"%';
UPDATE roles SET permissions = REPLACE(permissions, '"files.cancel"', '"files.cancel","refunds.pay"') WHERE permissions LIKE '%"files.cancel"%';
UPDATE roles SET permissions = REPLACE(permissions, '"agents.manage"', '"agents.manage","commission.pay"') WHERE permissions LIKE '%"agents.manage"%';
UPDATE roles SET permissions = REPLACE(permissions, '"users.manage"', '"users.manage","settings.manage","audit.view"') WHERE permissions LIKE '%"users.manage"%';
