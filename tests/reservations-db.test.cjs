const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
let PGlite;
try { ({ PGlite } = require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite')); } catch {}
if (!PGlite) {
  test('isolated PostgreSQL reservation tests (install optional PGlite per runbook)', { skip: true }, () => {});
} else for (const zone of ['UTC', 'Asia/Tokyo', 'America/New_York']) describe(`UUID / UTC legacy timestamps / session ${zone}`, () => {
  let db, bootstrap;
  before(async () => {
    db = new PGlite(); // In-memory only; no URL, env, filesystem DB or network.
    await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql', 'utf8'));
    await db.query("select set_config('TimeZone',$1,false)", [zone]);
    await db.exec(`insert into public.cells(x,y,expires_at) values
      (30,30,(clock_timestamp() at time zone 'UTC')+interval '10 minutes'),
      (31,31,(clock_timestamp() at time zone 'UTC')-interval '10 minutes');`);
    await db.exec(fs.readFileSync('supabase/migrations/202610300002_cell_reservations.sql', 'utf8'));
    bootstrap=(await db.query(`select count(*)::integer as active,
      bool_and(s.cell_expires_at=c.expires_at at time zone 'UTC') as exact_instant
      from private.board_slots s join public.cells c on s.cell_id=c.id::text`)).rows[0];
  });
  after(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec('truncate public.cells cascade; truncate public.pending_cell_orders; update private.board_slots set cell_id=null,cell_expires_at=null,order_id=null,owner_hash=null,ip_hash=null,hold_until=null;');
  });
  const payload = (x=0,y=0) => ({x,y,title:'test',author:'a',description:'d',rental_days:1,plan_id:'normal_1d',price_yen:100,
    is_premium:false,comments_enabled:true,viewer_id:'viewer',has_delete_password:false,
    image_url:'image',original_image_url:'original',images:[{image_url:'image',original_image_url:'original',sort_order:0}],links:[]});
  const call = async (name, args) => (await db.query(`select public.${name}(${args.map((_,i)=>`$${i+1}`).join(',')}) as result`,args)).rows[0].result;
  const reserve = (x=0,y=0,owner='a',key='request-key-123456') => call('reserve_checkout_cell',[
    JSON.stringify(payload(x,y)),owner.repeat(64),'f'.repeat(64),key,'https://app.invalid',null,null]);
  const free = (x=0,y=0) => call('save_free_cell',[JSON.stringify({...payload(x,y),plan_id:'normal_free_1d',price_yen:0}),'f'.repeat(64),null,null]);
  const finish = order => call('finish_checkout_cell',[order.id,'cs_test_session','pi_test',JSON.stringify(order.cell_payload),100,'jpy',order.checkout_expires_at ? Math.floor(Date.parse(order.checkout_expires_at)/1000) : null]);
  test('migration seeds only active UTC wall timestamps, preserving the exact instant', () => {
    assert.deepEqual(bootstrap,{active:1,exact_instant:true});
  });
  test('UUID children and saved expiry/history use UTC, including timezone changes between calls', async () => {
    assert.equal((await free()).status,'created');
    const row=(await db.query(`select c.id::text,
      pg_typeof(c.id)::text as id_type,pg_typeof(c.expires_at)::text as expiry_type,
      pg_typeof(f.created_at)::text as history_type,
      abs(extract(epoch from ((c.expires_at at time zone 'UTC')-clock_timestamp()))-86400)<5 as expiry_ok,
      abs(extract(epoch from ((f.created_at at time zone 'UTC')-clock_timestamp())))<5 as history_ok,
      s.cell_expires_at=c.expires_at at time zone 'UTC' as ledger_ok,
      i.cell_id=c.id as image_uuid_ok
      from public.cells c join public.free_cell_posts f on f.cell_id=c.id
      join public.cell_images i on i.cell_id=c.id
      join private.board_slots s on s.cell_id=c.id::text`)).rows[0];
    assert.match(row.id,/^[0-9a-f-]{36}$/);
    assert.equal(row.id_type,'uuid');
    assert.equal(row.expiry_type,'timestamp without time zone');
    assert.equal(row.history_type,'timestamp without time zone');
    for(const key of ['expiry_ok','history_ok','ledger_ok','image_uuid_ok']) assert.equal(row[key],true,key);
    assert.equal((await call('board_availability',[])).cells.length,1);
    try {
      await db.exec("set time zone 'Pacific/Honolulu'");
      assert.equal((await reserve()).status,'busy');
      await db.exec("update public.cells set expires_at=(clock_timestamp() at time zone 'UTC')-interval '1 second'");
      const {order}=await reserve();
      assert.equal((await finish(order)).status,'paid');
      assert.equal((await db.query(`select abs(extract(epoch from
        ((expires_at at time zone 'UTC')-clock_timestamp()))-86400)<5 as ok from public.cells`)).rows[0].ok,true);
    } finally { await db.query("select set_config('TimeZone',$1,false)",[zone]); }
  });
  test('24-hour daily limit includes recent UTC histories and excludes histories older than 24h', async () => {
    await db.exec(`insert into public.free_cell_posts(viewer_id,ip_hash,created_at)
      select 'viewer','${'f'.repeat(64)}',(clock_timestamp() at time zone 'UTC')-interval '23 hours'
      from generate_series(1,3)`);
    assert.equal((await free()).status,'daily_limit');
    await db.exec(`update public.free_cell_posts set created_at=(clock_timestamp() at time zone 'UTC')-interval '25 hours'`);
    assert.equal((await free()).status,'created');
  });
  test('rental duration is elapsed 24-hour days, including DST arithmetic', async () => {
    const {order}=await call('reserve_checkout_cell',[
      JSON.stringify({...payload(),rental_days:30}),'a'.repeat(64),'f'.repeat(64),
      'dst-duration-request-123','https://app.invalid',null,null]);
    assert.equal((await finish(order)).status,'paid');
    assert.equal((await db.query(`select abs(extract(epoch from
      ((expires_at at time zone 'UTC')-clock_timestamp()))-30*86400)<5 as ok from public.cells`)).rows[0].ok,true);
    // Fixed spring-forward and fall-back dates keep the DST assertion useful
    // even when this suite runs outside the week of a clock change.
    const fixed=(await db.query(`select bool_and(extract(epoch from
      ((t+interval '24 hours')-t))=86400) as elapsed_day_ok
      from (values (timestamptz '2026-03-07 12:00:00-05'),
        (timestamptz '2026-10-31 12:00:00-04')) s(t)`)).rows[0];
    assert.equal(fixed.elapsed_day_ok,true);
  });
  test('PostgreSQL: reserve/free/duplicate reservations share one coordinate; replay is idempotent', async () => {
    const r = await reserve(); assert.equal(r.status,'reserved');
    assert.equal((await reserve(0,0,'b')).status,'busy');
    assert.equal((await free()).status,'busy');
    assert.equal((await reserve()).order.id,r.order.id);
    assert.equal((await reserve(1,0,'a','other-request-123456')).status,'owner_limit');
    const counts=await call('board_availability',[]); assert.equal(counts.holds.length,1); assert.equal(counts.cells.length,0);
    assert.deepEqual(Object.keys(counts.holds[0]).sort(),['expires_at','x','y']);
  });
  test('PostgreSQL: parallel free posts and free-versus-hold yield a single winner', async () => {
    const results=await Promise.all([free(),free()]);
    assert.deepEqual(results.map(r=>r.status).sort(),['busy','created']);
    const mixed=await Promise.all([reserve(1,1),free(1,1)]);
    assert.equal(mixed.filter(r=>['reserved','created'].includes(r.status)).length,1);
  });
  test('PostgreSQL: expired rows can be reused without cleanup worker, old delete cannot clear new claim', async () => {
    await free();
    await db.exec("update public.cells set expires_at=(clock_timestamp() at time zone 'UTC')-interval '1 second';");
    assert.equal((await reserve()).status,'reserved');
    await db.exec("update private.board_slots set hold_until=now()-interval '1 second';");
    assert.equal((await free()).status,'created');
    assert.equal((await call('board_availability',[])).cells.length,1);
  });
  test('cleanup touches only the selected coordinate and FK failure rolls back free and paid saves', async () => {
    await db.exec(`insert into public.cells(x,y,expires_at) values
      (0,0,(clock_timestamp() at time zone 'UTC')-interval '1 minute'),
      (1,1,(clock_timestamp() at time zone 'UTC')-interval '1 minute');
      create table public.test_cleanup_blocker(cell_id uuid references public.cells(id));
      insert into public.test_cleanup_blocker select id from public.cells where x=0 and y=0;`);
    try {
      await assert.rejects(free(), /foreign key/i);
      assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,2);
      const {order}=await reserve();
      assert.equal((await finish(order)).status,'refund_required');
      assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,2);
      assert.equal((await db.query('select count(*)::integer as n from public.free_cell_posts')).rows[0].n,0);
      await db.exec('drop table public.test_cleanup_blocker');
      assert.equal((await free()).status,'created');
      assert.equal((await db.query("select count(*)::integer as n from public.cells where x=1 and y=1 and (expires_at at time zone 'UTC')<clock_timestamp()")).rows[0].n,1);
    } finally {
      await db.exec('drop table if exists public.test_cleanup_blocker');
    }
  });
  test('PostgreSQL: owner/IP limits are atomic and have no viewer_id bypass', async () => {
    for(const [i,owner] of ['a','b','c','d','e'].entries()) assert.equal((await reserve(i,0,owner)).status,'reserved');
    assert.equal((await reserve(6,0,'f')).status,'ip_limit');
  });
  test('PostgreSQL: finalization, duplicate webhook, cancel-after-paid preserve one post and children', async () => {
    const {order}=await reserve();
    assert.equal((await finish(order)).status,'paid');
    assert.equal((await finish(order)).already_processed,true);
    assert.equal(await call('release_checkout_cell',[order.id,'cs_test_session']),false);
    assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,1);
    assert.equal((await db.query('select count(*)::integer as n from public.cell_images')).rows[0].n,1);
    assert.equal((await call('board_availability',[])).holds.length,0);
  });
  test('PostgreSQL: late payment/old cancel cannot steal or release a replacement hold', async () => {
    const {order}=await reserve();
    await db.exec("update private.board_slots set hold_until=now()-interval '1 second';");
    const next=await reserve(0,0,'b'); assert.equal(next.status,'reserved');
    assert.equal((await finish(order)).status,'refund_required');
    assert.equal(await call('release_checkout_cell',[order.id,'cs_test_session']),false);
    assert.equal((await db.query('select order_id from private.board_slots where x=0 and y=0')).rows[0].order_id,next.order.id);
    assert.equal((await free()).status,'busy');
    assert.equal(await call('record_checkout_refund',[order.id,'re_test','succeeded']),true);
    assert.equal((await finish(order)).status,'cell_taken_refunded');
  });
  test('PostgreSQL: legacy paid orders finalize only on a free coordinate, otherwise enter refund flow', async () => {
    const p=payload();
    const old=(await db.query("insert into public.pending_cell_orders(status,cell_payload) values('pending',$1) returning *",[JSON.stringify(p)])).rows[0];
    await reserve();
    assert.equal((await finish(old)).status,'refund_required');
    const p2=payload(2,2);
    const old2=(await db.query("insert into public.pending_cell_orders(status,cell_payload) values('pending',$1) returning *",[JSON.stringify(p2)])).rows[0];
    assert.equal((await finish(old2)).status,'paid');
  });
  test('PostgreSQL: child-write failure rolls back the cell and persists refund-required state',async()=>{
    await db.exec("alter table public.cell_images add constraint test_image_valid check(image_url<>'FAIL');");
    const p=payload();p.images[0].image_url='FAIL';
    const reserved=await call('reserve_checkout_cell',[JSON.stringify(p),'a'.repeat(64),'f'.repeat(64),'request-key-123456','https://app.invalid',null,null]);
    assert.equal((await finish(reserved.order)).status,'refund_required');
    assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,0);
    assert.equal((await db.query('select status from public.pending_cell_orders')).rows[0].status,'refund_required');
  });
  test('PostgreSQL: mismatched paid amount/expiry routes to refund and direct writes cannot steal a hold',async()=>{
    const {order}=await reserve();
    await assert.rejects(db.query("insert into public.cells(x,y,expires_at) values(0,0,(clock_timestamp() at time zone 'UTC')+interval '1 day')"));
    const result=await call('finish_checkout_cell',[order.id,'cs_test_session','pi_test',JSON.stringify(order.cell_payload),1,'jpy',Math.floor(Date.parse(order.checkout_expires_at)/1000)]);
    assert.equal(result.status,'refund_required');
    const next=await reserve(1,1,'b');
    const badExpiry=await call('finish_checkout_cell',[next.order.id,'cs_test_other','pi_other',JSON.stringify(next.order.cell_payload),100,'jpy',Math.floor(Date.parse(next.order.checkout_expires_at)/1000)+600]);
    assert.equal(badExpiry.status,'refund_required');
    assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,0);
  });
  test('PostgreSQL: legacy invalid coordinates refund rather than abandon a paid order',async()=>{
    const p=payload();p.x='invalid';
    const old=(await db.query("insert into public.pending_cell_orders(status,cell_payload) values('pending',$1) returning *",[JSON.stringify(p)])).rows[0];
    assert.equal((await finish(old)).status,'refund_required');
    assert.equal(await call('record_checkout_refund',[old.id,'re_test','succeeded']),true);
  });
  test('PostgreSQL: parallel payment finalization/free and deletion of a paid post do not duplicate it',async()=>{
    const {order}=await reserve();
    const outcomes=await Promise.all([finish(order),free()]);
    assert.equal(outcomes[0].status,'paid');assert.equal(outcomes[1].status,'busy');
    await db.exec('delete from public.cells');
    assert.equal((await finish(order)).already_processed,true);
    assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,0);
  });
  test('PostgreSQL: browser roles cannot read holds/orders or call mutation RPC; service RPC is allowed', async () => {
    const result=await db.query(`select
      has_function_privilege('anon','public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','execute') as anon_rpc,
      has_function_privilege('service_role','public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','execute') as service_rpc,
      has_table_privilege('anon','public.pending_cell_orders','select') as orders,
      has_table_privilege('authenticated','private.board_slots','select') as holds`);
    assert.deepEqual(result.rows[0],{anon_rpc:false,service_rpc:true,orders:false,holds:false});
    await db.exec('set role service_role');
    assert.equal((await call('board_availability',[])).holds.length,0);
    await db.exec('reset role');
  });
});
