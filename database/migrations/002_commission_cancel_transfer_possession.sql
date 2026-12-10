-- Migration 002 – agents & commission, cancel / refund, transfer, possession
-- Run ONCE on a database that was created with the first version of schema.sql.
-- (A fresh install from the new schema.sql already has all of this – do not run it then.)

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS agents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type ENUM('COMPANY','EXECUTIVE') NOT NULL,     -- marketing company or sales executive
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NULL,
  cnic VARCHAR(20) NULL,
  default_pct DECIMAL(5,2) NOT NULL DEFAULT 0,   -- suggested % on new bookings
  gsl_code INT NULL UNIQUE,                      -- account under COMMISSION PAYABLE (3004000)
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE bookings
  MODIFY status ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN company_id INT NULL,
  ADD COLUMN company_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN executive_id INT NULL,
  ADD COLUMN executive_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN commission_posted TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN cancelled_at DATETIME NULL,
  ADD COLUMN cancel_reason VARCHAR(500) NULL,
  ADD COLUMN cancel_paid DECIMAL(14,2) NOT NULL DEFAULT 0,       -- plan money received when cancelled
  ADD COLUMN cancel_deduction DECIMAL(14,2) NOT NULL DEFAULT 0,  -- kept by the society
  ADD COLUMN refund_due DECIMAL(14,2) NOT NULL DEFAULT 0,        -- cancel_paid − cancel_deduction
  ADD COLUMN cancelled_by_name VARCHAR(100) NULL,
  ADD COLUMN possession_stage ENUM('NONE','LETTER_ISSUED','HANDED_OVER') NOT NULL DEFAULT 'NONE',
  ADD COLUMN possession_letter_date DATE NULL,
  ADD COLUMN possession_handover_date DATE NULL,
  ADD COLUMN possession_notes VARCHAR(500) NULL;

ALTER TABLE payments ADD COLUMN is_transfer_fee TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN received_from VARCHAR(100) NULL;

CREATE TABLE IF NOT EXISTS commissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  agent_id INT NOT NULL,
  pct DECIMAL(5,2) NOT NULL,
  base DECIMAL(14,2) NOT NULL,                  -- net plot price the % is applied to
  amount DECIMAL(14,2) NOT NULL,
  earned_at DATE NOT NULL,
  voucher_id INT NULL,
  reversed TINYINT(1) NOT NULL DEFAULT 0,
  reversed_at DATE NULL,
  reverse_voucher_id INT NULL,
  KEY idx_comm_agent (agent_id),
  KEY idx_comm_booking (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS commission_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  agent_id INT NOT NULL,
  date DATE NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  mode ENUM('CASH','CHEQUE','PAY_ORDER','BANK_DRAFT','BANK_TRANSFER') NOT NULL,
  bank_gsl_code INT NULL,
  instrument_no VARCHAR(60) NULL,
  notes VARCHAR(255) NULL,
  voucher_id INT NULL,
  paid_by_name VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cp_agent (agent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS refunds (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  date DATE NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  mode ENUM('CASH','CHEQUE','PAY_ORDER','BANK_DRAFT','BANK_TRANSFER') NOT NULL,
  bank_gsl_code INT NULL,
  instrument_no VARCHAR(60) NULL,
  notes VARCHAR(255) NULL,
  voucher_id INT NULL,
  paid_by_name VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ref_booking (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS booking_transfers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  from_customer_id INT NOT NULL,
  to_customer_id INT NOT NULL,
  date DATE NOT NULL,
  balance_moved DECIMAL(14,2) NOT NULL DEFAULT 0,  -- amount still owed, moved from seller to buyer
  paid_till_date DECIMAL(14,2) NOT NULL DEFAULT 0,
  fee DECIMAL(14,2) NOT NULL DEFAULT 0,
  fee_paid_by ENUM('SELLER','BUYER') NOT NULL DEFAULT 'BUYER',
  fee_payment_id INT NULL,
  voucher_id INT NULL,
  notes VARCHAR(500) NULL,
  done_by_name VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tr_booking (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- New accounts
INSERT IGNORE INTO fin_gl (ma_id, GL_name, rang_start, rang_end) VALUES (3, 'COMMISSION PAYABLE', 3004000, 3004999);
INSERT IGNORE INTO fin_gsl (GL_id, GSL_code, GSL_name, Description)
  SELECT GL_id, 5002004, 'Cancellation Deduction Income', 'Amount kept on cancelled files' FROM fin_gl WHERE rang_start = 5002000;
INSERT IGNORE INTO fin_gsl (GL_id, GSL_code, GSL_name, Description)
  SELECT GL_id, 6003003, 'Commission – Sales Executives', 'Commission to sales executives' FROM fin_gl WHERE rang_start = 6003000;
UPDATE fin_gsl SET GSL_name = 'Commission – Marketing Companies', Description = 'Commission to marketing companies' WHERE GSL_code = 6003002;

-- New permissions for existing roles
UPDATE roles SET permissions = REPLACE(permissions, '"bookings.approve"', '"bookings.approve","files.cancel","files.transfer","possession.manage","agents.manage"') WHERE name = 'Manager';
