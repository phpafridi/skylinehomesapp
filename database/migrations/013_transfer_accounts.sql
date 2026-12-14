-- 013: on transfer the seller's account (GSL) stays as it is and the buyer gets a new one; both are kept on the transfer record

ALTER TABLE booking_transfers
  ADD COLUMN from_gsl_code INT NULL AFTER to_customer_id,
  ADD COLUMN to_gsl_code INT NULL AFTER from_gsl_code;
