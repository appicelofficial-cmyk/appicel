'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('lib/board.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function harness(){
 const board={},frames=new Map(),listeners=new Map();let id=0,resolveFonts;let styles={display:'block',overflow:'visible'};
 const document={readyState:'loading',fonts:{ready:new Promise(resolve=>{resolveFonts=resolve;})}};
 let observer;
 const window={addEventListener:(name,cb)=>listeners.set(name,cb),removeEventListener:(name,cb)=>{if(listeners.get(name)===cb)listeners.delete(name);}};
 vm.runInNewContext(code,{exports:board,document,window,Promise,getComputedStyle:()=>styles,
  requestAnimationFrame:cb=>{frames.set(++id,cb);return id;},cancelAnimationFrame:id=>frames.delete(id),
  ResizeObserver:class{constructor(cb){observer=this;this.callback=cb;}observe(){}disconnect(){this.disconnected=true;}},
 });
 const viewport={clientWidth:1366,clientHeight:900};const fits=[];let resizeCount=0;
 const stop=board.observeBoardViewport(viewport,830,view=>fits.push(view),()=>resizeCount++);
 return {board,viewport,frames,listeners,fits,stop,document,resolveFonts,observer:()=>observer,resizeCount:()=>resizeCount,
  styled:()=>{styles={display:'flex',overflow:'hidden'};},
  tick:()=>{const pending=[...frames.values()];frames.clear();pending.forEach(cb=>cb());},
 };
}
test('32x32 initial view uses main scale and centered origin without a new padding rule or scale cap',()=>{
 const {board,stop}=harness();stop();
 for(const [width,height] of [[1110,622],[390,574],[320,460],[700,230],[2304,1200]]){
  const view=board.initialBoardView(width,height,830);assert.equal(view.scale,Math.min(width/830,height/830)*0.96);assert.equal(view.position.x,0);assert.equal(view.position.y,0);
 }
 assert.equal(board.initialBoardView(0,500,830),null);
});
test('initial fitting waits for assets, applied CSS and stable final viewport dimensions, then never refits',async()=>{
 const h=harness();assert.equal(h.frames.size,0);h.listeners.get('load')();await Promise.resolve();assert.equal(h.frames.size,0);
 h.resolveFonts();await Promise.resolve();h.tick();h.tick();assert.equal(h.fits.length,0,'unstyled geometry rejected');
 h.styled();h.viewport.clientWidth=1110;h.viewport.clientHeight=622;h.observer().callback();h.tick();assert.equal(h.fits.length,0);
 h.viewport.clientHeight=600;h.observer().callback();h.tick();assert.equal(h.fits.length,0);h.tick();assert.equal(h.fits.length,1);
 assert.equal(h.fits[0].scale,h.board.initialBoardView(1110,600,830).scale);
 for(let i=0;i<5;i++){h.observer().callback();h.listeners.get('resize')();h.tick();}
 assert.equal(h.fits.length,1);assert.equal(h.resizeCount(),10);assert.equal(h.frames.size,0);
 h.stop();assert.ok(h.observer().disconnected);assert.equal(h.listeners.size,0);
});
test('unmount/Strict Mode cleanup prevents stale font promises and animation frames from fitting',async()=>{
 const h=harness();h.listeners.get('load')();h.stop();h.resolveFonts();await Promise.resolve();assert.equal(h.frames.size,0);assert.equal(h.fits.length,0);
 const pending=harness();pending.document.readyState='complete';pending.listeners.get('load')();pending.resolveFonts();await Promise.resolve();pending.styled();pending.tick();pending.stop();assert.equal(pending.frames.size,0);assert.equal(pending.fits.length,0);
});
test('fitting reacts only to view-mode changes, independent of polling data',()=>{
 const source=ts.createSourceFile('page.tsx',fs.readFileSync('app/page.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let fits=0;
 function visit(node){
  if(ts.isCallExpression(node)&&node.expression.getText(source)==='useEffect'&&node.arguments[0].getText(source).includes('observeBoardViewport')){
   fits++;assert.equal(node.arguments[1].getText(source),'[oneHandActive]');
  }ts.forEachChild(node,visit);
 }visit(source);assert.equal(fits,1);
});

test('one-hand mode suspends fitting, and returning to the board preserves its zoom and pan',()=>{
 const source=ts.createSourceFile('page.tsx',fs.readFileSync('app/page.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let effect;
 function visit(n){if(ts.isCallExpression(n)&&n.expression.getText(source)==='useEffect'&&n.arguments[0].getText(source).includes('observeBoardViewport'))effect=n.arguments[0].getText(source);ts.forEachChild(n,visit);}visit(source);
 const result={};vm.runInNewContext(ts.transpileModule(`export function setup(ctx:any){const {oneHandActive,containerRef,boardSize,boardFittedRef,scaleRef,setScale,setPosition,setBoardReady,observeBoardViewport,clampBoardPosition}=ctx;return (${effect})();}`,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:result});
 let fit,started=0,scale=1,position={x:0,y:0};const ctx={oneHandActive:true,containerRef:{current:{clientWidth:390,clientHeight:574}},boardSize:830,boardFittedRef:{current:false},scaleRef:{current:1},setScale:v=>scale=v,setPosition:v=>position=typeof v==='function'?v(position):v,setBoardReady:()=>{},clampBoardPosition:(x,y)=>({x,y}),observeBoardViewport:(_el,_size,onFit)=>{started++;fit=onFit;return()=>{};}};
 result.setup(ctx);assert.equal(started,0);
 ctx.oneHandActive=false;result.setup(ctx);fit({scale:0.4,position:{x:0,y:0}});assert.equal(scale,0.4);
 scale=2;ctx.scaleRef.current=2;position={x:80,y:-90};ctx.oneHandActive=true;result.setup(ctx);assert.equal(started,1);
 ctx.oneHandActive=false;result.setup(ctx);fit({scale:0.4,position:{x:0,y:0}});assert.equal(scale,2);assert.deepEqual(position,{x:80,y:-90});
});
