import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});

const statsModule=new URL('../src/deeplist-stats.js',import.meta.url).href;
const {handleDeeplist,validateState,listeningSession}=await import('../src/deeplist.js');
class DB {
 sqlite=new DatabaseSync(':memory:');
 constructor(){this.sqlite.exec('CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,created_at TEXT)');}
 batch(statements){const run=async()=>{this.sqlite.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.sqlite.exec('COMMIT');return results;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}};const result=(this.pending||Promise.resolve()).then(run);this.pending=result.catch(()=>{});return result;}
 get row(){return this.sqlite.prepare('SELECT * FROM deeplist_bridge WHERE id=1').get()||null;}
 prepare(sql){const stmt=this.sqlite.prepare(sql);let args=[];return{bind(...a){args=a;return this;},async first(){return stmt.get(...args)||null;},async all(){return{results:stmt.all(...args)};},async run(){const result=stmt.run(...args);return{meta:{changes:Number(result.changes)}};}};}
}
const db=new DB(),env={DB:db},isAdmin=async r=>r.headers.get('X-Admin-Key')==='correct-admin-key';
const request=(path,method='GET',body,headers={})=>new Request('https://example.com'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
const call=(r)=>handleDeeplist(r,env,isAdmin);
// Public now-playing reads must not initialize unrelated chat/listening/history tables.
const cold=new DB(),coldQueries=[],coldPrepare=cold.prepare.bind(cold);
cold.prepare=sql=>{coldQueries.push(sql);return coldPrepare(sql)};
assert.equal((await handleDeeplist(request('/api/deeplist/state'),{DB:cold},isAdmin)).status,200);
assert.equal(coldQueries.length,2);assert.ok(coldQueries[0].startsWith('CREATE TABLE IF NOT EXISTS deeplist_bridge'));
coldQueries.length=0;
assert.equal((await handleDeeplist(request('/api/deeplist/state'),{DB:cold},isAdmin)).status,200);
assert.equal(coldQueries.length,1);assert.ok(coldQueries[0].startsWith('SELECT payload, updated_at'));
assert.equal((await call(request('/api/deeplist/pair','POST'))).status,403);
assert.equal((await call(request('/api/deeplist/state'))).status,200);
let paired=await(await call(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}))).json();
assert.match(paired.token,/^[a-f0-9]{64}$/);assert.equal(paired.website,'https://example.com');
const track={id:'abcdefghijk',title:'A test song',artist:'Artist',position:1500,duration:60000,playing:true,lines:[{time:1000,text:'First line',words:[{text:'First',start:1000,end:1800}]}]};
const auth={Authorization:'Bearer '+paired.token};
assert.equal((await call(request('/api/deeplist/state','POST',track))).status,401);
assert.equal((await call(request('/api/deeplist/state','POST',track,auth))).status,200);
let state=await(await call(request('/api/deeplist/state'))).json();assert.equal(state.state.lines.length,1);assert.equal(state.connected,true);assert.equal('token_hash' in state,false);
const version=state.state.lyricsVersion; const reduced=await(await call(request('/api/deeplist/state?lyricsVersion='+encodeURIComponent(version)))).json();assert.equal(reduced.state.lines,undefined,'Unchanged lyrics must not be downloaded every heartbeat');
const {lines,...progress}=track;progress.position=4000;progress.playing=false;
await call(request('/api/deeplist/state','POST',progress,auth));state=await(await call(request('/api/deeplist/state'))).json();assert.equal(state.state.lines.length,1);assert.equal(state.state.position,4000);assert.equal(state.state.playing,false);
progress.id='ZYXWVUTSRQP';await call(request('/api/deeplist/state','POST',progress,auth));state=await(await call(request('/api/deeplist/state'))).json();assert.equal(state.state.lines.length,0,'New track must not inherit previous lyrics');
assert.equal(validateState({...track,position:-1}),null);assert.equal(validateState({...track,lines:[{time:0,text:'bad',words:[{text:'x',start:10,end:2}]}]}),null);
assert.equal((await call(request('/api/deeplist/state','POST',{...track,title:'x'.repeat(301)},auth))).status,400);
db.sqlite.prepare('UPDATE deeplist_bridge SET updated_at=?').run(Date.now()-16000);assert.equal((await(await call(request('/api/deeplist/state'))).json()).connected,false);
await call(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}));assert.equal((await call(request('/api/deeplist/state','POST',track,auth))).status,401,'Rotation must revoke old code');
assert.equal((await call(request('/api/deeplist/pair','DELETE'))).status,403);
assert.equal((await call(request('/api/deeplist/pair','DELETE',undefined,{'X-Admin-Key':'correct-admin-key'}))).status,200);assert.equal(db.row,null);
console.log('PASS: auth, pairing, rotation, revocation, validation, stale expiry, pause/seek and track lyric isolation');

