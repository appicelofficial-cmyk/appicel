const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
function load(path,deps={}){const e={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:e,require:n=>deps[n]});return e;}
const expiry=load('lib/cell-expiry.ts');const {cellPresentation}=load('lib/cell-presentation.ts',{'./cell-expiry':expiry});
const {startEditorSession}=load('lib/editor-session.ts');
test('one-hour boundaries, UTC legacy values, ending priority and minute rounding',()=>{
 const start=Date.parse('2026-11-16T00:00:00Z'),hour=3600000;
 const cell={expires_at:'2026-11-17T00:00:00',rental_days:1};
 assert.equal(cellPresentation(cell,start).fresh,true);
 assert.equal(cellPresentation(cell,start+hour-1).fresh,true);
 assert.equal(cellPresentation(cell,start+hour).fresh,false);
 assert.equal(cellPresentation(cell,start+23*hour-1).ending,false);
 assert.equal(cellPresentation(cell,start+23*hour).ending,true);
 assert.equal(cellPresentation(cell,start+23*hour).minutes,60);
 assert.equal(cellPresentation(cell,start+24*hour-1).minutes,1);
 assert.equal(cellPresentation(cell,start+24*hour).ending,false);
 const overlap={expires_at:new Date(start+hour).toISOString(),rental_days:1/24};
 assert.equal(cellPresentation(overlap,start).ending,true);assert.equal(cellPresentation(overlap,start).fresh,false);
 const css=fs.readFileSync('app/globals.css','utf8');
 assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));assert.match(css,/\.cell-frame::before, \.cell-ending \{ animation: none !important/);
 assert.doesNotMatch(css,/\.cell-ending\s*\{[^}]*opacity/);
});
test('visible 15s delay, hidden suspension, renewal, hard cap and cleanup',async()=>{
 let now=1000,visible=true,tick;const sent=[],states=[];
 const flush=()=>new Promise(r=>setImmediate(r));
 const stop=startEditorSession('slot','token',{now:()=>now,visible:()=>visible,initialize:async()=>{},
  send:async body=>{sent.push(body);return {status:sent.length===3?'limit':'editing'}},update:r=>states.push(r),every:f=>{tick=f;return ()=>{}}});
 await flush();now+=14999;tick();await flush();assert.equal(sent.length,0);
 now++;tick();await flush();assert.equal(sent.length,1);
 visible=false;now+=15000;tick();await flush();assert.equal(sent.length,1);
 visible=true;tick();now+=15000;tick();await flush();assert.equal(sent.length,2);
 now+=15000;tick();await flush();assert.equal(states.at(-1).status,'limit');
 now+=15000;tick();await flush();assert.equal(sent.length,3);
 stop();await flush();assert.equal(sent.at(-1).release,true);
});
test('closing while acquisition is in flight releases after its late response',async()=>{
 let now=0,tick,resolve;const sent=[];
 const stop=startEditorSession('slot','token',{now:()=>now,visible:()=>true,initialize:async()=>{},send:body=>{sent.push(body);return body.release?Promise.resolve({status:'released'}):new Promise(r=>resolve=r)},update:()=>assert.fail('closed state update'),every:f=>{tick=f;return()=>{}}});
 await new Promise(r=>setImmediate(r));now=15000;tick();stop();resolve({status:'editing'});await new Promise(r=>setImmediate(r));
 assert.equal(sent.filter(s=>s.release).length,2);
});

test('hidden time before initial 15 seconds never counts toward acquisition',async()=>{
 let now=0,visible=true,tick;const sent=[];const flush=()=>new Promise(r=>setImmediate(r));
 const stop=startEditorSession('slot','token',{now:()=>now,visible:()=>visible,initialize:async()=>{},send:async b=>{sent.push(b);return {status:'editing'}},update:()=>{},every:f=>{tick=f;return()=>{}}});
 await flush();now=10000;visible=false;tick();now=90000;visible=true;tick();await flush();assert.equal(sent.length,0);
 now=104999;tick();await flush();assert.equal(sent.length,0);now++;tick();await flush();assert.equal(sent.length,1);stop();
});
