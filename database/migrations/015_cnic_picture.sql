-- 015: a customer can have a CNIC picture besides the profile picture (printed on the Membership form)

ALTER TABLE customer_photos
  ADD COLUMN kind ENUM('PHOTO','CNIC') NOT NULL DEFAULT 'PHOTO' AFTER customer_id,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (customer_id, kind);