const initial={...track,_history:{session:'one',started:1000,listened:28000}};
assert.equal(listeningSession(track,initial,1000,3000).listened,30000);
assert.equal(listeningSession(track,{...initial,playing:false},1000,3000).listened,28000);
assert.equal(listeningSession(track,initial,1000,20000).listened,28000,'Offline gaps are not counted');
assert.equal(listeningSession({...track,id:'ZYXWVUTSRQP'},initial,1000,3000,()=> 'next').session,'next');
assert.equal(listeningSession({...track,position:100}, {...initial,position:59000},1000,3000,()=> 'replay').session,'replay');
const newPair=await(await call(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}))).json();
const newAuth={Authorization:'Bearer '+newPair.token};
const oldNow=Date.now;let now=1000000;Date.now=()=>now;
try {
 await call(request('/api/deeplist/state','POST',track,newAuth));
 for(let i=0;i<16;i++){now+=2000;await call(request('/api/deeplist/state','POST',{...progress,id:track.id,playing:true,position:1500+i*2000},newAuth));}
 let recent=await(await call(request('/api/deeplist/history'))).json();assert.equal(recent.tracks.length,1,'One entry per listening session');
 now+=2000;await call(request('/api/deeplist/state','POST',{...progress,id:track.id,playing:false},newAuth));
 now+=10000;await call(request('/api/deeplist/state','POST',{...progress,id:track.id,playing:true},newAuth));
 recent=await(await call(request('/api/deeplist/history'))).json();assert.equal(recent.tracks.length,1,'Pause/resume does not duplicate');
 const repeat=await(await call(request('/api/deeplist/on-repeat'))).json();assert.equal(repeat.tracks[0].plays,1);
 const publicResponse=await(await call(request('/api/deeplist/state'))).json();assert.equal('_history' in publicResponse.state,false);
 await call(request('/api/deeplist/pair','DELETE',undefined,{'X-Admin-Key':'correct-admin-key'}));
 recent=await(await call(request('/api/deeplist/history'))).json();assert.equal(recent.tracks.length,1,'Disconnect must preserve listening history');
} finally {Date.now=oldNow;}
console.log('PASS: real SQLite schema, history threshold, no heartbeat/pause duplicates, offline gaps, replays, weekly counts and preserved history');

