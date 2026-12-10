-- 007: theme (colours, logo, icon) and commission paid by vouchers made in Accounts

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
