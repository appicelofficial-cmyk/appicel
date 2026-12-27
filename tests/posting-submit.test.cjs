const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real UI submit functions, extracted with the TypeScript AST.
// No React render, browser, uploads or payment connections are made.
const source = ts.createSourceFile('page.tsx', fs.readFileSync('app/page.tsx', 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'saveCell') {
    functions.push(node.getText(source));
  }
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(functions.length, 1);
const setters = ['setCreateCell', 'setTitle', 'setAuthor', 'setLinkType', 'setLinkUrl',
  'setDescription', 'setDeletePassword', 'setSelectedPlanId', 'setCommentsDisabled',
  'setImageFiles', 'setImagePreviews', 'setLinks', 'setCrop', 'setZoom', 'setCroppedAreaPixels'];
const dependencies = ['videoFile','videoChecking','videoDraftRef','uploadPostVideo','setVideoError','setVideoProgress','clearVideo','editingSlotId', 'setChoosingAnotherCell', 'createCell', 'savingCellRef', 'setIsSavingCell', 'PLANS', 'selectedPlanId',
  'title', 'author', 'description', 'imageFiles', 'imagePreviews', 'croppedAreaPixels',
  'links', 'validatePostLinks', 'getCroppedImage', 'deletePassword', 'getViewerId',
  'commentsDisabled', 'checkoutDraftRef','refreshCheckout','crypto', 'fetch', 'alert', 'window', 'fetchCells', 'fetchPvRanking', ...setters];
dependencies.push('campaign','campaignQuote','CAMPAIGN_UNAVAILABLE','refreshCampaign','t','locale','uploadCellImage','readPostingResponse','validatePostText');
const exportsUI = {};
vm.runInNewContext(ts.transpileModule(`export function createSubmitter(context: any) {
  const { ${dependencies.join(',')} } = context;
  ${functions.join('\n')}
  return saveCell;
}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
{ exports: exportsUI, FormData, console: { error: () => {} } });
const exportsLinks = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/post-links.ts', 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsLinks, URL });

function setup(planId, imageCount, failAt) {
  const state = { requests: [], messages: [], resets: [], busy: [] };
  const error = '回数が多くなっています。123秒後に再度お試しください。';
  const context = {
    validatePostText:require('./helpers/load-video-ts.cjs')()('lib/post-text.ts').validatePostText,
    campaign:{enabled:false,version:0},campaignQuote:s=>({version:s.version,amountMinor:s.enabled?0:100}),CAMPAIGN_UNAVAILABLE:'料金未確認',refreshCampaign:async()=>{},
    t:value=>String(value),locale:'ja',
    videoFile:null,videoChecking:false,videoDraftRef:{current:null},uploadPostVideo:async()=>{state.videoUploads=(state.videoUploads||0)+1;return "11111111-1111-4111-8111-111111111111";},setVideoError:e=>state.videoError=e,setVideoProgress:()=>{},clearVideo:()=>{},
    editingSlotId:'11111111-1111-4111-8111-111111111111',setChoosingAnotherCell:v=>state.choosing=v,checkoutDraftRef:{current:null},refreshCheckout:async()=>{},crypto:require('node:crypto'),createCell: { x: 1, y: 1 }, savingCellRef: { current: false },
    setIsSavingCell: value => state.busy.push(value),
    PLANS: { normal_1d: { descriptionMax: 200, imageMax: 2 }, premium_1d: { descriptionMax: 500, imageMax: 5 } },
    selectedPlanId: planId, title: '入力したタイトル', author: '投稿者', description: '説明',
    imageFiles: Array.from({ length: imageCount }, (_, i) => new File(['image'], `${i}.png`)),
    imagePreviews: Array(imageCount).fill('blob:preview'), croppedAreaPixels: {},
    links: [{ link_url: 'example.com', link_type: 'other' }],
    validatePostLinks: exportsLinks.validatePostLinks,
    getCroppedImage: async () => new Blob(['cropped']), deletePassword: 'password',
    getViewerId: () => 'viewer', commentsDisabled: false,
    fetch: async (url, init) => {
      state.requests.push({ url, init });
      if(url==='/api/checkout-owner') return {ok:true};
      const upload = url === '/api/upload-cell-image';
      const failed = failAt === 'upload' ? upload : failAt === 'submit' ? !upload : false;
      return { ok: !failed, status: failed ? 429 : 200, json: async () => failed
        ? { error } : upload ? { url: 'https://images.invalid/image.png' } : { url: 'https://checkout.invalid' } };
    },
    alert: message => state.messages.push(message), window: { location: { href: '' } },
    fetchCells: () => {}, fetchPvRanking: () => {},
  };
  for (const setter of setters) context[setter] = value => state.resets.push({ setter, value });
  const imageUpload = require('./helpers/load-video-ts.cjs')({}, {fetch:context.fetch,Blob,File,FormData})('lib/image-upload-client.ts');
  context.uploadCellImage = imageUpload.uploadCellImage;
  context.readPostingResponse = imageUpload.readPostingResponse;
  return { save: exportsUI.createSubmitter(context), state, context, error };
}

test('UI: same-tick double submission sends one workflow; 429 keeps input and stops without retry', async () => {
  for (const [planId, count] of [['normal_1d', 2], ['premium_1d', 5]]) {
    const { save, state, context, error } = setup(planId, count, 'submit');
    await Promise.all([save(), save()]);
    assert.equal(state.requests.filter(r => r.url === '/api/upload-cell-image').length, count + 1);
    assert.equal(state.requests.filter(r => r.url === '/api/create-cell' || r.url === '/api/create-checkout-session').length, 1);
    assert.equal(state.requests.at(-1).url, '/api/create-checkout-session');
    assert.deepEqual(state.messages, [error]); assert.deepEqual(state.resets, []);
    assert.deepEqual(state.busy, [true, false]); assert.equal(context.savingCellRef.current, false);
    assert.equal(context.imageFiles.length, count); assert.equal(context.title, '入力したタイトル');
  }
});
test('UI: upload 429 stops later uploads and submission while preserving form', async () => {
  const { save, state, context, error } = setup('premium_1d', 5, 'upload');
  await Promise.all([save(), save()]);
  assert.equal(state.requests.length, 2); assert.deepEqual(state.messages, [error]);
  assert.deepEqual(state.resets, []); assert.equal(context.savingCellRef.current, false);
});
test('UI: normal and premium success retain lock through navigation', async () => {
  const paid = setup('premium_1d', 5);
  await paid.save(); await paid.save();
  assert.equal(paid.state.requests.length, 8);
  assert.equal(paid.context.window.location.href, 'https://checkout.invalid');
  assert.equal(paid.context.savingCellRef.current, true); assert.deepEqual(paid.state.busy, [true]);
  const free = setup('normal_1d', 2);
  await free.save(); assert.equal(free.state.requests.length, 5);
  assert.deepEqual(free.state.resets, []);assert.equal(free.context.savingCellRef.current, true);assert.equal(free.context.window.location.href,'https://checkout.invalid');
});
test('UI: manual retry reuses uploaded URLs and the same checkout operation instead of uploading again',async()=>{
  const {save,state}=setup('premium_1d',5,'submit');
  await save();await save();
  assert.equal(state.requests.filter(r=>r.url==='/api/upload-cell-image').length,6);
  const submits=state.requests.filter(r=>r.url==='/api/create-checkout-session');
  assert.equal(submits.length,2);assert.equal(submits[0].init.body,submits[1].init.body);
});

test('UI: editing conflict keeps title, body, links, images and allows selecting another cell',async()=>{
 const {save,state,context}=setup('premium_1d',2);
 const previous=context.fetch;
 context.fetch=async(url,init)=>url==='/api/create-checkout-session'?{ok:false,status:409,json:async()=>({code:'editing_conflict',error:'busy'})}:previous(url,init);
 // Recreate because dependencies are captured when constructing the submitter.
 await exportsUI.createSubmitter(context)();
 assert.equal(state.choosing,true);assert.equal(context.checkoutDraftRef.current,null);
 assert.deepEqual(state.resets,[]);assert.equal(context.title,'入力したタイトル');assert.equal(context.description,'説明');
 assert.equal(context.links.length,1);assert.equal(context.imageFiles.length,2);assert.equal(context.imagePreviews[0],'blob:preview');
});

test('UI: optional video reuses one upload across checkout retries and preserves the first image',async()=>{
 const {context,state}=setup('premium_1d',2,'submit');context.videoFile=new File(['movie'],'test.mp4',{type:'video/mp4'});
 const save=exportsUI.createSubmitter(context);await save();await save();
 assert.equal(state.videoUploads,1);const submits=state.requests.filter(r=>r.url==='/api/create-checkout-session');
 assert.equal(submits.length,2);const body=JSON.parse(submits[0].init.body);assert.equal(body.videoId,'11111111-1111-4111-8111-111111111111');
 assert.equal(body.image_url,body.images[0].image_url);assert.equal(body.image_url,'https://images.invalid/image.png');
 assert.equal(submits[0].init.body,submits[1].init.body);
});


test('UI: text limit failures retain input and never initialize owner, upload images or start checkout',async()=>{
 for(const overrides of [{title:'a'.repeat(61)},{author:'a'.repeat(41)},{description:'a'.repeat(1001)},{description:'a'+'\u0301'.repeat(5000)}]){
  const {context,state}=setup('normal_1d',1);Object.assign(context,overrides);await exportsUI.createSubmitter(context)();assert.equal(state.requests.length,0);assert.equal(state.resets.length,0);assert.equal(state.messages.length,1);assert.deepEqual(state.busy,[true,false]);
 }
});

test('UI: free launch submission includes the displayed quote and confirms publication without navigating to payment',async()=>{
 const h=setup('normal_1d',1);h.context.campaign.enabled=true;const previous=h.context.fetch;
 h.context.fetch=async(url,init)=>{if(url!=='/api/create-checkout-session')return previous(url,init);h.state.requests.push({url,init});return{ok:true,status:200,json:async()=>({status:'created',cellId:'free-cell'})};};
 await exportsUI.createSubmitter(h.context)();
 const request=h.state.requests.find(r=>r.url==='/api/create-checkout-session');assert.deepEqual(JSON.parse(request.init.body).priceQuote,{version:0,amountMinor:0});assert.equal(h.context.window.location.href,'');assert(h.state.messages.includes('無料で投稿しました。24時間掲載されます。'));assert(h.state.resets.some(r=>r.setter==='setCreateCell'&&r.value===null));
});
test('UI: an ended free quote stops for explicit resubmission with the updated $1 price; inputs are retained',async()=>{
 const h=setup('normal_1d',1);h.context.campaign.enabled=true;const previous=h.context.fetch;let n=0;
 h.context.refreshCampaign=async()=>{h.context.campaign.enabled=false;h.context.campaign.version=1;};
 h.context.fetch=async(url,init)=>{if(url!=='/api/create-checkout-session')return previous(url,init);h.state.requests.push({url,init});n++;return n===1?{ok:false,status:409,json:async()=>({code:'pricing_changed',error:'price changed'})}:{ok:true,status:200,json:async()=>({url:'https://checkout.invalid'})};};
 const save=exportsUI.createSubmitter(h.context);await save();assert.equal(n,1);assert.equal(h.context.window.location.href,'');assert.equal(h.state.resets.length,0);
 await save();const submits=h.state.requests.filter(r=>r.url==='/api/create-checkout-session');assert.equal(n,2);assert.equal(JSON.parse(submits[0].init.body).priceQuote.amountMinor,0);assert.deepEqual(JSON.parse(submits[1].init.body).priceQuote,{version:1,amountMinor:100});assert.equal(h.context.window.location.href,'https://checkout.invalid');
});