const browserHeaders={ 'X-Deeplist-Action':'session' };
assert.equal((await call(request('/api/deeplist/me'))).status,403);
assert.equal((await call(request('/api/deeplist/me','GET',undefined,{'X-Deeplist-Action':'session','Sec-Fetch-Site':'cross-site'}))).status,403);
const meResponseA=await call(request('/api/deeplist/me','GET',undefined,browserHeaders));
const meA=await meResponseA.json(), cookieA=meResponseA.headers.get('Set-Cookie').split(';')[0];
assert.match(meResponseA.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
assert.ok(meA.channel);assert.equal('token' in meA,false);
const meResponseB=await call(request('/api/deeplist/me','GET',undefined,browserHeaders));
const meB=await meResponseB.json(), cookieB=meResponseB.headers.get('Set-Cookie').split(';')[0];
assert.notEqual(meA.channel,meB.channel);
assert.equal((await(await call(request('/api/deeplist/me','GET',undefined,{...browserHeaders,Cookie:cookieA}))).json()).channel,meA.channel);
assert.equal((await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{'X-Deeplist-Action':'pair'}))).status,401);
assert.equal((await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookieA}))).status,403);
const pairA=await(await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookieA,'X-Deeplist-Action':'pair'}))).json();
const pairB=await(await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookieB,'X-Deeplist-Action':'pair'}))).json();
const ownerPair=await(await call(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}))).json();
await call(request('/api/deeplist/state','POST',{...track,title:'Deepu track'},{Authorization:'Bearer '+ownerPair.token}));
await call(request('/api/deeplist/state?user='+meB.channel,'POST',{...track,title:'Visitor A',id:'AAAAAAAAAAA'},{Authorization:'Bearer '+pairA.token}));
await call(request('/api/deeplist/state','POST',{...track,title:'Visitor B',id:'BBBBBBBBBBB'},{Authorization:'Bearer '+pairB.token}));
const visitorState=async channel=> (await(await call(request('/api/deeplist/state?user='+channel))).json());
assert.equal((await visitorState(meA.channel)).state.title,'Visitor A');
assert.equal((await visitorState(meB.channel)).state.title,'Visitor B');
assert.equal((await(await call(request('/api/deeplist/state'))).json()).state.title,'Deepu track');
assert.equal((await call(request('/api/deeplist/name','POST',{displayName:'Rahul'},{'X-Deeplist-Action':'name'}))).status,401);
assert.equal((await call(request('/api/deeplist/name','POST',{displayName:'x'.repeat(33)},{Cookie:cookieA,'X-Deeplist-Action':'name'}))).status,400);
await call(request('/api/deeplist/name?user='+meB.channel,'POST',{displayName:'  Rahul  '},{Cookie:cookieA,'X-Deeplist-Action':'name'}));
assert.equal((await visitorState(meA.channel)).label,'Rahul');
assert.notEqual((await visitorState(meB.channel)).label,'Rahul');
assert.equal((await(await call(request('/api/deeplist/me','GET',undefined,{...browserHeaders,Cookie:cookieA}))).json()).displayName,'Rahul');
const directory=await(await call(request('/api/deeplist/listeners'))).json();assert.equal(directory.listeners.length,2);assert.equal(directory.listeners.find(x=>x.channel===meA.channel).label,'Rahul');assert.ok(directory.listeners.every(x=>!('token_hash' in x)&&!('payload' in x)&&!('browser_hash' in x)));
assert.equal(directory.totalConnected,2);
const savedTime=Date.now;Date.now=()=>savedTime()+20000;
const offlineDirectory=await(await call(request('/api/deeplist/listeners'))).json();
assert.equal(offlineDirectory.listeners.length,2);
assert.ok(offlineDirectory.listeners.every(x=>!x.live&&!x.playing&&x.title));
Date.now=savedTime;
assert.equal((await call(request('/api/deeplist/state?user=bad'))).status,400);
assert.equal((await call(request('/api/deeplist/history?user='+meA.channel))).status,404);
await call(request('/api/deeplist/pair?scope=visitor&user='+meB.channel,'DELETE',undefined,{Cookie:cookieA,'X-Deeplist-Action':'pair'}));
assert.equal((await visitorState(meA.channel)).connected,false);assert.equal((await visitorState(meB.channel)).connected,true);
const revokedDirectory=await(await call(request('/api/deeplist/listeners'))).json();
assert.equal(revokedDirectory.totalConnected,2);assert.equal(revokedDirectory.listeners.length,1);assert.ok(revokedDirectory.listeners.every(x=>x.channel!==meA.channel));
await call(request('/api/deeplist/state','POST',track,{Authorization:'Bearer '+pairB.token}));
assert.equal((await(await call(request('/api/deeplist/listeners'))).json()).totalConnected,2,'Repeated sends must not inflate count');
assert.equal((await call(request('/api/deeplist/state','POST',track,{Authorization:'Bearer '+pairA.token}))).status,401);
assert.equal((await(await call(request('/api/deeplist/state'))).json()).state.title,'Deepu track');
const freshB=await(await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookieB,'X-Deeplist-Action':'pair'}))).json();
assert.equal(freshB.channel,meB.channel);assert.equal((await call(request('/api/deeplist/state','POST',track,{Authorization:'Bearer '+pairB.token}))).status,401);
console.log('PASS: separate secure browser sessions, two visitors plus owner, no token leaks, scoped publishing, rotation, revocation and cross-site rejection');

