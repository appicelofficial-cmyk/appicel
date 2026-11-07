const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
let PGlite;
try { ({ PGlite } = require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite')); } catch {}

test('standalone cells lockdown preserves SELECT and server CRUD, blocks browser table/column writes, and composes with reservations',
  { skip: !PGlite }, async () => {
  const db = new PGlite(); // No env, URLs, files for DB persistence, or external services.
  const apply = file => db.exec(fs.readFileSync(file,'utf8'));
  const asRole = async (role, action) => {
    await db.exec(`set role ${role}`);
    try { return await action(); } finally { await db.exec('reset role'); }
  };
  try {
    await apply('tests/fixtures/reservation-schema.sql');
    await db.exec(`grant all on public.cells to public,anon,authenticated;
      grant insert(title),update(title),references(id) on public.cells to public,anon,authenticated;
      create policy "Allow expired cell delete" on public.cells for delete
        using (expires_at < now());
      insert into public.cells(x,y,title,expires_at) values
        (1,1,'synthetic visible row',(clock_timestamp() at time zone 'UTC')+interval '1 day');`);
    // No reservation tables/functions are present when the independent SQL runs.
    await apply('supabase/close_browser_cell_writes.sql');
    await apply('supabase/close_browser_cell_writes.sql'); // Repeatable proposal.
    for (const role of ['anon','authenticated']) {
      await asRole(role, async () => {
        assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,1);
        for(const sql of [
          "insert into public.cells(title) values('blocked')",
          "update public.cells set title='blocked'",
          'delete from public.cells',
          'truncate public.cells cascade',
          'create table public.forbidden_ref(cell_id uuid references public.cells(id))',
        ]) await assert.rejects(db.exec(sql),error=>error.code==='42501',sql);
      });
    }
    const report=(await db.exec(fs.readFileSync('supabase/inspect_cells_write_lockdown.sql','utf8')))
      .find(result=>result.rows?.[0]?.cells_write_lockdown_report)?.rows[0].cells_write_lockdown_report;
    assert.equal(report.rls_enabled,true);
    assert.equal(report.public_write_grants_absent,true);
    for(const check of report.browser_checks)
      for(const key of ['can_select','table_writes_denied','column_writes_denied','maintain_denied_or_unsupported','no_rls_bypass','not_table_owner'])
        assert.equal(check[key],true,`${check.role_name}: ${key}`);
    assert.deepEqual(report.service_role,{select:true,insert:true,update:true,delete:true,bypass_rls:true});
    assert.equal(report.policies.length,1);
    assert.equal(report.policies[0].using_true,true);
    // Existing free/paid handlers both insert via service_role; both delete APIs
    // use the same role. Exercise that role's actual DML under enabled RLS.
    await asRole('service_role',async()=>{
      const id=(await db.query("insert into public.cells(x,y,title) values(2,2,'server') returning id")).rows[0].id;
      await db.query("update public.cells set title='server updated' where id=$1",[id]);
      assert.equal((await db.query('select title from public.cells where id=$1',[id])).rows[0].title,'server updated');
      await db.query('delete from public.cells where id=$1',[id]);
      await db.exec('delete from public.cells');
    });
    await apply('supabase/migrations/202610300002_cell_reservations.sql');
    await asRole('service_role',async()=>{
      const p={x:0,y:0,title:'synthetic',rental_days:1,plan_id:'normal_free_1d',price_yen:0,
        viewer_id:'synthetic-viewer',images:[],links:[]};
      const free=(await db.query('select public.save_free_cell($1,$2,null,null) as r',
        [JSON.stringify(p),'f'.repeat(64)])).rows[0].r;
      assert.equal(free.status,'created');
      await db.query('delete from public.cells where id=$1',[free.cell_id]);
      const paid={...p,plan_id:'normal_1d',price_yen:100};
      const {order}=(await db.query('select public.reserve_checkout_cell($1,$2,$3,$4,$5,null,null) as r',
        [JSON.stringify(paid),'a'.repeat(64),'f'.repeat(64),'request-key-123456','https://app.invalid'])).rows[0].r;
      const result=(await db.query('select public.finish_checkout_cell($1,$2,$3,$4,100,$5,$6) as r',
        [order.id,'cs_test_session','pi_test',JSON.stringify(paid),'jpy',Math.floor(Date.parse(order.checkout_expires_at)/1000)])).rows[0].r;
      assert.equal(result.status,'paid');
      await db.query('delete from public.cells where id=$1',[result.cell_id]);
    });
    // Reservation SQL must not reopen the closed browser DELETE/TRUNCATE paths.
    await asRole('anon',async()=>{
      await assert.rejects(db.exec('delete from public.cells'),e=>e.code==='42501');
      await assert.rejects(db.exec('truncate public.cells cascade'),e=>e.code==='42501');
      assert.equal((await db.query('select count(*)::integer as n from public.cells')).rows[0].n,0);
    });
  } finally { await db.close(); }
});
