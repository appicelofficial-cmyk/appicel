'use strict';
// Render public main locally against the existing read-only fixture backend.
const fs=require('node:fs');const path=require('node:path');const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),target=path.join(root,'.local-board-preview/app');
try{
 const result=spawnSync('git',['show','origin/main:app/page.tsx'],{cwd:root,encoding:'utf8'});
 if(result.status!==0)throw new Error();
 const reference=result.stdout.replaceAll('"../lib/','"../../lib/')
  .replace('ref={containerRef}','ref={containerRef} data-testid="board-viewport"')
  .replace('className="grid"','className="grid" data-testid="board-grid"')
  .replace('<aside className=','<aside data-testid="board-ranking" className=')
  .replace('setPosition({ x: 0, y: 0 });','setPosition({ x: 0, y: 0 }); containerRef.current.setAttribute("data-reference-ready", "true");');
 fs.mkdirSync(path.join(target,'reference-main'),{recursive:true});fs.writeFileSync(path.join(target,'reference-main/page.tsx'),reference);
 fs.mkdirSync(path.join(target,'before-fit'),{recursive:true});
 const before=path.join(target,'before-fit/page.tsx');
 if(!fs.existsSync(before)){
  fs.writeFileSync(before,fs.readFileSync(path.join(root,'app/page.tsx'),'utf8').replaceAll('"../lib/','"../../lib/')
   .replace('liveCoordinates, observeBoardViewport, parseAvailability','liveCoordinates, parseAvailability')
   .replace('return observeBoardViewport(container, boardSize, view => {','return observeBeforeBoardViewport(container, boardSize, view => {')
   .replace('import { supabase }', 'import { observeBoardViewport as observeBeforeBoardViewport } from "../../lib/board-before-fit";\nimport { supabase }'));
  fs.writeFileSync(path.join(root,'.local-board-preview/lib/board-before-fit.ts'),fs.readFileSync(path.join(root,'lib/board.ts')));
 }
 console.log('PASS: main reference and before-change fixture prepared; no production APIs copied');
}catch{console.error('FAIL: fixture reference preparation; details suppressed');process.exitCode=1;}