await call(request('/api/deeplist/name','POST',{displayName:''},{Cookie:cookieA,'X-Deeplist-Action':'name'}));
assert.match((await visitorState(meA.channel)).label,/^Listener · /);
console.log('PASS: optional names, bounds, persistence, directory labels and browser ownership');

const controls={Cookie:cookieB,'X-Deeplist-Action':'control'};
assert.equal((await call(request('/api/deeplist/control','POST',{action:'pause',trackId:track.id},controls))).status,403);
await call(request('/api/deeplist/state','POST',track,{Authorization:'Bearer '+freshB.token}));
const controlPath='/api/deeplist/control?user='+meB.channel;
assert.equal((await call(request(controlPath,'POST',{action:'seek',trackId:track.id,position:-1},controls))).status,400);
assert.equal((await call(request(controlPath,'POST',{action:'seek',trackId:track.id,position:2000},{...controls,'Sec-Fetch-Site':'cross-site'}))).status,403);
assert.equal((await call(request(controlPath,'POST',{action:'pause',trackId:'AAAAAAAAAAA'},controls))).status,409);
assert.equal((await call(request(controlPath,'POST',{action:'pause',trackId:track.id},controls))).status,200);
assert.equal((await call(request('/api/deeplist/control'))).status,401);
let cmd=await(await call(request('/api/deeplist/control','GET',undefined,{Authorization:'Bearer '+freshB.token}))).json();assert.equal(cmd.command.action,'pause');
assert.equal((await(await call(request('/api/deeplist/control?ack='+cmd.command.id,'GET',undefined,{Authorization:'Bearer '+freshB.token}))).json()).command,null);
const handoff=await(await call(request('/api/deeplist/handoff?user='+meB.channel,'POST',{token:freshB.token},controls))).json();
assert.ok(handoff.link.startsWith('deeplist://connect?'));assert.ok(!handoff.link.includes(freshB.token));
const code=new URL(handoff.link).searchParams.get('code');
const claimed=await(await call(request('/api/deeplist/claim','POST',{code}))).json();assert.equal(claimed.token,freshB.token);
assert.equal((await call(request('/api/deeplist/claim','POST',{code}))).status,410);
assert.equal((await call(request('/api/deeplist/handoff?user='+meB.channel,'POST',{token:freshB.token},{Cookie:cookieA,'X-Deeplist-Action':'control'}))).status,403);
assert.equal((await(await call(request('/api/deeplist/control-access?user='+meB.channel,'GET',undefined,controls))).json()).canControl,true);
assert.equal((await(await call(request('/api/deeplist/control-access?user='+meB.channel,'GET',undefined,{'X-Deeplist-Action':'control'}))).json()).canControl,false);
console.log('PASS: private controls, public isolation, CSRF rejection, stale tracks, command acknowledgements and single-use app handoff');
const temporary=await(await call(request('/api/deeplist/handoff?user='+meB.channel,'POST',{token:freshB.token},controls))).json();
const temporaryCode=new URL(temporary.link).searchParams.get('code');
const realClock=Date.now;Date.now=()=>realClock()+121000;
try{assert.equal((await call(request('/api/deeplist/claim','POST',{code:temporaryCode}))).status,410);}finally{Date.now=realClock;}
const parallel=await(await call(request('/api/deeplist/handoff?user='+meB.channel,'POST',{token:freshB.token},controls))).json();
const parallelCode=new URL(parallel.link).searchParams.get('code');
const claims=await Promise.all([call(request('/api/deeplist/claim','POST',{code:parallelCode})),call(request('/api/deeplist/claim','POST',{code:parallelCode}))]);
assert.deepEqual(claims.map(r=>r.status).sort(),[200,410]);
await call(request(controlPath,'POST',{action:'seek',trackId:track.id,position:3000},controls));
const firstCommand=await(await call(request('/api/deeplist/control','GET',undefined,{Authorization:'Bearer '+freshB.token}))).json();
await call(request(controlPath,'POST',{action:'play',trackId:track.id},controls));
const nextCommand=await(await call(request('/api/deeplist/control?ack='+firstCommand.command.id,'GET',undefined,{Authorization:'Bearer '+freshB.token}))).json();
assert.equal(nextCommand.command.action,'play','Acknowledging an older command must not delete the latest one');
Date.now=()=>realClock()+16000;
try{assert.equal((await(await call(request('/api/deeplist/control','GET',undefined,{Authorization:'Bearer '+freshB.token}))).json()).command,null);}finally{Date.now=realClock;}
const revoked=await(await call(request('/api/deeplist/handoff?user='+meB.channel,'POST',{token:freshB.token},controls))).json();
const revokedCode=new URL(revoked.link).searchParams.get('code');
await call(request('/api/deeplist/pair?scope=visitor','DELETE',undefined,{Cookie:cookieB,'X-Deeplist-Action':'pair'}));
assert.equal((await call(request('/api/deeplist/claim','POST',{code:revokedCode}))).status,410);
assert.equal((await call(request('/api/deeplist/control','GET',undefined,{Authorization:'Bearer '+freshB.token}))).status,401);
console.log('PASS: expiry, concurrent redemption, command replacement/ack races and revocation');

