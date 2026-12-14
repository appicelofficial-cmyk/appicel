const {test}=require('node:test'),assert=require('node:assert/strict');
const loader=require('./helpers/load-video-ts.cjs'),lib=loader()('lib/post-text.ts');
test('grapheme counts treat accents, emoji sequences, flags and joined script marks as complete units',()=>{
 for(const text of ['é','e\u0301','👨‍👩‍👧‍👦','🇯🇵','👍🏽','ก้','कि'])assert.equal(lib.countPostCharacters(text),1,text);
 for(const text of ['English text','日本語の本文','Tiếng Việt','العربية','ภาษาไทย','👨‍👩‍👧‍👦'])assert.equal(lib.postTextBytes(text),Buffer.byteLength(text,'utf8'));
 const state=lib.validatePostText({title:'e\u0301',author:'',description:'a\r\nb'},false);assert.equal(state.ok,true);assert.equal(state.values.title,'é');assert.equal(state.values.author,'名無し');assert.equal(state.values.description,'a\nb');assert.equal(state.counts.description,3);
});
test('new exact character boundaries are accepted and one extra character is rejected without truncation',()=>{
 for(const premium of [false,true]){
  const bodyMax=premium?2500:1000,fields={title:'題'.repeat(60),author:'名'.repeat(40),description:'文'.repeat(bodyMax)};
  const accepted=lib.validatePostText(fields,premium);assert.equal(accepted.ok,true);assert.equal(accepted.values.description,fields.description);
  for(const key of ['title','author','description']){const input={...fields,[key]:fields[key]+'あ'},rejected=lib.validatePostText(input,premium);assert.equal(rejected.ok,false);assert.equal(rejected.values[key],input[key]);assert.match(rejected.error,/文字以内/);}
 }
 const emoji=lib.validatePostText({title:'👨‍👩‍👧‍👦'.repeat(60),author:'اسم',description:'text'},false);assert.equal(emoji.ok,true);assert.equal(emoji.counts.title,60);
});
test('combined UTF-8 caps reject combining sequences even with very few displayed characters',()=>{
 for(const [premium,cap] of [[false,8000],[true,20000]]){
  const fields={title:'t',author:'a',description:'a'+'\u0301'.repeat((cap-2)/2)},at=lib.validatePostText(fields,premium);assert.equal(at.bytes,cap);assert.equal(at.ok,true);assert.equal(at.counts.description,1);
  const over=lib.validatePostText({...fields,description:fields.description+'\u0301'},premium);assert.equal(over.ok,false);assert.match(over.error,/容量/);assert.equal(over.counts.description,null);
 }
});
test('invalid values and unsupported segmentation fail safely; original content is retained',()=>{
 for(const value of [123,{},[],true,'bad\u0000','bad\ud800'])assert.equal(lib.validatePostText({title:'valid',author:value},false).ok,false);
 assert.match(lib.validatePostText({title:'  '},false).error,/タイトル/);
 const old=loader({}, {Intl:{}})('lib/post-text.ts');assert.match(old.validatePostText({title:'valid'},false).error,/ブラウザ/);
});
test('counters, new placeholders and validation messages are localized in all eighteen languages',()=>{
 const {LANGUAGES,translateUi}=loader()('lib/i18n.ts');const messages=['タイトル（60文字まで・必須）','投稿者名（40文字まで・空欄なら名無し）','10/1000文字','タイトルは60文字以内で入力してください。','投稿者名は40文字以内で入力してください。','本文は2500文字以内で入力してください。','文字データの容量が上限を超えています。文章や絵文字を減らしてください。','文字数を確認できません。ブラウザを更新して再度お試しください。'];
 for(const message of messages)for(const {code} of LANGUAGES){const result=translateUi(code,message);assert(result);if(code!=='ja')assert.notEqual(result,message,code+message);}
});
