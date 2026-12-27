const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const jsx = require('react/jsx-runtime');
const i18n = require('./helpers/load-video-ts.cjs')()('lib/i18n.ts');

const compile = code => ts.transpileModule(code, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
} }).outputText;
const expiry = {};
vm.runInNewContext(compile(fs.readFileSync('lib/cell-expiry.ts','utf8')),{exports:expiry,Date});
const board={};vm.runInNewContext(compile(fs.readFileSync('lib/board.ts','utf8')),{exports:board,Date});
const pageText = fs.readFileSync('app/page.tsx','utf8');
const ast = ts.createSourceFile('page.tsx',pageText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const stateNames=[];
function visit(node) {
  if(ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) &&
    ts.isCallExpression(node.initializer) && node.initializer.expression.getText(ast)==='useState')
    stateNames.push(node.name.elements[0].getText(ast));
  ts.forEachChild(node,visit);
}
visit(ast);
const now=Date.parse('2026-10-30T12:00:00Z');
const active={id:'active',x:1,y:1,title:'ACTIVE_TITLE',expires_at:'2026-10-30T12:00:01',image_url:'active.png'};
const expired={id:'expired',x:0,y:0,title:'EXPIRED_TITLE',expires_at:'2026-10-30T12:00:00',image_url:'expired.png'};

function render(overrides={}) {
  const changes={}, effects=[], timers=new Map(), listeners=new Map(), queries=[];
  const context={availability:{server_now:new Date(now).toISOString(),receivedAt:now,cells:[],holds:[]},nowTime:now,cells:[expired,active],pvRanking:[{cell:expired,count:10},{cell:active,count:1}],...overrides};
  const react={
    useState:initial=>{
      const name=stateNames[react.index++];
      return [name in context?context[name]:typeof initial==='function'?initial():initial,
        value=>{changes[name]=value;}];
    }, index:0,
    useRef:value=>({current:value}),
    useEffect:callback=>effects.push(callback),
  };
  const browser={visibilityState:'visible',
    addEventListener:(event,callback)=>listeners.set(event,callback),
    removeEventListener:event=>listeners.delete(event)};
  const supabase={from:table=>{
    const query={};
    for(const method of ['select','gt','gte','lte','order','range']) query[method]=(...args)=>{
      queries.push({table,method,args});return query;
    };
    // No delete/write methods: accidental browser mutations fail this harness.
    query.then=resolve=>resolve({data:[],error:null});
    return query;
  }};
  class Clock extends Date { static now(){return now;} }
  const exports={};
  vm.runInNewContext(compile(pageText),{
    exports,Date:Clock,console,
    fetch:async url=>({ok:true,json:async()=>url.includes("board-availability")?{server_now:new Date(now).toISOString(),cells:[],holds:[]}:{status:"none"}}),
    window:browser,document:browser,
    setInterval:(callback,ms)=>{timers.set(ms,callback);return ms;},
    clearInterval:ms=>timers.delete(ms),
    setTimeout:()=>1,clearTimeout:()=>{},
    require:name=>{
      if(name==='../lib/language-client')return {useLanguage:()=>({locale:context.locale||'ja',t:(s,v)=>i18n.translateUi(context.locale||'ja',s,v)}),LanguageSelector:()=>null,TranslationNotice:()=>null,PublicText:()=>null};
      if(name==='./components/CellVideo')return {default:()=>null};
      if(name==='./components/SiteMenu')return {default:()=>null};
      if(name==='./components/AnnouncementBar')return {default:()=>null};
      if(name==='./components/MaintenanceNotice')return {default:()=>null};
      if(name==='./components/CampaignOffer')return {default:()=>null};
      if(name==='../lib/campaign-client')return {useReleaseCampaign:()=>({campaign:{enabled:false,version:0},campaignError:false,refreshCampaign:async()=>{}})};
      if(name==='../lib/release-campaign')return require('./helpers/load-video-ts.cjs')()('lib/release-campaign.ts');
      if(name==='../lib/video-policy')return {};
      if(name==='../lib/video-upload-client')return {};
      if(name==='../lib/image-upload-client')return {};
      if(name==='react')return react;
      if(name==='react/jsx-runtime')return jsx;
      if(name==='../lib/cell-expiry')return expiry;
      if(name==='../lib/board')return board;
      if(name==='../lib/cell-presentation') {const e={};vm.runInNewContext(compile(fs.readFileSync('lib/cell-presentation.ts','utf8')),{exports:e,require:()=>expiry});return e;}
      if(name==='../lib/editor-session') {const e={};vm.runInNewContext(compile(fs.readFileSync('lib/editor-session.ts','utf8')),{exports:e});return e;}
      if(name==='../lib/supabase')return {supabase};
      if(name==='../lib/plans'||name==='../lib/money')return require('./helpers/load-video-ts.cjs')()('lib/'+name.split('/').at(-1)+'.ts');
      if(name==='../lib/post-text')return require('./helpers/load-video-ts.cjs')()('lib/post-text.ts');
      if(name==='../lib/post-links')return {};
      if(name.startsWith('react-icons/') || name==='react-easy-crop')return new Proxy({}, {get:()=>()=>null});
      throw Error(`Unexpected import: ${name}`);
    },
  });
  return {tree:exports.default(),changes,effects,timers,listeners,queries,browser};
}
function nodes(tree,out=[]) {
  if(Array.isArray(tree)){for(const child of tree)nodes(child,out);return out;}
  if(tree && typeof tree==='object' && tree.props){out.push(tree);nodes(tree.props.children,out);}
  return out;
}
const texts=tree=>JSON.stringify(nodes(tree).map(node=>node.props.children).filter(v=>typeof v==='string'));

