'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');

// Execute the actual handlers, including browser touch/pointer interleaving.
const source=ts.createSourceFile('page.tsx',fs.readFileSync(process.env.BOARD_GESTURE_SOURCE||'app/page.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['handlePointerDown','handlePointerMove','endBoardPointer','getTouchDistance','handleTouchStart','handleTouchMove','endBoardTouch'];
const handlers=[];
function visit(n){if(ts.isFunctionDeclaration(n)&&names.includes(n.name?.text))handlers.push(n.getText(source));ts.forEachChild(n,visit);}
visit(source);assert.equal(handlers.length,names.length);
const exportsUI={};
vm.runInNewContext(ts.transpileModule(`export function setup(){
 let position={x:0,y:0},scale=2;
 const dragRef={current:{active:false,pointerId:-1,suppressClickUntil:0,isDragging:false,startX:0,startY:0,lastX:0,lastY:0}};
 const pinchRef={current:{active:false,distance:0,scale:1}};
 function clampPosition(x:number,y:number,s=scale){const max=(830*s-390)/2;return {x:Math.max(-max,Math.min(max,x)),y:Math.max(-max,Math.min(max,y))};}
 function setPosition(value:any){position=value;}
 function setScale(value:number){scale=value;}
 ${handlers.join('\n')}
 return {${names.join(',')},view:()=>({position,scale}),drag:()=>dragRef.current,pinch:()=>pinchRef.current};
}`,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exportsUI,Date});
const touches=(...points)=>({touches:points.map(([clientX,clientY])=>({clientX,clientY})),type:'touchend',preventDefault(){}});
function pointer(pointerType='mouse',x=100,y=100,type='pointerdown',host){return {pointerType,pointerId:1,button:0,clientX:x,clientY:y,type,currentTarget:host,target:host};}
function host(){const capture=new Set();return {hasPointerCapture:id=>capture.has(id),setPointerCapture:id=>capture.add(id),releasePointerCapture:id=>capture.delete(id)};}

test('single finger pans even when browser touch pointer events interleave',()=>{
 const h=exportsUI.setup(),el=host();h.handlePointerDown(pointer('touch',100,100,'pointerdown',el));h.handleTouchStart(touches([100,100]));
 h.handlePointerMove(pointer('touch',140,150,'pointermove',el));
 h.endBoardPointer({...pointer('touch',140,150,'lostpointercapture',el),target:{}});
 h.handleTouchMove(touches([140,150]));assert.equal(h.view().position.x,40);assert.equal(h.view().position.y,50);
 h.handleTouchMove(touches([160,170]));assert.equal(h.view().position.x,60);
 h.endBoardTouch(touches());assert.ok(h.drag().suppressClickUntil>Date.now());
});
test('pinch transitions directly to one-finger pan without lifting the remaining finger',()=>{
 const h=exportsUI.setup();h.handleTouchStart(touches([100,100]));h.handleTouchStart(touches([100,100],[200,100]));
 h.handleTouchMove(touches([50,100],[250,100]));assert.equal(h.view().scale,4);
 h.endBoardTouch(touches([50,100]));h.handleTouchMove(touches([80,120]));
 assert.equal(h.view().position.x,30);assert.equal(h.view().position.y,20);
});
test('tap stays selectable, drag is bounded, and cancellation allows the next gesture',()=>{
 const h=exportsUI.setup();h.handleTouchStart(touches([100,100]));h.handleTouchMove(touches([102,101]));h.endBoardTouch(touches());assert.equal(h.drag().suppressClickUntil,0);
 h.handleTouchStart(touches([100,100]));h.handleTouchMove(touches([10000,10000]));assert.equal(h.view().position.x,635);
 h.endBoardTouch({...touches([10000,10000]),type:'touchcancel'});assert.equal(h.drag().active,false);
 h.handleTouchStart(touches([100,100]));h.handleTouchMove(touches([80,80]));assert.equal(h.view().position.x,615);
});
test('mouse drag survives a bubbling capture transfer but ends on actual viewport capture loss',()=>{
 const h=exportsUI.setup(),el=host();h.handlePointerDown(pointer('mouse',100,100,'pointerdown',el));h.handlePointerMove(pointer('mouse',120,100,'pointermove',el));
 h.endBoardPointer({...pointer('mouse',120,100,'lostpointercapture',el),target:{}});
 h.handlePointerMove(pointer('mouse',150,100,'pointermove',el));assert.equal(h.view().position.x,50);
 h.endBoardPointer(pointer('mouse',150,100,'lostpointercapture',el));assert.equal(h.drag().active,false);
});
