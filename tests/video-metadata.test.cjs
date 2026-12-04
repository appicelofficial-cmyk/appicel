const {test}=require('node:test');const assert=require('node:assert/strict');
const load=require('./helpers/load-video-ts.cjs')();
const {inspectMovie,inspectStoredVideo}=load('lib/video-metadata.ts');
const {videoFileError,VIDEO_MAX_BYTES}=load('lib/video-policy.ts');
const box=(type,...parts)=>{const body=Buffer.concat(parts),h=Buffer.alloc(8);h.writeUInt32BE(body.length+8);h.write(type,4);return Buffer.concat([h,body]);};
function movie(seconds=60,codec='avc1',sampleSeconds=seconds){
 const time=Buffer.alloc(20);time.writeUInt32BE(1000,12);time.writeUInt32BE(seconds*1000,16);
 const handler=Buffer.alloc(12);handler.write('vide',8);
 const avcc=box('avcC',Buffer.from([1,66,0,30,255,225,0]));
 const sample=box(codec,Buffer.alloc(78),avcc),descriptions=Buffer.alloc(8);descriptions.writeUInt32BE(1,4);
 const times=Buffer.alloc(16);times.writeUInt32BE(1,4);times.writeUInt32BE(1,8);times.writeUInt32BE(sampleSeconds*1000,12);
 return box('moov',box('mvhd',time),box('trak',box('mdia',box('mdhd',time),box('hdlr',handler),box('minf',box('stbl',box('stsd',descriptions,sample),box('stts',times))))));
}
test('server rejects wrong file type, empty/oversize and exact duration/codec boundaries',()=>{
 assert.equal(videoFileError({type:'video/mp4',name:'a.mp4',size:VIDEO_MAX_BYTES}),null);
 for(const f of [{type:'video/webm',name:'a.webm',size:1},{type:'video/mp4',name:'a.mp4',size:0},{type:'video/mp4',name:'a.mp4',size:VIDEO_MAX_BYTES+1}])assert.ok(videoFileError(f));
 assert.equal(inspectMovie(movie()).duration,60);
 assert.throws(()=>inspectMovie(movie(61)));assert.throws(()=>inspectMovie(movie(0)));
 assert.throws(()=>inspectMovie(movie(3,'hvc1')));assert.throws(()=>inspectMovie(movie(3,'avc1',61)));
 assert.throws(()=>inspectMovie(Buffer.from('not a movie')));
});
test('range inspection skips movie body and rejects a server that ignores Range',async()=>{
 const ftyp=box('ftyp',Buffer.from('isom0000mp42')),body=box('mdat',Buffer.alloc(1000000));
 const file=Buffer.concat([ftyp,box('uuid',Buffer.alloc(128)),body,movie(3)]);let transferred=0;
 const remote=async(_url,options)=>{
  const [start,end]=options.headers.Range.match(/\d+/g).map(Number);transferred+=end-start+1;
  return new Response(file.subarray(start,end+1),{status:206,headers:{'content-range':`bytes ${start}-${end}/${file.length}`}});
 };
 assert.equal((await inspectStoredVideo('https://storage.invalid',file.length,remote)).duration,3);
 assert.ok(transferred<2048,'must not read mdat video bytes');
 await assert.rejects(inspectStoredVideo('https://storage.invalid',file.length,async()=>new Response(file,{status:200})));
 await assert.rejects(inspectStoredVideo('https://storage.invalid',VIDEO_MAX_BYTES+1,remote));
});