test('one-hand mode reflows the same 1024 coordinates into four columns without intercepting native scrolling',async()=>{
 const result=render({oneHandMode:true,mobileViewport:true,boardReady:false});
 const all=nodes(result.tree),grid=all.find(n=>n.props['data-testid']==='board-grid');
 assert.equal(grid.props.style.gridTemplateColumns,'repeat(4, minmax(0, 1fr))');
 assert.equal(grid.props.style.transform,'none');assert.equal(grid.props.style.visibility,'visible');
 const viewport=all.find(n=>n.props['data-testid']==='board-viewport');
 assert.equal(viewport.props['aria-busy'],false);assert.equal(viewport.props.style.pointerEvents,undefined);
 assert.equal(viewport.props.style.touchAction,'pan-y pinch-zoom');
 for(const name of ['onTouchStart','onTouchMove','onTouchEnd','onPointerDown','onPointerMove','onWheel'])assert.equal(viewport.props[name],undefined);
 const cells=all.filter(n=>n.props['data-cell']);assert.equal(cells.length,1024);
 assert.equal(new Set(cells.map(n=>n.props['data-cell'])).size,1024);
 assert.equal(cells[0].props['data-cell'],'1,1');assert.equal(cells[1023].props['data-cell'],'31,31');
 for(const cell of cells){assert.equal(cell.props.style.aspectRatio,'1 / 1');assert.equal(cell.props.style.width,'100%');}
 assert.equal(all.find(n=>n.type==='img'&&n.props.src==='active.png').props.loading,'lazy');
 await cells.find(n=>n.props['data-cell']==='4,0').props.onClick();assert.deepEqual({...result.changes.createCell},{x:4,y:0});
});

test('one-hand mode places new posts before older long-duration posts and leaves empty cells after them',()=>{
 const posted=[
  {...active,id:'old-long',x:0,y:0,created_at:'2026-10-29T00:00:00',expires_at:'2026-11-28T00:00:00Z',rental_days:30},
  {...active,id:'new-short',x:20,y:20,created_at:'2026-10-30T11:59:00Z',expires_at:'2026-10-31T11:59:00Z',rental_days:1},
  {...active,id:'legacy',x:12,y:12,expires_at:'2026-10-31T11:58:00',rental_days:1},
  {...expired,id:'expired-new',created_at:'2026-10-30T11:59:59Z'},
 ];
 const mobile=nodes(render({oneHandMode:true,mobileViewport:true,cells:posted}).tree).filter(n=>n.props['data-cell']);
 assert.deepEqual(mobile.slice(0,4).map(n=>n.props['data-cell']),['20,20','12,12','0,0','1,0']);
 assert.equal(new Set(mobile.map(n=>n.props['data-cell'])).size,1024);
 const normal=nodes(render({cells:posted}).tree).filter(n=>n.props['data-cell']);
 assert.deepEqual(normal.slice(0,4).map(n=>n.props['data-cell']),['0,0','1,0','2,0','3,0']);
});

