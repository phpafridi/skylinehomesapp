-- Migration 003 – accounting entries are chosen by the user
-- Society screens no longer post vouchers or create accounts by themselves. Each screen shows an
-- "Accounting entry" box; the voucher it makes goes to Authenticate Vouchers (A_T = 'Forward').
-- Each record keeps a link to its voucher (voucher_id); each file / agent links to a GSL chosen by the user.
-- Run ONCE on a database created before this version. A fresh install from schema.sql already has it.

SET NAMES utf8mb4;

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
