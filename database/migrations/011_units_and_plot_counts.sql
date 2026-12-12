-- 011: land measures (sq ft per Marla, Marla per Kanal) and areas entered in any unit

ALTER TABLE projects
  ADD COLUMN marla_sqft DECIMAL(8,2) NOT NULL DEFAULT 225,
  ADD COLUMN kanal_marla DECIMAL(6,2) NOT NULL DEFAULT 20,
  ADD COLUMN land_area_value DECIMAL(14,2) NULL,
  ADD COLUMN land_area_unit ENUM('KANAL','MARLA','ACRE','SQFT') NOT NULL DEFAULT 'KANAL';
UPDATE projects SET land_area_value = total_area_kanal WHERE land_area_value IS NULL;

ALTER TABLE project_land_uses
  ADD COLUMN area_value DECIMAL(14,2) NULL,
  ADD COLUMN area_unit ENUM('KANAL','MARLA','ACRE','SQFT') NOT NULL DEFAULT 'KANAL';
UPDATE project_land_uses SET area_value = area_kanal WHERE area_value IS NULL;

-- the project's plot count is the real number of plots
UPDATE projects p SET total_plots = (SELECT COUNT(*) FROM plots x WHERE x.project_id = p.id);
