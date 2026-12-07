-- Разово: уведомления о закрытых замечаниях больше не новые (дальше их гасит сайт при закрытии).
UPDATE `site_notifications` n
JOIN `site_feedback` f ON n.`link` = CONCAT('/admin/feedback#f', f.`id`)
SET n.`read_at` = UTC_TIMESTAMP(3)
WHERE n.`read_at` IS NULL AND f.`status` IN ('done', 'wontfix');