// Listening totals start from acknowledged snapshots, never from an old play count.
const statsDB=new DB(),statsEnv={DB:statsDB};
const statsCall=r=>handleDeeplist(r,statsEnv,isAdmin);
const realNow=Date.now;let statsNow=Date.parse('2026-10-31T18:29:59Z');Date.now=()=>statsNow;
try {
 const owner=await(await statsCall(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}))).json();
 const ownerHeaders={Authorization:'Bearer '+owner.token};
 const stats=async(period='all',month='2026-11')=>(await(await statsCall(request('/api/deeplist/stats?period='+period+'&month='+month))).json());
 const publish=async(state,headers=ownerHeaders)=>statsCall(request('/api/deeplist/state','POST',state,headers));
 let song={...track,position:1000};await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,0,'No invented historical minutes');
 statsNow+=2000;song={...song,position:3000};await publish(song);
 let data=await stats();assert.equal(data.listeners[0].totalMs,2000);assert.equal(data.listeners[0].monthMs,1000,'Interval splits at India midnight');
 assert.equal((await stats('month','2026-10')).listeners[0].monthMs,1000);
 await Promise.all([publish(song),publish(song)]);
 assert.equal((await stats()).listeners[0].totalMs,2000,'Concurrent duplicate snapshots do not count twice');
 statsNow+=1000;song={...song,position:4000,playing:false};await publish(song);
 statsNow+=10000;song={...song,playing:true};await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,3000,'Pause interval is excluded');
 statsNow+=2000;song={...song,position:6000};await publish(song);
 statsNow+=20000;song={...song,position:26000};await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,5000,'Long network gaps are excluded');
 statsNow+=1000;song={...song,position:600000};await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,6000,'Seek distance is not listening time');
 statsNow+=1000;song={...song,position:500};await publish(song);
 statsNow+=2000;await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,6000,'Backward seek and stuck playback do not inflate time');
 statsNow+=2000;song={...song,id:'ZYXWVUTSRQP',position:0};await publish(song);
 assert.equal((await stats()).listeners[0].totalMs,8000,'Song transition keeps the previous playing interval');
 const session=await statsCall(request('/api/deeplist/me','GET',undefined,browserHeaders));
 const identity=await session.json(),cookie=session.headers.get('Set-Cookie').split(';')[0];
 const pair=await(await statsCall(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookie,'X-Deeplist-Action':'pair'}))).json();
 const visitorHeaders={Authorization:'Bearer '+pair.token};
 await publish({...track,position:0},visitorHeaders);
 for(let i=1;i<=35;i++){statsNow+=2000;await publish({...track,position:i*2000},visitorHeaders);}
 data=await stats('month');assert.equal(data.listeners[0].channel,identity.channel);assert.equal(data.listeners[0].monthMs,70000);
 statsNow+=10000;await publish({...track,position:71000,playing:false},visitorHeaders);
 assert.equal((await stats()).listeners.find(x=>x.channel===identity.channel).totalMs,71000,'Delayed pause credits only reported playback progress, not the whole gap');
 assert.equal(data.timeZone,'Asia/Kolkata');assert.equal(data.listeners[1].channel,'owner');
 const publicJSON=JSON.stringify(data);assert.ok(!publicJSON.includes(pair.token));assert.ok(!/session_hash|browser_hash|token_hash/.test(publicJSON));
 assert.equal((await statsCall(request('/api/deeplist/stats?month=2026-99'))).status,400);
 assert.equal((await statsCall(request('/api/deeplist/stats?period=secret'))).status,400);
 await statsCall(request('/api/deeplist/pair?scope=visitor','DELETE',undefined,{Cookie:cookie,'X-Deeplist-Action':'pair'}));
 assert.ok((await stats()).listeners.every(x=>x.channel!==identity.channel),'Revoked listener is hidden from every ranking');
 assert.equal((await publish(track,visitorHeaders)).status,401);
 const fresh=await(await statsCall(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:cookie,'X-Deeplist-Action':'pair'}))).json();
 statsNow+=10000;await publish({...track,position:0},{Authorization:'Bearer '+fresh.token});
 assert.equal((await stats()).listeners.find(x=>x.channel===identity.channel).totalMs,71000,'Reconnect preserves totals without counting revoked time');
 await statsCall(request('/api/deeplist/pair','DELETE',undefined,{'X-Admin-Key':'correct-admin-key'}));
 const retainedOwner=(await stats()).listeners.find(x=>x.channel==='owner');
 assert.equal(retainedOwner.totalMs,8000,'Disconnecting the main player preserves its recorded ranking');
 assert.equal(retainedOwner.label,'damndeepak');
 const reconnectedOwner=await(await statsCall(request('/api/deeplist/pair','POST',undefined,{'X-Admin-Key':'correct-admin-key'}))).json();
 assert.equal((await stats()).listeners.find(x=>x.channel==='owner').totalMs,8000,'Pairing again before the next snapshot must not hide historical minutes');
 assert.ok(reconnectedOwner.token);
 await statsCall(request('/api/deeplist/pair','DELETE',undefined,{'X-Admin-Key':'correct-admin-key'}));
 const before=statsDB.sqlite.prepare('SELECT SUM(listened_ms) AS total FROM deeplist_listening_months').get().total;
 const {listeningWrites}=await import(statsModule);
 const forbiddenWrites=listeningWrites(statsDB,'owner','revoked',track,statsNow+2000);
 await statsDB.batch(forbiddenWrites);
 assert.equal(statsDB.sqlite.prepare('SELECT SUM(listened_ms) AS total FROM deeplist_listening_months').get().total,before,'Token checks protect every transactional stats write');
} finally {Date.now=realNow;}
console.log('PASS: listening totals, IST month boundary, pause, offline gaps, seeks, stuck playback, concurrent deduplication, ranking, token privacy and revoke/reconnect');

