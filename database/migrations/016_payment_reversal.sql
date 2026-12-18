-- 016: reversing a wrong receipt. The reversal is a minus receipt linked to the one it cancels,
-- so totals and reports stay right and the history keeps both lines.

ALTER TABLE payments
  ADD COLUMN reverses_id INT NULL AFTER from_voucher,
  ADD COLUMN reverse_reason VARCHAR(255) NULL AFTER reverses_id,
  ADD INDEX idx_pay_reverses (reverses_id);
