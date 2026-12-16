// Every caller supplies the fixed SQL alias r for mu_records.
export const telegramEventAllowedSql=`(r.kind<>'events' OR (
 COALESCE(json_extract(r.body,'$.external_source'),'')<>'google'
 AND COALESCE(json_extract(r.body,'$.originated_in_google'),0)<>1
 AND json_extract(r.body,'$.source_timezone') IS NULL))`;
