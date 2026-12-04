const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const board={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/board.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,{exports:board});
test('remaining count deduplicates coordinates, excludes occupied+held overlap and expires by DB time',()=>{
  const now=Date.parse('2026-10-30T00:00:00Z'), expires_at='2026-10-30T00:01:00Z';
  const snapshot=board.parseAvailability({server_now:new Date(now).toISOString(),
    cells:[{x:0,y:0,expires_at},{x:0,y:0,expires_at},{x:2,y:2,expires_at:'2026-10-29T00:00:00Z'}],
    holds:[{x:0,y:0,expires_at},{x:1,y:1,expires_at},{x:1,y:1,expires_at}]},12345);
  assert.equal(board.boardCounts(snapshot,12345).remaining,1022);
  assert.equal(board.boardCounts(snapshot,12345).held,1);
  assert.equal(board.boardCounts(snapshot,12345+60000).remaining,1024);
  assert.equal(board.boardCounts(snapshot,12345+60000).held,0);
  assert.throws(()=>board.parseAvailability({cells:[],holds:[]},0));
  assert.throws(()=>board.parseAvailability({server_now:new Date(now).toISOString(),cells:[],holds:[{x:32,y:0,expires_at}]},0));
});
test('clamp reaches all four edges at zoom, recenters small boards, and adapts to viewport size',()=>{
  const result=board.clampBoardPosition(9999,-9999,2,1000,800,830);
  assert.equal(result.x,330);assert.equal(result.y,-430);
  assert.equal(board.clampBoardPosition(-9999,9999,2,1000,800,830).x,-330);
  assert.equal(board.clampBoardPosition(-9999,9999,2,1000,800,830).y,430);
  assert.equal(board.clampBoardPosition(9999,9999,.25,1000,800,830).x,0);
  assert.equal(board.clampBoardPosition(9999,9999,2,500,500,830).x,580);
});

const source=ts.createSourceFile('page.tsx',fs.readFileSync('app/page.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['handlePointerDown','handlePointerMove','endBoardPointer','getTouchDistance','handleTouchStart','handleTouchMove','endBoardTouch'];
const fns=[];function visit(node){if(ts.isFunctionDeclaration(node)&&names.includes(node.name?.text))fns.push(node.getText(source));ts.forEachChild(node,visit);}visit(source);
const ui={};vm.runInNewContext(ts.transpileModule(`export function create(ctx:any){
 const {dragRef,pinchRef,position,scale,clampPosition,setPosition,setScale}=ctx;
 ${fns.join('\n')};return {${names.join(',')}};
}`,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:ui});
function controls(){
 const state={dragRef:{current:{active:false,isDragging:false,pointerId:-1,suppressClickUntil:0}},pinchRef:{current:{active:false,distance:0,scale:1}},position:{x:0,y:0},scale:2,
  clampPosition:(x,y,scale=2)=>board.clampBoardPosition(x,y,scale,1000,800,830),setPosition:p=>state.next=p,setScale:s=>state.nextScale=s};
 const capture=new Set();const target={hasPointerCapture:id=>capture.has(id),setPointerCapture:id=>capture.add(id),releasePointerCapture:id=>capture.delete(id)};
 const event=(x,y,type='pointermove')=>({pointerId:1,button:0,clientX:x,clientY:y,type,currentTarget:target});
 return {state,actions:ui.create(state),event,capture};
}
test('pointer drag pans horizontally, captures pointer, suppresses generated click then clears drag',()=>{
 const {state,actions,event,capture}=controls();actions.handlePointerDown(event(100,100,'pointerdown'));
 actions.handlePointerMove(event(900,100));assert.equal(state.next.x,330);assert.equal(capture.has(1),true);
 actions.endBoardPointer(event(900,100,'pointerup'));assert.equal(state.dragRef.current.active,false);
 assert.equal(state.dragRef.current.isDragging,false);assert.ok(state.dragRef.current.suppressClickUntil>Date.now());
 assert.equal(capture.size,0);actions.handlePointerMove(event(0,0));assert.equal(state.next.x,330);
});
test('pointer cancel clears state; touch tap is not suppressed; pinch preserves zoom and ends cleanly',()=>{
 const {state,actions,event}=controls();actions.handlePointerDown(event(100,100,'pointerdown'));
 actions.endBoardPointer(event(100,100,'pointercancel'));assert.equal(state.dragRef.current.active,false);
 const tap=controls();tap.actions.handlePointerDown(tap.event(100,100,'pointerdown'));
 tap.actions.endBoardPointer(tap.event(100,100,'pointerup'));tap.actions.endBoardTouch({type:'touchend',touches:[]});
 assert.equal(tap.state.dragRef.current.suppressClickUntil,0);
 const pinch=controls();pinch.actions.handleTouchStart({touches:[{clientX:0,clientY:0},{clientX:100,clientY:0}]});
 pinch.actions.handleTouchMove({touches:[{clientX:0,clientY:0},{clientX:150,clientY:0}],preventDefault:()=>{}});
 assert.equal(pinch.state.nextScale,3);pinch.actions.endBoardTouch({type:'touchend',touches:[]});assert.equal(pinch.state.pinchRef.current.active,false);
});
