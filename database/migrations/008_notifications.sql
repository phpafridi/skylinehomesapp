-- 008: notification bell

-- when the user last opened their notifications (newer ones show as unread)
ALTER TABLE users ADD COLUMN notif_seen_at DATETIME NULL;
-- the page an action led to (e.g. the new booking or the printed receipt), so a notification can link to it
ALTER TABLE audit_log ADD COLUMN target VARCHAR(255) NULL;
