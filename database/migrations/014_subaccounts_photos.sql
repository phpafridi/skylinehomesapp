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
