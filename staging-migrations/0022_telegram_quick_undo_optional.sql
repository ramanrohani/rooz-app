-- Optional Telegram short Undo. Keep prior-link and newly-connected external
-- calendar capabilities from surviving the change that makes them unsafe.
CREATE TRIGGER mu_quick_undo_unlink AFTER DELETE ON mu_telegram
BEGIN
 DELETE FROM mu_telegram_drafts WHERE user_id=OLD.user_id AND editing IN (8,9);
END;

CREATE TRIGGER mu_quick_undo_relink AFTER UPDATE OF chat_id ON mu_telegram
BEGIN
 DELETE FROM mu_telegram_drafts WHERE user_id=OLD.user_id AND editing IN (8,9);
END;

CREATE TRIGGER mu_quick_undo_gcal AFTER INSERT ON mu_gcal_connections
BEGIN
 DELETE FROM mu_telegram_drafts WHERE user_id=NEW.user_id AND editing IN (8,9);
END;

CREATE TRIGGER mu_quick_undo_suspend AFTER UPDATE OF suspended ON ops_user_state
WHEN NEW.suspended=1
BEGIN
 DELETE FROM mu_telegram_drafts WHERE user_id=NEW.user_id AND editing IN (8,9);
END;
