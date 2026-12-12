const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp');
const {sanitize}=require('../scripts/clean-existing-image-metadata.cjs');
test('legacy JPEG repair removes metadata, preserves orientation and validates visual similarity',async()=>{
 const input=await sharp({create:{width:100,height:50,channels:3,background:'#f07010'}}).jpeg({quality:98}).withMetadata({orientation:6}).withExifMerge({IFD0:{Artist:'private-test-marker'}}).toBuffer();
 const result=await sanitize(input),m=await sharp(result.buffer).metadata();assert.equal(result.width,50);assert.equal(result.height,100);assert.equal(result.orientationCorrected,true);assert.ok(result.pixelPsnr==='lossless'||result.pixelPsnr>=38);assert.equal(m.exif,undefined);assert.equal(m.orientation,undefined);
});
test('legacy PNG and WebP repair preserves transparency and rejects unsupported input',async()=>{
 for(const format of ['png','webp']){const input=await sharp({create:{width:17,height:11,channels:4,background:{r:10,g:30,b:50,alpha:0.4}}})[format]().withExif({IFD0:{Artist:'private-test-marker'}}).toBuffer();const result=await sanitize(input),m=await sharp(result.buffer).metadata();assert.equal(m.hasAlpha,true);assert.equal(m.exif,undefined);assert.equal(result.width,17);assert.equal(result.height,11);}
 await assert.rejects(sanitize(Buffer.from('not-an-image')));
});
