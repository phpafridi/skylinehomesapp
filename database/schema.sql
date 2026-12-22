-- Skyline Homes – Housing Society + Accounts
-- MySQL 8 / MariaDB 10.4+   Import this file once into an empty database (phpMyAdmin → Import).

SET NAMES utf8mb4;

-- ─────────────── Users & roles ───────────────
CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  permissions TEXT NOT NULL,              -- JSON array of permission keys
  is_system TINYINT(1) NOT NULL DEFAULT 0, -- Super Admin: cannot be edited
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  username VARCHAR(60) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(100) NOT NULL,
  role_id INT NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_name VARCHAR(100) NULL,
  action VARCHAR(60) NOT NULL,
  message VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_activity_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS counters (
  `key` VARCHAR(60) PRIMARY KEY,
  value INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────── Society ───────────────
CREATE TABLE IF NOT EXISTS projects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  reg_prefix VARCHAR(30) NOT NULL DEFAULT 'SLH/A/',
  city VARCHAR(80) NULL,
  address VARCHAR(255) NULL,
  phone VARCHAR(60) NULL,
  total_area_kanal DECIMAL(12,2) NOT NULL,
  total_plots INT NOT NULL,
  possession_pct DECIMAL(5,2) NOT NULL DEFAULT 15.20,
  application_text TEXT NULL,
  oath_text TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS blocks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  phase VARCHAR(30) NOT NULL,
  name VARCHAR(60) NOT NULL,
  UNIQUE KEY uq_block (project_id, phase, name),
  CONSTRAINT fk_blocks_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS plot_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(40) NOT NULL,                 -- "5 Marla"
  size_marla DECIMAL(8,2) NOT NULL,
  base_price DECIMAL(14,2) NOT NULL,
  development_charges DECIMAL(14,2) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_cat (project_id, name),
  CONSTRAINT fk_cat_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS plot_features (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(40) NOT NULL,                 -- Standard, Corner, Boulevard, Park face
  charge_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_feat (project_id, name),
  CONSTRAINT fk_feat_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS plots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  block_id INT NOT NULL,
  category_id INT NOT NULL,
  feature_id INT NULL,
  plot_no VARCHAR(20) NOT NULL,
  street VARCHAR(30) NULL,
  type ENUM('RESIDENTIAL','COMMERCIAL') NOT NULL DEFAULT 'RESIDENTIAL',
  status ENUM('AVAILABLE','BOOKED','SOLD','BLOCKED') NOT NULL DEFAULT 'AVAILABLE',
  UNIQUE KEY uq_plot (block_id, plot_no),
  KEY idx_plot_status (project_id, status),
  CONSTRAINT fk_plot_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_plot_block FOREIGN KEY (block_id) REFERENCES blocks(id),
  CONSTRAINT fk_plot_cat FOREIGN KEY (category_id) REFERENCES plot_categories(id),
  CONSTRAINT fk_plot_feat FOREIGN KEY (feature_id) REFERENCES plot_features(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  father_name VARCHAR(100) NULL,
  cnic VARCHAR(20) NOT NULL UNIQUE,
  gender VARCHAR(10) NULL,
  age INT NULL,
  phone1 VARCHAR(30) NULL,
  phone2 VARCHAR(30) NULL,
  address VARCHAR(255) NULL,
  address2 VARCHAR(255) NULL,
  kin_name VARCHAR(100) NULL,
  kin_father VARCHAR(100) NULL,
  kin_cnic VARCHAR(20) NULL,
  kin_relation VARCHAR(30) NULL,
  kin_phone VARCHAR(30) NULL,
  gsl_code INT NULL UNIQUE,                  -- ledger account in fin_gsl, made when a booking is approved
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reg_no VARCHAR(40) NOT NULL UNIQUE,
  project_id INT NOT NULL,
  plot_id INT NOT NULL,
  customer_id INT NOT NULL,
  status ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  plot_price DECIMAL(14,2) NOT NULL,
  feature_charge DECIMAL(14,2) NOT NULL DEFAULT 0,
  discount DECIMAL(14,2) NOT NULL DEFAULT 0,
  development_charges DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_price DECIMAL(14,2) NOT NULL,
  registration_fee DECIMAL(14,2) NOT NULL DEFAULT 0,
  duration_months INT NOT NULL,
  start_date DATE NOT NULL,
  down_payment DECIMAL(14,2) NOT NULL,
  installment_amount DECIMAL(14,2) NOT NULL,
  half_yearly_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  possession_fee DECIMAL(14,2) NOT NULL DEFAULT 0,
  notes VARCHAR(500) NULL,
  created_by_name VARCHAR(100) NULL,
  approved_by_name VARCHAR(100) NULL,
  approved_at DATETIME NULL,
  decision_note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_booking_status (status),
  CONSTRAINT fk_booking_project FOREIGN KEY (project_id) REFERENCES projects(id),
  CONSTRAINT fk_booking_plot FOREIGN KEY (plot_id) REFERENCES plots(id),
  CONSTRAINT fk_booking_customer FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS installments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  seq INT NOT NULL,
  kind ENUM('DOWN_PAYMENT','INSTALLMENT','HALF_YEARLY','POSSESSION') NOT NULL,
  description VARCHAR(100) NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  paid_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  KEY idx_inst_booking (booking_id, seq),
  KEY idx_inst_due (due_date),
  CONSTRAINT fk_inst_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  receipt_no INT NOT NULL UNIQUE,
  booking_id INT NOT NULL,
  date DATE NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  mode ENUM('CASH','CHEQUE','PAY_ORDER','BANK_DRAFT','BANK_TRANSFER') NOT NULL,
  bank_gsl_code INT NULL,                    -- bank account the money went into (non-cash)
  drawn_bank VARCHAR(100) NULL,
  instrument_no VARCHAR(60) NULL,
  on_account VARCHAR(200) NOT NULL,
  is_registration_fee TINYINT(1) NOT NULL DEFAULT 0,
  received_by_name VARCHAR(100) NULL,
  voucher_id INT NULL,                       -- fin_vch_mas.mas_vch_id
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_pay_date (date),
  CONSTRAINT fk_pay_booking FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────── Accounts (same structure as the PHP accounting app) ───────────────
CREATE TABLE IF NOT EXISTS fin_mainaccounts (
  ma_id INT AUTO_INCREMENT PRIMARY KEY,
  main_account VARCHAR(45) NOT NULL,
  nature VARCHAR(12) NOT NULL,               -- ASSET | LIABILITY | REVENUE | EXPENSE
  rang_start INT NOT NULL,
  rang_end INT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_gl (
  GL_id INT AUTO_INCREMENT PRIMARY KEY,
  ma_id INT NOT NULL,
  GL_name VARCHAR(60) NOT NULL,
  rang_start INT NOT NULL UNIQUE,
  rang_end INT NOT NULL,
  `user` VARCHAR(50) NULL,
  `datetime` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_gl_main FOREIGN KEY (ma_id) REFERENCES fin_mainaccounts(ma_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_gsl (
  GSL_ID INT AUTO_INCREMENT PRIMARY KEY,
  GL_id INT NOT NULL,
  GSL_code INT NOT NULL UNIQUE,
  GSL_name VARCHAR(100) NOT NULL,
  Description VARCHAR(255) NULL,
  gsl_user VARCHAR(50) NULL,
  gsl_datetime DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_gsl_gl FOREIGN KEY (GL_id) REFERENCES fin_gl(GL_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_dept (
  Code INT PRIMARY KEY,
  Department VARCHAR(50) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A_T: NULL = Pending, 'Forward' = waiting for authentication, 'Yes' = authenticated,
--      'Cancel' = sent back by authenticator, 'Trashed' = deleted, 'Reopened'
CREATE TABLE IF NOT EXISTS fin_vch_mas (
  mas_vch_id INT AUTO_INCREMENT PRIMARY KEY,
  vchr_type VARCHAR(5) NOT NULL,             -- CPV CRV BPV BRV JV
  RefNo VARCHAR(50) NOT NULL,                -- e.g. 15CPV2612
  VoucherDate DATE NOT NULL,
  Payee VARCHAR(150) NULL,
  BookNo VARCHAR(50) NULL,
  UserName VARCHAR(50) NULL,
  A_T VARCHAR(25) NULL,
  Authenticate VARCHAR(50) NULL,
  Source VARCHAR(20) NOT NULL DEFAULT 'MANUAL', -- MANUAL | BOOKING | PAYMENT
  submiton DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  complete_submition DATETIME NULL,
  KEY idx_vch_at (A_T),
  KEY idx_vch_date (VoucherDate)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_vch_chld (
  chld_vch_id INT AUTO_INCREMENT PRIMARY KEY,
  mas_vch_id INT NOT NULL,
  GSL_code INT NOT NULL,
  RefNo VARCHAR(50) NULL,
  Department INT NULL,
  GSL VARCHAR(100) NULL,                     -- account name at time of entry
  Description VARCHAR(510) NULL,
  Debit DECIMAL(14,2) NOT NULL DEFAULT 0,
  Credit DECIMAL(14,2) NOT NULL DEFAULT 0,
  payee VARCHAR(150) NULL,
  pair_id INT NULL,                          -- an item and its automatic cash/bank line share this
  `user` VARCHAR(50) NULL,
  submittime DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_chld_gsl (GSL_code),
  KEY idx_chld_mas (mas_vch_id),
  CONSTRAINT fk_chld_mas FOREIGN KEY (mas_vch_id) REFERENCES fin_vch_mas(mas_vch_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_vch_mas_edit (     -- snapshot taken when a voucher is reopened
  request_id INT AUTO_INCREMENT PRIMARY KEY,
  mas_vch_id INT NOT NULL,
  request_reason TEXT NOT NULL,
  who_requested VARCHAR(50) NOT NULL,
  request_DD DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  snapshot LONGTEXT NOT NULL                 -- JSON: voucher + lines before reopening
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_vch_deleted_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  mas_vch_id INT NOT NULL,
  RefNo VARCHAR(50) NULL,
  vchr_type VARCHAR(5) NULL,
  action VARCHAR(40) NOT NULL,               -- Trashed | Line deleted
  details TEXT NOT NULL,
  by_user VARCHAR(50) NOT NULL,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fin_vch_error_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  mas_vch_id INT NOT NULL,
  expected_type VARCHAR(5) NULL,
  actual_type VARCHAR(5) NULL,
  error_msg TEXT NOT NULL,
  detected_by VARCHAR(50) NOT NULL,
  detected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved TINYINT(1) NOT NULL DEFAULT 0,
  resolved_by VARCHAR(50) NULL,
  resolved_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────── Default data ───────────────
INSERT IGNORE INTO roles (id, name, permissions, is_system) VALUES
(1, 'Super Admin', '["*"]', 1),
(2, 'Manager', '["plots.view","plots.manage","bookings.create","bookings.approve","discounts.give","payments.receive","customers.view","acc.vouchers","acc.authenticate","acc.coa","reports.view"]', 0),
(3, 'Sales officer', '["plots.view","bookings.create","customers.view","reports.view"]', 0),
(4, 'Cashier', '["plots.view","customers.view","payments.receive","reports.view"]', 0),
(5, 'Accountant', '["customers.view","acc.vouchers","acc.coa","reports.view"]', 0),
(6, 'Viewer', '["plots.view","customers.view","reports.view"]', 0);

INSERT IGNORE INTO fin_dept (Code, Department) VALUES
(11, 'Finance'), (12, 'Admin'), (13, 'Sales'), (14, 'Development');

INSERT IGNORE INTO fin_mainaccounts (ma_id, main_account, nature, rang_start, rang_end) VALUES
(1, 'Fixed Assets', 'ASSET', 1000000, 1999999),
(2, 'Current Assets', 'ASSET', 2000000, 2999999),
(3, 'Current Liabilities', 'LIABILITY', 3000000, 3999999),
(4, 'Non-current Liabilities & Capital', 'LIABILITY', 4000000, 4999999),
(5, 'Revenues', 'REVENUE', 5000000, 5999999),
(6, 'Expenses', 'EXPENSE', 6000000, 6999999);

INSERT IGNORE INTO fin_gl (GL_id, ma_id, GL_name, rang_start, rang_end) VALUES
(1, 1, 'FIXED ASSETS', 1001000, 1001999),
(2, 2, 'BANK', 2000000, 2000999),
(3, 2, 'CASH AND EQUIVALENT', 2001000, 2001999),
(4, 2, 'ADVANCE TO STAFF', 2011000, 2011999),
(5, 2, 'CUSTOMER RECEIVABLES', 2101000, 2109999),
(6, 3, 'CONTRACTORS PAYABLE', 3001000, 3001999),
(7, 3, 'CUSTOMER ADVANCES', 3002000, 3002999),
(8, 3, 'OTHER PAYABLES', 3003000, 3003999),
(9, 4, 'OWNERS CAPITAL', 4001000, 4001999),
(10, 5, 'PLOT SALES', 5001000, 5001999),
(11, 5, 'OTHER INCOME', 5002000, 5002999),
(12, 6, 'ADMIN EXPENSES', 6001000, 6001999),
(13, 6, 'DEVELOPMENT COST', 6002000, 6002999),
(14, 6, 'MARKETING & SALES EXPENSES', 6003000, 6003999);

INSERT IGNORE INTO fin_gsl (GL_id, GSL_code, GSL_name, Description) VALUES
(1, 1001001, 'Land', 'Land'),
(1, 1001002, 'Site Office Building', 'Site Office Building'),
(1, 1001003, 'Vehicles', 'Vehicles'),
(1, 1001004, 'Furniture and Fixture', 'Furniture and Fixture'),
(1, 1001005, 'Computers and Office Equipment', 'Computers and Office Equipment'),
(2, 2000001, 'Bank Account 1 (rename me)', 'Main bank current account'),
(3, 2001001, 'Cash in Hand', 'Cash in Hand – head office'),
(6, 3001001, 'Contractor 1 (rename me)', 'Contractor'),
(9, 4001001, 'Owners Capital', 'Owners Capital'),
(10, 5001001, 'Plot Sales – Residential', 'Plot Sales – Residential'),
(10, 5001002, 'Plot Sales – Commercial', 'Plot Sales – Commercial'),
(10, 5001003, 'Development Charges', 'Development Charges'),
(11, 5002001, 'Registration Fees', 'Registration Fees'),
(11, 5002002, 'Transfer Fees', 'Transfer Fees'),
(11, 5002003, 'Discount Allowed (contra)', 'Discount Allowed'),
(12, 6001001, 'Salaries and Wages', 'Salaries and Wages'),
(12, 6001002, 'Office Rent', 'Office Rent'),
(12, 6001003, 'Utilities', 'Electricity, gas, water'),
(12, 6001004, 'Fuel and Conveyance', 'Fuel and Conveyance'),
(12, 6001005, 'Printing and Stationery', 'Printing and Stationery'),
(12, 6001006, 'Repairs and Maintenance', 'Repairs and Maintenance'),
(12, 6001007, 'Entertainment', 'Entertainment'),
(13, 6002001, 'Roads and Carpeting', 'Roads and Carpeting'),
(13, 6002002, 'Electricity Works', 'Electricity Works'),
(13, 6002003, 'Water and Sewerage', 'Water and Sewerage'),
(13, 6002004, 'Boundary Wall and Gate', 'Boundary Wall and Gate'),
(14, 6003001, 'Advertising', 'Advertising'),
(14, 6003002, 'Dealer Commission', 'Dealer Commission');

-- ─────────────── Included from migrations/002 (agents, commission, cancel/refund, transfer, possession) ───────────────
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

-- ─────────────── Included from migrations/003 (entries chosen by the user) ───────────────

ALTER TABLE bookings
  ADD COLUMN gsl_code INT NULL,              -- the file's own account (person + plot), picked or created by the user
  ADD COLUMN sale_voucher_id INT NULL,       -- voucher recording the sale, if one is passed
  ADD COLUMN cancel_voucher_id INT NULL;     -- voucher recording the cancellation, if one is passed

ALTER TABLE payments
  MODIFY mode ENUM('CASH','CHEQUE','PAY_ORDER','BANK_DRAFT','BANK_TRANSFER','ADJUSTMENT') NOT NULL,
  ADD COLUMN adj_gsl_code INT NULL,          -- for ADJUSTMENT: the account received into (e.g. Vehicles)
  ADD COLUMN adj_description VARCHAR(255) NULL;  -- e.g. "Toyota Corolla LEA-1234 taken in down payment"

-- A suggested place for file accounts (create each file's GSL here, by hand)
INSERT IGNORE INTO fin_gl (ma_id, GL_name, rang_start, rang_end) VALUES (3, 'CUSTOMER FILES (ADVANCES)', 3100000, 3199999);
INSERT IGNORE INTO fin_gl (ma_id, GL_name, rang_start, rang_end) VALUES (2, 'ASSETS RECEIVED IN PAYMENT', 2201000, 2201999);

-- ─────────────── Included from migrations/004 (per-user access, audit log) ───────────────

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

-- ───────── Included from migrations/005_security_departments.sql ─────────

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

-- ───────── Included from migrations/006_voucher_payments.sql ─────────

-- which installments each payment paid (so a reopened voucher can be undone exactly)
CREATE TABLE IF NOT EXISTS payment_allocations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  payment_id INT NOT NULL,
  installment_id INT NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  KEY idx_pa_payment (payment_id),
  KEY idx_pa_inst (installment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 1 = this payment row was created from a voucher made in Accounts (CPV/CRV/BPV/BRV/JV)
ALTER TABLE payments ADD COLUMN from_voucher TINYINT(1) NOT NULL DEFAULT 0;

-- ───────── Included from migrations/007_theme_agent_vouchers.sql ─────────

CREATE TABLE IF NOT EXISTS app_settings (
  k VARCHAR(40) PRIMARY KEY,
  v MEDIUMTEXT NULL,
  updated_by VARCHAR(60) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 1 = this commission payment was created from a voucher made in Accounts (e.g. CPV: Dr agent / Cr cash)
ALTER TABLE commission_payments
  MODIFY mode ENUM('CASH','CHEQUE','PAY_ORDER','BANK_DRAFT','BANK_TRANSFER','ADJUSTMENT') NOT NULL,
  ADD COLUMN from_voucher TINYINT(1) NOT NULL DEFAULT 0;

-- ───────── Included from migrations/008_notifications.sql ─────────

-- when the user last opened their notifications (newer ones show as unread)
ALTER TABLE users ADD COLUMN notif_seen_at DATETIME NULL;
-- the page an action led to (e.g. the new booking or the printed receipt), so a notification can link to it
ALTER TABLE audit_log ADD COLUMN target VARCHAR(255) NULL;

-- ───────── Included from migrations/009_blocks_reservations_land.sql ─────────

-- 1. each block has a short code used in file numbers: SLH/ + A + /0001 → SLH/A/0001, block B → SLH/B/0001
ALTER TABLE blocks ADD COLUMN code VARCHAR(10) NULL;
UPDATE blocks SET code = CASE WHEN name LIKE 'Block %' THEN UPPER(LEFT(TRIM(SUBSTRING(name, 7)), 10)) ELSE UPPER(LEFT(REPLACE(name, ' ', ''), 3)) END WHERE code IS NULL;
-- the block letter now comes from the block, so a prefix like 'SLH/A/' becomes 'SLH/'
UPDATE projects SET reg_prefix = LEFT(reg_prefix, CHAR_LENGTH(reg_prefix) - 2) WHERE reg_prefix LIKE '%/_/' AND CHAR_LENGTH(reg_prefix) > 3;
ALTER TABLE projects MODIFY reg_prefix VARCHAR(30) NOT NULL DEFAULT 'SLH/';

-- 3. a plot can be reserved for a person until a date (no booking yet)
CREATE TABLE IF NOT EXISTS plot_reservations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  plot_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  cnic VARCHAR(20) NULL,
  phone VARCHAR(30) NULL,
  reserved_until DATE NOT NULL,
  token_amount DECIMAL(14,2) NOT NULL DEFAULT 0,  -- for information; money is received on the booking
  notes VARCHAR(500) NULL,
  status ENUM('ACTIVE','BOOKED','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
  booking_id INT NULL,
  created_by_name VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at DATETIME NULL,
  closed_by_name VARCHAR(100) NULL,
  KEY idx_res_plot (plot_id, status),
  KEY idx_res_project (project_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. land profile: what the land cost and how it is used (plots, masjid, park, roads, wastage …)
ALTER TABLE projects ADD COLUMN land_cost DECIMAL(16,2) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS project_land_uses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(80) NOT NULL,
  kind ENUM('AMENITY','ROAD','WASTAGE','OTHER') NOT NULL DEFAULT 'AMENITY',
  area_kanal DECIMAL(10,2) NOT NULL DEFAULT 0,
  notes VARCHAR(255) NULL,
  KEY idx_land_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. permission to change the plot price on a booking (given to Manager; Super Admin has all)
UPDATE roles SET permissions = REPLACE(permissions, '"bookings.approve"', '"bookings.approve","bookings.price","plots.reserve"') WHERE name = 'Manager' AND permissions NOT LIKE '%bookings.price%';
UPDATE roles SET permissions = REPLACE(permissions, '"bookings.create"', '"bookings.create","plots.reserve"') WHERE name = 'Sales officer' AND permissions NOT LIKE '%plots.reserve%';

-- ───────── Included from migrations/010_customer_edit.sql ─────────
UPDATE roles SET permissions = REPLACE(permissions, '"customers.view"', '"customers.view","customers.edit"') WHERE name IN ('Manager', 'Sales officer') AND permissions NOT LIKE '%customers.edit%';

-- ───────── Included from migrations/011_units_and_plot_counts.sql ─────────

ALTER TABLE projects
  ADD COLUMN marla_sqft DECIMAL(8,2) NOT NULL DEFAULT 225,
  ADD COLUMN kanal_marla DECIMAL(6,2) NOT NULL DEFAULT 20,
  ADD COLUMN land_area_value DECIMAL(14,2) NULL,
  ADD COLUMN land_area_unit ENUM('KANAL','MARLA','ACRE','SQFT') NOT NULL DEFAULT 'KANAL';
UPDATE projects SET land_area_value = total_area_kanal WHERE land_area_value IS NULL;

ALTER TABLE project_land_uses
  ADD COLUMN area_value DECIMAL(14,2) NULL,
  ADD COLUMN area_unit ENUM('KANAL','MARLA','ACRE','SQFT') NOT NULL DEFAULT 'KANAL';
UPDATE project_land_uses SET area_value = area_kanal WHERE area_value IS NULL;

-- the project's plot count is the real number of plots
UPDATE projects p SET total_plots = (SELECT COUNT(*) FROM plots x WHERE x.project_id = p.id);

-- ───────── Included from migrations/012_land_purchases.sql ─────────

CREATE TABLE IF NOT EXISTS land_purchases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  purchase_date DATE NOT NULL,
  title VARCHAR(120) NOT NULL,
  area_value DECIMAL(14,2) NOT NULL,
  area_unit ENUM('KANAL','MARLA','ACRE','SQFT') NOT NULL DEFAULT 'KANAL',
  cost DECIMAL(16,2) NOT NULL DEFAULT 0,
  seller VARCHAR(150) NULL,
  notes VARCHAR(500) NULL,
  voucher_id INT NULL,
  created_by_name VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lp_project (project_id, purchase_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- which purchase a plot or a land use came from (for the history; empty = original land)
ALTER TABLE plots ADD COLUMN purchase_id INT NULL;
ALTER TABLE project_land_uses ADD COLUMN purchase_id INT NULL;

-- the land each project already has becomes its first purchase
INSERT INTO land_purchases (project_id, purchase_date, title, area_value, area_unit, cost, created_by_name)
SELECT p.id, DATE(p.created_at), 'Original land', COALESCE(p.land_area_value, p.total_area_kanal), p.land_area_unit, p.land_cost, 'setup'
  FROM projects p
 WHERE COALESCE(p.land_area_value, p.total_area_kanal) > 0
   AND NOT EXISTS (SELECT 1 FROM land_purchases x WHERE x.project_id = p.id);

-- ───────── Included from migrations/013_transfer_accounts.sql ─────────
-- 013: on transfer the seller's account (GSL) stays as it is and the buyer gets a new one; both are kept on the transfer record

ALTER TABLE booking_transfers
  ADD COLUMN from_gsl_code INT NULL AFTER to_customer_id,
  ADD COLUMN to_gsl_code INT NULL AFTER from_gsl_code;

-- ───────── Included from migrations/014_subaccounts_photos.sql ─────────
-- 014: sub-accounts (GL → GSL → sub-GSL) and customer profile pictures

-- A GSL can belong to another GSL of the same GL (e.g. Site engineers → Engineer Ali).
-- The parent becomes a group: vouchers go to its sub-accounts, and reports show the group total.
ALTER TABLE fin_gsl ADD COLUMN parent_code INT NULL AFTER GL_id, ADD INDEX idx_gsl_parent (parent_code);

-- Customer photo, kept apart from customers so lists stay fast
CREATE TABLE IF NOT EXISTS customer_photos (
  customer_id INT NOT NULL PRIMARY KEY,
  mime VARCHAR(40) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_photo_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ───────── Included from migrations/015_cnic_picture.sql ─────────
-- 015: a customer can have a CNIC picture besides the profile picture (printed on the Membership form)

-- (the foreign key is dropped and added back around the key change, which every MySQL 8 version accepts)
ALTER TABLE customer_photos DROP FOREIGN KEY fk_photo_customer;
ALTER TABLE customer_photos
  ADD COLUMN kind ENUM('PHOTO','CNIC') NOT NULL DEFAULT 'PHOTO' AFTER customer_id,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (customer_id, kind);
ALTER TABLE customer_photos ADD CONSTRAINT fk_photo_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE;

-- ───────── Included from migrations/016_payment_reversal.sql ─────────
-- 016: reversing a wrong receipt. The reversal is a minus receipt linked to the one it cancels,
-- so totals and reports stay right and the history keeps both lines.

ALTER TABLE payments
  ADD COLUMN reverses_id INT NULL AFTER from_voucher,
  ADD COLUMN reverse_reason VARCHAR(255) NULL AFTER reverses_id,
  ADD INDEX idx_pay_reverses (reverses_id);

-- ───────── Included from migrations/017_share_links.sql ─────────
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

-- ───────── Included from migrations/018_ip_rules.sql ─────────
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
