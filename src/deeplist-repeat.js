const initialized = new WeakMap();
const weekSeconds = 7 * 86400;

export function repeatSchema(db) {
 if (!initialized.has(db)) initialized.set(db, (async () => {
  await db.prepare('CREATE TABLE IF NOT EXISTS deeplist_repeat_consent (channel_id TEXT PRIMARY KEY, enabled_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS deeplist_previous_consent (channel_id TEXT PRIMARY KEY, enabled_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS deeplist_visitor_plays (channel_id TEXT NOT NULL, session_id TEXT NOT NULL, track_id TEXT NOT NULL, name TEXT NOT NULL, artist TEXT NOT NULL, played_at INTEGER NOT NULL, PRIMARY KEY(channel_id, session_id))').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS deeplist_visitor_plays_week ON deeplist_visitor_plays(channel_id, played_at)').run();
 })().catch(error => { initialized.delete(db); throw error; }));
 return initialized.get(db);
}

export function clearRepeat(db, channel) {
 return [
  db.prepare('DELETE FROM deeplist_previous_consent WHERE channel_id=?').bind(channel),
  db.prepare('DELETE FROM deeplist_repeat_consent WHERE channel_id=?').bind(channel),
  db.prepare('DELETE FROM deeplist_visitor_plays WHERE channel_id=?').bind(channel)
 ];
}

export async function changeRepeatSharing(db, visitor, enabled, now) {
 const {channel_id: channel, token_hash: tokenHash} = visitor;
 const current = await db.prepare('SELECT token_hash FROM deeplist_visitors WHERE channel_id=?').bind(channel).first();
 if (!current?.token_hash || current.token_hash !== tokenHash) return false;
 if (enabled) {
  await db.prepare('INSERT OR IGNORE INTO deeplist_repeat_consent(channel_id,enabled_at) SELECT ?,? WHERE EXISTS (SELECT 1 FROM deeplist_visitors WHERE channel_id=? AND token_hash=?)')
   .bind(channel, now, channel, tokenHash).run();
 } else {
  // Both permission and stored songs disappear together.
  await db.batch(clearRepeat(db, channel));
 }
 return true;
}

export async function recordPublicPlay(db, channel, tokenHash, state, now) {
 const history = state._history;
 const threshold = state.duration > 0 ? Math.min(30000, state.duration / 2) : 30000;
 if (!history || history.listened < threshold) return;
 const started = Math.floor(history.started / 1000);
 const insert = await db.prepare(`INSERT OR IGNORE INTO deeplist_visitor_plays(channel_id,session_id,track_id,name,artist,played_at)
  SELECT ?,?,?,?,?,? WHERE EXISTS (
   SELECT 1 FROM deeplist_visitors v JOIN deeplist_repeat_consent c ON c.channel_id=v.channel_id
   WHERE v.channel_id=? AND v.token_hash=? AND c.enabled_at<=? AND json_extract(v.payload,'$._history.session')=? )`)
  .bind(channel, history.session, state.id, state.title, state.artist, started, channel, tokenHash, history.started, history.session).run();
 if (insert.meta?.changes) await db.prepare('DELETE FROM deeplist_visitor_plays WHERE channel_id=? AND played_at<?').bind(channel,Math.floor(now/1000)-weekSeconds).run();
}

export async function publicVisitorRepeat(db, channel, now) {
 // The roster already shows this connected player's current/shared track; repeat history needs an extra opt-in.
 const visible = await db.prepare('SELECT 1 AS allowed FROM deeplist_visitors v JOIN deeplist_repeat_consent c ON c.channel_id=v.channel_id WHERE v.channel_id=? AND v.token_hash IS NOT NULL AND v.payload IS NOT NULL')
  .bind(channel).first();
 if (!visible) return {success:true,sharing:false,period:'7day',tracks:[]};
 const {results} = await db.prepare(`SELECT p.track_id,MAX(p.name) AS name,MAX(p.artist) AS artist,COUNT(*) AS plays
  FROM deeplist_visitor_plays p JOIN deeplist_visitors v ON v.channel_id=p.channel_id JOIN deeplist_repeat_consent c ON c.channel_id=p.channel_id
  WHERE p.channel_id=? AND p.played_at>=? AND v.token_hash IS NOT NULL AND v.payload IS NOT NULL
  GROUP BY p.track_id ORDER BY plays DESC,MAX(p.played_at) DESC,p.track_id LIMIT 15`).bind(channel,Math.floor(now/1000)-weekSeconds).all();
 return {success:true,sharing:true,period:'7day',tracks:results.map(row=>({name:row.name,artist:row.artist,plays:row.plays,image:'https://i.ytimg.com/vi/'+row.track_id+'/hqdefault.jpg',url:'https://www.youtube.com/watch?v='+row.track_id}))};
}

export async function previousSharing(db, visitor) {
 const row = await db.prepare(`SELECT c.enabled_at, p.enabled_at AS previous_at FROM deeplist_visitors v
  LEFT JOIN deeplist_repeat_consent c ON c.channel_id=v.channel_id
  LEFT JOIN deeplist_previous_consent p ON p.channel_id=v.channel_id
  WHERE v.channel_id=? AND v.token_hash=?`).bind(visitor.channel_id,visitor.token_hash).first();
 return {paired:!!row, repeat:row?.enabled_at!=null, sharing:row?.enabled_at!=null&&row?.previous_at!=null};
}

export async function setPreviousSharing(db, visitor, enabled, now) {
 const {channel_id: channel,token_hash: tokenHash}=visitor;
 if (enabled) {
  await db.prepare(`INSERT OR IGNORE INTO deeplist_previous_consent(channel_id,enabled_at)
   SELECT ?,? WHERE EXISTS (SELECT 1 FROM deeplist_visitors v JOIN deeplist_repeat_consent c ON c.channel_id=v.channel_id
    WHERE v.channel_id=? AND v.token_hash=?)`).bind(channel,now,channel,tokenHash).run();
 } else {
  await db.prepare(`DELETE FROM deeplist_previous_consent WHERE channel_id=? AND EXISTS
   (SELECT 1 FROM deeplist_visitors v WHERE v.channel_id=? AND v.token_hash=?)`).bind(channel,channel,tokenHash).run();
 }
 return previousSharing(db,visitor);
}

export async function publicVisitorPrevious(db, channel, now) {
 const flags = await db.prepare(`SELECT 1 AS enabled FROM deeplist_previous_consent p
  JOIN deeplist_repeat_consent c ON c.channel_id=p.channel_id JOIN deeplist_visitors v ON v.channel_id=p.channel_id
  WHERE p.channel_id=? AND v.token_hash IS NOT NULL`).bind(channel).first();
 if (!flags) return {sharing:false,tracks:[]};
 const {results:tracks} = await db.prepare(`SELECT r.name,r.artist,r.played_at FROM deeplist_visitor_plays r
  JOIN deeplist_previous_consent p ON p.channel_id=r.channel_id
  JOIN deeplist_repeat_consent c ON c.channel_id=r.channel_id
  JOIN deeplist_visitors v ON v.channel_id=r.channel_id
  WHERE r.channel_id=? AND v.token_hash IS NOT NULL AND r.played_at>=?
    AND r.played_at*1000>=p.enabled_at AND r.played_at*1000>=c.enabled_at
  ORDER BY r.played_at DESC,r.session_id DESC LIMIT 30`).bind(channel,Math.floor(now/1000)-weekSeconds).all();
 return {sharing:true,tracks};
}