test('desktop retains the normal board even when the saved mobile mode is enabled',()=>{
 const all=nodes(render({oneHandMode:true,mobileViewport:false}).tree);
 const grid=all.find(n=>n.props['data-testid']==='board-grid');
 assert.equal(grid.props.style.gridTemplateColumns,'repeat(32, 24px)');
 assert.equal(typeof all.find(n=>n.props['data-testid']==='board-viewport').props.onTouchMove,'function');
});

test('UTC wall timestamps and explicit offsets expire at the same instant',()=>{
  for(const value of ['2026-10-30T12:00:00','2026-10-30T12:00:00Z','2026-10-30T21:00:00+09:00']) {
    assert.equal(expiry.cellExpiryTime(value),now);
    assert.equal(expiry.isActiveCell({expires_at:value},now),false);
    assert.equal(expiry.isActiveCell({expires_at:value},now-1),true);
  }
  for(const value of [null,undefined,'','invalid'])assert.equal(expiry.isActiveCell({expires_at:value},now),false);
});

test('full page excludes expired images, details and notice, and has no separate ranking panel',()=>{
  const result=render({selectedCell:expired,cellNotice:'EXPIRED_NOTICE',cellNoticeCell:expired});
  const all=nodes(result.tree);
  assert.equal(all.some(node=>node.type==='img' && node.props.src==='expired.png'),false);
  assert.equal(all.some(node=>node.type==='img' && node.props.src==='active.png'),true);
  assert.doesNotMatch(texts(result.tree),/EXPIRED_TITLE|EXPIRED_NOTICE/);
  assert.equal(all.some(node=>node.props['data-testid']==='board-ranking'),false);
  const close=result.effects.find(fn=>fn.toString().includes('setCommentBody'));
  close();assert.equal(result.changes.selectedCell,null);
  assert.deepEqual(Array.from(result.changes.comments),[]);
});

test('expiry tick closes details and PV browsing retains posts beyond the former TOP20',()=>{
  const live=render({selectedCell:active});
  assert.equal(nodes(live.tree).some(node=>node.props.className?.includes('fixed inset-0')),true);
  const ranking=Array.from({length:21},(_,index)=>({cell:{...active,id:`rank-${index}`,x:index,y:0,title:`RANK_${index}`,expires_at:'2026-10-31T00:00:00Z'},count:21-index}));
  const result=render({oneHandMode:true,mobileViewport:true,oneHandSort:'pv',nowTime:now+1000,selectedCell:active,cells:[expired,...ranking.map(r=>r.cell)],pvRanking:ranking});
  assert.equal(nodes(result.tree).some(node=>node.props.className?.includes('fixed inset-0')),false);
  const coordinates=nodes(result.tree).filter(n=>n.props['data-cell']).map(n=>n.props['data-cell']);
  assert.deepEqual(coordinates.slice(0,21),ranking.map(r=>r.cell.x+',0'));
  assert.doesNotMatch(texts(result.tree),/EXPIRED_TITLE/);
});

test('PV order uses counts then newest posts, excludes expired cells and preserves coordinate actions',async()=>{
 const newer={...active,id:'newer',x:20,y:20,created_at:'2026-10-30T11:59:00Z',expires_at:'2030-01-01T00:00:00Z'},
  older={...active,id:'older',x:4,y:0,created_at:'2026-10-30T10:00:00Z',expires_at:'2030-01-01T00:00:00Z'},
  zero={...active,id:'zero',x:8,y:0,created_at:'2026-10-30T11:59:30Z',expires_at:'2030-01-01T00:00:00Z'};
 const result=render({oneHandMode:true,mobileViewport:true,oneHandSort:'pv',cells:[newer,older,zero,expired],pvRanking:[{cell:newer,count:3},{cell:older,count:3},{cell:expired,count:100}]});
 const ordered=nodes(result.tree).filter(n=>n.props['data-cell']);
 assert.deepEqual(ordered.slice(0,4).map(n=>n.props['data-cell']),['20,20','4,0','8,0','0,0']);
 await ordered[1].props.onClick();assert.equal(result.changes.selectedCell.id,'older');
 assert.equal(nodes(result.tree).filter(n=>n.props['data-testid']==='cell-pv').length,3);
});

