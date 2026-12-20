-- 015: a customer can have a CNIC picture besides the profile picture (printed on the Membership form)

-- (the foreign key is dropped and added back around the key change, which every MySQL 8 version accepts)
ALTER TABLE customer_photos DROP FOREIGN KEY fk_photo_customer;
ALTER TABLE customer_photos
  ADD COLUMN kind ENUM('PHOTO','CNIC') NOT NULL DEFAULT 'PHOTO' AFTER customer_id,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (customer_id, kind);
ALTER TABLE customer_photos ADD CONSTRAINT fk_photo_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE;
