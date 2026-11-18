const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
test('editing leases: concurrent acquisition, expiry, browser limit, atomic free/checkout transition',async()=>{
 const db=new PGlite();
 try {
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  for(const file of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql']) await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
  const call=async(name,args=[]) => (await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as r',args)).rows[0].r;
  const slots=(await call('board_availability')).slots;
  const slot=slots.find(s=>s.x===0&&s.y===0),other=slots.find(s=>s.x===1&&s.y===0);
  const token='11111111-1111-4111-8111-111111111111',token2='22222222-2222-4222-8222-222222222222';
  const a='a'.repeat(64),b='b'.repeat(64),ip='f'.repeat(64);
  const edit=(id,owner,t=token,release=false)=>call('edit_cell',[id,owner,t,release]);
  const results=await Promise.all([edit(slot.slot_id,a),edit(slot.slot_id,b)]);
  assert.deepEqual(results.map(r=>r.status).sort(),['busy','editing']);
  const lifetime=(await db.query("select extract(epoch from (expires_at-clock_timestamp()))::float as seconds from private.cell_editors")).rows[0].seconds;
  assert.ok(lifetime>40 && lifetime<=45);
  const snapshot=await call('board_availability');
  assert.equal(snapshot.editors.length,1);assert.equal(snapshot.holds.length,0);assert.equal(snapshot.cells.length,0);
  assert.deepEqual(Object.keys(snapshot.editors[0]).sort(),['expires_at','x','y']);
  assert.equal((await edit(other.slot_id,a,token2)).status,'owner_limit');
  await edit(slot.slot_id,a,token2,true); // stale tab cannot release another token
  assert.equal((await edit(slot.slot_id,b)).status,'busy');
  await db.exec("update private.cell_editors set expires_at=clock_timestamp()-interval '1 second'");
  assert.equal((await edit(slot.slot_id,b)).status,'editing');
  assert.equal((await edit(slot.slot_id,a)).status,'busy');
  const payload={slot_id:slot.slot_id,x:0,y:0,title:'kept title',description:'kept body',rental_days:1,plan_id:'normal_free_1d',price_yen:0,viewer_id:'viewer',image_url:'image',original_image_url:'original',images:[{image_url:'image',original_image_url:'original',sort_order:0}],links:[]};
  assert.equal((await call('save_free_cell',[payload,ip,null,null,a])).status,'editing_conflict');
  assert.equal((await call('reserve_checkout_cell',[{...payload,plan_id:'normal_1d',price_yen:100},a,ip,'request-key-123456','https://app.invalid',null,null])).status,'editing_conflict');
  const reserved=await call('reserve_checkout_cell',[{...payload,plan_id:'normal_1d',price_yen:100},b,ip,'request-key-123456','https://app.invalid',null,null]);
  assert.equal(reserved.status,'reserved');
  const held=await call('board_availability');assert.equal(held.editors.length,0);assert.equal(held.holds.length,1);
  assert.equal((await edit(slot.slot_id,b)).status,'busy');
  const replay=await call('reserve_checkout_cell',[{...payload,plan_id:'normal_1d',price_yen:100},b,ip,'request-key-123456','https://app.invalid',null,null]);
  assert.equal(replay.order.id,reserved.order.id);
  await edit(other.slot_id,a);
  await db.exec("update private.cell_editors set started_at=clock_timestamp()-interval '4 minutes 50 seconds'");
  assert.equal((await edit(other.slot_id,a)).status,'editing');
  const capped=(await db.query("select expires_at<=started_at+interval '5 minutes' as capped from private.cell_editors")).rows[0];assert.equal(capped.capped,true);
  await db.exec("update private.cell_editors set started_at=clock_timestamp()-interval '5 minutes',expires_at=clock_timestamp()-interval '1 second'");
  assert.equal((await edit(other.slot_id,a)).status,'limit');
  await edit(other.slot_id,a,token,true);
  assert.equal((await edit(other.slot_id,b)).status,'editing');
  assert.equal((await call('save_free_cell',[{...payload,slot_id:other.slot_id,x:1},ip,null,null,b])).status,'created');
  assert.equal((await call('board_availability')).editors.length,0);
  assert.equal((await call('save_free_cell',[{...payload,x:2},ip,null,null,b])).status,'editing_conflict');
  const imageRows = (await db.query('select image_url, original_image_url from public.cell_images')).rows;
  assert.deepEqual(imageRows, [{image_url:'image',original_image_url:'original'}]);

  await call('attach_checkout_session', [reserved.order.id, 'cs_test_cancel', Math.floor(Date.parse(reserved.order.checkout_expires_at)/1000)]);
  assert.equal(await call('release_checkout_cell', [reserved.order.id, 'cs_test_cancel']), true);
  assert.equal((await call('board_availability')).holds.length, 0);
  assert.equal((await edit(slot.slot_id,a)).status,'editing');
  await edit(slot.slot_id,a,token,true);

  const premiumPayload = {...payload,plan_id:'premium_1d',is_premium:true,price_yen:200};
  const premium = await call('reserve_checkout_cell',[premiumPayload,a,ip,'request-key-premium','https://app.invalid',null,null]);
  assert.equal(premium.status,'reserved');
  const expires = Math.floor(Date.parse(premium.order.checkout_expires_at)/1000);
  await call('attach_checkout_session',[premium.order.id,'cs_test_paid',expires]);
  const finish = () => call('finish_checkout_cell',[premium.order.id,'cs_test_paid','pi_test',premiumPayload,200,'jpy',expires]);
  assert.equal((await finish()).status,'paid');
  assert.equal((await finish()).already_processed,true);
  assert.equal((await call('board_availability')).holds.length,0);
  assert.equal((await db.query('select is_premium from public.cells where x=0 and y=0')).rows[0].is_premium,true);

  await assert.rejects(db.exec("set role anon; select public.edit_cell('"+slot.slot_id+"','"+a+"','"+token+"',false)"));
  await db.exec('reset role');
  const heldSlot = slots.find(s=>s.x===3 && s.y===0);
  const pending = await call('reserve_checkout_cell', [
    {...premiumPayload,x:3,slot_id:heldSlot.slot_id},a,ip,'request-key-rollback','https://app.invalid',null,null,
  ]);
  assert.equal(pending.status,'reserved');
  await db.exec(fs.readFileSync('supabase/rollback_cell_editing.sql','utf8'));
  const restoredBoard = await call('board_availability');
  assert.equal(restoredBoard.cells.length,2);
  assert.equal(restoredBoard.holds.length,1);
  assert.equal(restoredBoard.holds[0].x,3);
  assert.equal((await db.query('select count(*)::int as total from public.pending_cell_orders')).rows[0].total,3);
  const oldPayload = {...payload,x:2};
  delete oldPayload.slot_id;
  assert.equal((await call('save_free_cell',[oldPayload,ip,null,null])).status,'created');
 } finally {await db.close();}
});
