-- 010: permission to edit customer details (Manager and Sales officer; Super Admin has all)
UPDATE roles SET permissions = REPLACE(permissions, '"customers.view"', '"customers.view","customers.edit"') WHERE name IN ('Manager', 'Sales officer') AND permissions NOT LIKE '%customers.edit%';
