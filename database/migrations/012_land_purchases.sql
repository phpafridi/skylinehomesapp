-- 012: land is bought in one or more purchases (each at its own price); total land and land cost are their sum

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
