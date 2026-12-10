-- 006: vouchers made directly in Accounts on a file account also update that file's payment schedule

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
