-- 009: registration number per block, plot reservations, land profile, price change on booking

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
