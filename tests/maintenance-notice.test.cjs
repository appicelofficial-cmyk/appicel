const {test}=require('node:test'),assert=require('node:assert/strict');
const loader=require('./helpers/load-video-ts.cjs');
function fixture({mode='normal',paused=false,failed=false}={}){
 const state={paused,failed,reads:0},env={APPICEL_MAINTENANCE_MODE:mode};
 const load=loader({'./admission-store':{admissionPaused:async()=>{state.reads++;if(state.failed)throw Error('PRIVATE CONFIG VALUE');return state.paused;}}},{process:{env}});
 return{state,env,api:load('app/api/site-admission/route.ts')};
}
test('public notice uses fresh effective admission state and exposes only a boolean',async()=>{
 const h=fixture();for(const paused of [false,true,false]){h.state.paused=paused;const response=await h.api.GET();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{paused});}assert.equal(h.state.reads,3);
});
test('public notice remains readable for environment stops and fails closed with the actual gate',async()=>{
 for(const mode of ['orders','all','typo']){const h=fixture({mode}),response=await h.api.GET();assert.equal(response.status,200);assert.deepEqual(await response.json(),{paused:true});assert.equal(h.state.reads,0);}
 const h=fixture({failed:true}),response=await h.api.GET();assert.equal(response.status,200);const text=await response.text();assert.deepEqual(JSON.parse(text),{paused:true});assert.doesNotMatch(text,/PRIVATE CONFIG|history|version|environment/);
});