test('expired coordinate opens the create form even when an expired row remains in state',async()=>{
  const result=render();
  const clickTargets=nodes(result.tree).filter(node=>node.type==='div' && typeof node.props.onClick==='function');
  assert.equal(clickTargets.length,1024);
  await clickTargets[0].props.onClick();
  assert.deepEqual({...result.changes.createCell},{x:0,y:0});
});

test('clock makes no network calls; polling/focus use SELECT only and dispose all timers/listeners',async()=>{
  const result=render();
  assert.doesNotMatch(pageText,/deleteExpiredCells|\.delete\s*\(/);
  const start=result.effects.find(fn=>fn.toString().includes('refreshTimer'));
  const dispose=start();
  assert.deepEqual([...result.timers.keys()].sort((a,b)=>a-b),[1000,15000]);
  result.timers.get(1000)();assert.equal(result.queries.length,0);
  result.timers.get(15000)();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(result.queries.filter(q=>q.method==='select').length,2);
  assert.equal(result.queries.some(q=>q.table==='cells' && q.method==='gt' && q.args[0]==='expires_at'),true);
  result.browser.visibilityState='hidden';
  const before=result.queries.length;
  result.timers.get(15000)();assert.equal(result.queries.length,before);
  result.browser.visibilityState='visible';
  result.listeners.get('focus')();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(result.queries.filter(q=>q.method==='select').length,4);
  dispose();assert.equal(result.timers.size,0);assert.equal(result.listeners.size,0);
});

test('selecting a different empty cell keeps all form inputs and leaves choosing mode',async()=>{
 const result=render({createCell:{x:0,y:0},choosingAnotherCell:true,title:'draft title',description:'draft body',links:[{link_url:'https://example.com'}],imageFiles:['file'],imagePreviews:['preview']});
 const target=nodes(result.tree).find(n=>n.props['data-cell']==='2,0');await target.props.onClick();
 assert.deepEqual({...result.changes.createCell},{x:2,y:0});assert.equal(result.changes.choosingAnotherCell,false);
 for(const name of ['title','description','links','imageFiles','imagePreviews','croppedAreaPixels'])assert.equal(name in result.changes,false);
});
test('board uses corrected DB time for fresh and ending classes and payment holds override editors',()=>{
 const end=new Date(now+24*3600000).toISOString();
 const fresh={...active,expires_at:end,rental_days:1};
 const result=render({cells:[fresh],nowTime:now-86400000,availability:{server_now:new Date(now).toISOString(),receivedAt:now-86400000,cells:[],holds:[{x:2,y:0,expires_at:end}],editors:[{x:2,y:0,expires_at:end},{x:3,y:0,expires_at:end}]}});
 const all=nodes(result.tree);
 assert.ok(all.find(n=>n.props['data-cell']==='1,1').props.className.includes('cell-new'));
 assert.equal(all.find(n=>n.props['data-cell']==='2,0').props.title,'決済手続き中');
 assert.equal(all.find(n=>n.props['data-cell']==='3,0').props.title,'ほかのユーザーが編集中');
 assert.ok(JSON.stringify(result.tree).includes('残り1023/1024'));
 const ending=render({cells:[{...fresh,expires_at:new Date(now+3600000).toISOString(),is_premium:true}],selectedCell:{...fresh,expires_at:new Date(now+3600000).toISOString()}});
 assert.ok(nodes(ending.tree).find(n=>n.props['data-cell']==='1,1').props.className.includes('cell-ending'));
 assert.ok(JSON.stringify(ending.tree).includes('残り60分'));
});

test('both frames lose the fresh class exactly one hour after posting', () => {
  const hour = 3600000;
  const expires_at = new Date(now + 24 * hour).toISOString();
  const cells = [
    {...active, x:1, y:1, expires_at, rental_days:1, is_premium:false},
    {...active, x:2, y:1, expires_at, rental_days:1, is_premium:true},
  ];
  for (const [elapsed, fresh, ending] of [[hour - 1,true,false],[hour,false,false],[23 * hour,false,true]]) {
    const {tree} = render({cells, nowTime:now + elapsed});
    for (const coordinate of ['1,1','2,1']) {
      const frame = nodes(tree).find(node => node.props['data-cell'] === coordinate);
      assert.equal(frame.props.className.includes('cell-new'), fresh);
      assert.equal(frame.props.className.includes('cell-ending'), ending);
    }
  }
});
