const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
class Element {
 constructor(){this.handlers={};this.children=[];this.open=false;this.disabled=true;this.textContent='';this.value='';}
 addEventListener(type,fn){this.handlers[type]=fn;}
 replaceChildren(){this.children=[];}
 append(node){this.children.push(node);}
}
const nodes=Object.fromEntries(['previousPanel','previousTracks','previousStatus','previousShare','previousShareStatus','channelSelect'].map(id=>[id,new Element()]));
const document=new Element();
document.getElementById=id=>nodes[id];
document.createElement=()=>new Element();
let shared=false;
const calls=[];
const fetch=async(url,opts)=>{
 calls.push(url);
 if(url.endsWith('previous-sharing')){
  if(opts.method==='POST')shared=JSON.parse(opts.body).enabled;
  return {ok:true,json:async()=>({paired:true,repeat:true,sharing:shared})};
 }
 return {ok:true,json:async()=>shared?{sharing:true,tracks:[{name:'<test>',artist:'Artist',played_at:1}]}:{sharing:false,tracks:[]}};
};
vm.runInNewContext(fs.readFileSync('public/deeplist-previous.js','utf8'),{Intl,Date,document,fetch,AbortSignal});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 assert.deepEqual(calls,[],'closed Previous panel must not request history');
 nodes.channelSelect.value='demo';nodes.previousPanel.open=true;nodes.previousPanel.handlers.toggle();
 await tick();
 assert.equal(nodes.previousStatus.textContent,'This listener has not shared their history.');
 await nodes.previousShare.handlers.click();
 assert.equal(nodes.previousShare.textContent,'Stop sharing Previous');
 assert.match(nodes.previousTracks.children[0].textContent,/<test> · Artist/);
 assert.match(nodes.previousTracks.children[0].textContent,/05:30:01 IST/);
 await nodes.previousShare.handlers.click();
 assert.equal(nodes.previousTracks.children.length,0);
 console.log('PASS: closed loading, public consent toggle, safe text and IST seconds');
})().catch(e=>{console.error(e);process.exitCode=1;});