{
// Admin can rename every player, with overrides independent of chat identity.
const adminDB=new DB(),adminEnv={DB:adminDB};
const adminCall=(path,method='GET',body,headers={})=>handleDeeplist(request(path,method,body,headers),adminEnv,isAdmin);
const manage='/api/deeplist/admin/players',adminHeaders={'X-Admin-Key':'correct-admin-key','X-Deeplist-Action':'admin'};
assert.equal((await adminCall(manage)).status,403);
assert.equal((await adminCall(manage,'GET',undefined,{'X-Deeplist-Action':'admin','X-Admin-Key':'wrong'})).status,403);
assert.equal((await adminCall(manage,'GET',undefined,{...adminHeaders,Origin:'https://evil.example'})).status,403);
assert.equal((await adminCall(manage,'GET',undefined,{...adminHeaders,'Sec-Fetch-Site':'cross-site'})).status,403);
let management=await(await adminCall(manage,'GET',undefined,adminHeaders)).json();assert.equal(management.players[0].label,'damndeepak');
const visitorSession=await adminCall('/api/deeplist/me','GET',undefined,{'X-Deeplist-Action':'session'});
const visitorInfo=await visitorSession.json(),visitorCookie=visitorSession.headers.get('Set-Cookie').split(';')[0];
const visitorPair=await(await adminCall('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:visitorCookie,'X-Deeplist-Action':'pair'})).json();
const visitorBearer={Authorization:'Bearer '+visitorPair.token};
await adminCall('/api/deeplist/state','POST',track,visitorBearer);
const mainPair=await(await adminCall('/api/deeplist/pair','POST',undefined,adminHeaders)).json();
await adminCall('/api/deeplist/state','POST',track,{Authorization:'Bearer '+mainPair.token});
const target=manage+'?channel='+visitorInfo.channel;
assert.equal(management.players[0].badge,'king');
assert.equal((await adminCall(target,'PATCH',{name:'Listener',badge:'admin'},adminHeaders)).status,400);
assert.equal((await adminCall(target,'PATCH',{name:'Listener',badge:'queen'},{'X-Deeplist-Action':'admin'})).status,403);
assert.equal((await adminCall(target,'PATCH',{name:'Listener',badge:'queen'},adminHeaders)).status,200);
assert.equal((await(await adminCall('/api/deeplist/listeners')).json()).listeners[0].badge,'queen');
assert.equal((await(await adminCall('/api/deeplist/state?user='+visitorInfo.channel)).json()).badge,'queen');
assert.equal((await adminCall(target,'PATCH',{name:'Listener',badge:''},adminHeaders)).status,200);
assert.equal((await(await adminCall('/api/deeplist/listeners')).json()).listeners[0].badge,'');

for(const name of ['', ' '.repeat(4),'x'.repeat(33),42])assert.equal((await adminCall(target,'PATCH',{name},adminHeaders)).status,400);
assert.equal((await adminCall(manage+'?channel=bad','DELETE',undefined,adminHeaders)).status,400);
assert.equal((await adminCall(target,'PATCH',{name:'not allowed'},{'X-Deeplist-Action':'admin'})).status,403);
assert.equal((await adminCall(manage+'?channel=owner','PATCH',{name:'damndeepak'},adminHeaders)).status,200);
assert.equal((await adminCall(target,'PATCH',{name:'  New   listener  '},adminHeaders)).status,200);
// Even a linked chat nickname cannot overwrite the admin's music-player name.
adminDB.sqlite.exec("INSERT INTO users(id,username) VALUES('linked','Chat nickname'); INSERT INTO deeplist_identity_links(channel_id,user_id) VALUES('"+visitorInfo.channel+"','linked')");
let directory=await(await adminCall('/api/deeplist/listeners')).json();assert.equal(directory.owner.label,'damndeepak');assert.equal(directory.listeners[0].label,'New listener');
let visitorSnapshot=await(await adminCall('/api/deeplist/state?user='+visitorInfo.channel)).json();assert.equal(visitorSnapshot.label,'New listener');
let ranking=await(await adminCall('/api/deeplist/stats')).json();assert.equal(ranking.listeners.find(r=>r.channel===visitorInfo.channel).label,'New listener');
assert.equal((await adminCall(manage+'?channel=owner','PATCH',{name:'Owner renamed'},adminHeaders)).status,200);
directory=await(await adminCall('/api/deeplist/listeners')).json();assert.equal(directory.owner.label,'Owner renamed');
ranking=await(await adminCall('/api/deeplist/stats')).json();assert.equal(ranking.listeners.find(r=>r.channel==='owner').label,'Owner renamed');
management=await(await adminCall(manage,'GET',undefined,adminHeaders)).json();assert.equal(management.players.length,2);assert.ok(!/token_hash|browser_hash/.test(JSON.stringify(management)));assert.ok(!JSON.stringify(management).includes(visitorPair.token));
assert.equal((await adminCall(manage+'?channel=owner','DELETE',undefined,adminHeaders)).status,409);
assert.equal((await adminCall(target,'DELETE',undefined,adminHeaders)).status,200);
assert.equal((await adminCall('/api/deeplist/state','POST',track,visitorBearer)).status,401,'Deleted apps cannot republish');
directory=await(await adminCall('/api/deeplist/listeners')).json();assert.equal(directory.listeners.length,0);assert.equal(directory.totalConnected,0);
assert.equal((await(await adminCall('/api/deeplist/stats')).json()).listeners.length,1);
assert.equal(adminDB.sqlite.prepare('SELECT username FROM users WHERE id=?').get('linked').username,'Chat nickname','Deleting a music player preserves the chat account');
assert.equal((await adminCall(target,'DELETE',undefined,adminHeaders)).status,404);
console.log('PASS: admin authentication, CSRF, owner/visitor rename persistence across directory/state/rankings, validation, token privacy, deletion and app revocation');

}

// Public chronological history needs its own affirmative grant. No backfill.
const historyMe=await call(request('/api/deeplist/me','GET',undefined,browserHeaders));
const historyUser=await historyMe.json();
const historyCookie=historyMe.headers.get('Set-Cookie').split(';')[0];
const pref={Cookie:historyCookie,'X-Deeplist-Action':'previous-sharing'};
const toggle=(enabled,headers=pref)=>call(request('/api/deeplist/previous-sharing','POST',{enabled},headers));
const previous=async()=> (await call(request('/api/deeplist/previous?user='+historyUser.channel))).json();
await call(request('/api/deeplist/pair?scope=visitor','POST',undefined,{Cookie:historyCookie,'X-Deeplist-Action':'pair'}));
assert.equal((await toggle(true)).status,409,'Existing On Repeat recording is required');
assert.equal((await toggle(true,{...pref,Origin:'https://not-example.com'})).status,403);
assert.equal((await toggle(true,{'X-Deeplist-Action':'previous-sharing'})).status,401);
await call(request('/api/deeplist/on-repeat-sharing','POST',{enabled:true},{Cookie:historyCookie,'X-Deeplist-Action':'on-repeat-sharing'}));
const before=Math.floor(Date.now()/1000)-60;
const insert=db.sqlite.prepare('INSERT INTO deeplist_visitor_plays(channel_id,session_id,track_id,name,artist,played_at) VALUES(?,?,?,?,?,?)');
insert.run(historyUser.channel,'before',track.id,'Before public opt-in','Artist',before);
assert.deepEqual(await previous(),{sharing:false,tracks:[]});
await toggle(true);
assert.deepEqual(await previous(),{sharing:true,tracks:[]});
const start=Date.now();
Date.now=()=>start+3000;
try{
 const after=Math.floor(Date.now()/1000)-1;
 insert.run(historyUser.channel,'after',track.id,'After public opt-in','Artist',after);
 insert.run(historyUser.channel,'expired',track.id,'Expired','Artist',after-8*86400);
 assert.deepEqual(await previous(),{sharing:true,tracks:[{name:'After public opt-in',artist:'Artist',played_at:after}]});
 assert.equal((await toggle(false)).status,200);
 assert.deepEqual(await previous(),{sharing:false,tracks:[]});
 await toggle(true);
 assert.deepEqual(await previous(),{sharing:true,tracks:[]},'Re-enabling cannot expose previous public rows');
 await call(request('/api/deeplist/on-repeat-sharing','POST',{enabled:false},{Cookie:historyCookie,'X-Deeplist-Action':'on-repeat-sharing'}));
 assert.deepEqual(await previous(),{sharing:false,tracks:[]});
 assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM deeplist_visitor_plays WHERE channel_id=?').get(historyUser.channel).n,0);
}finally{Date.now=oldNow;}
console.log('PASS: Previous is separate opt-in, cookie/origin protected, no backfill, expiry and immediate revocation');
