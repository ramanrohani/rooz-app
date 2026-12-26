// Worker-safe canonical manifest for the optional migration. The deployment preflight
// also independently compares this manifest to the checked-in SQL source.
export const migration = '0022_telegram_quick_undo_optional.sql';
const definitions = {
  "mu_quick_undo_unlink": [
    "mu_telegram",
    "CREATE TRIGGER mu_quick_undo_unlink AFTER DELETE ON mu_telegram BEGIN DELETE FROM mu_telegram_drafts WHERE user_id=OLD.user_id AND editing IN (8,9); END"
  ],
  "mu_quick_undo_relink": [
    "mu_telegram",
    "CREATE TRIGGER mu_quick_undo_relink AFTER UPDATE OF chat_id ON mu_telegram BEGIN DELETE FROM mu_telegram_drafts WHERE user_id=OLD.user_id AND editing IN (8,9); END"
  ],
  "mu_quick_undo_gcal": [
    "mu_gcal_connections",
    "CREATE TRIGGER mu_quick_undo_gcal AFTER INSERT ON mu_gcal_connections BEGIN DELETE FROM mu_telegram_drafts WHERE user_id=NEW.user_id AND editing IN (8,9); END"
  ],
  "mu_quick_undo_suspend": [
    "ops_user_state",
    "CREATE TRIGGER mu_quick_undo_suspend AFTER UPDATE OF suspended ON ops_user_state WHEN NEW.suspended=1 BEGIN DELETE FROM mu_telegram_drafts WHERE user_id=NEW.user_id AND editing IN (8,9); END"
  ]
};
export const telegramUndoReadinessQuery = `SELECT
  (SELECT count(*) FROM d1_migrations WHERE name='${migration}') AS applied,
  name,tbl_name,sql AS definition FROM sqlite_master
  WHERE type='trigger' AND name IN (${Object.keys(definitions).map(name=>"'"+name+"'").join(',')})`;
const canonical = text=>text.trim().replace(/;$/,'').trim().replace(/\s+/g,' ');
export function validTelegramUndoSchema(rows){
  if(!Array.isArray(rows)||rows.length!==Object.keys(definitions).length)return false;
  const seen=new Set();
  return rows.every(row=>{
    if(!row||row.applied!==1||typeof row.name!=='string'||!Object.hasOwn(definitions,row.name)||seen.has(row.name))return false;
    const [table,definition]=definitions[row.name];
    seen.add(row.name);
    return row.tbl_name===table&&typeof row.definition==='string'&&canonical(row.definition)===definition;
  });
}
