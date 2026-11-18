const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
// Ported from origin/main 8ea6b99 to the reservation RPCs; all DBs remain in memory.
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
{
  let db;
  before(async()=>{
    db=new PGlite(); // Memory only; migration applies exclusively to this disposable database.
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table cells (
        id uuid primary key default gen_random_uuid(), x integer, y integer,
        title text,author text,description text,link_type text,link_url text,
        image_url text,original_image_url text,expires_at timestamp without time zone,
        has_delete_password boolean,plan_id text,is_premium boolean,price_yen integer,
        rental_days integer,viewer_id text,comments_enabled boolean,unique(x,y));
      create table cell_images(cell_id uuid references cells(id) on delete cascade,
        image_url text,original_image_url text,sort_order integer);
      create table cell_links(cell_id uuid references cells(id) on delete cascade,
        link_type text,link_url text,sort_order integer);
      create table cell_delete_passwords(cell_id uuid references cells(id) on delete cascade,
        password_hash text,salt text);
      create table free_cell_posts(id uuid default gen_random_uuid(),viewer_id text,ip_hash text,
        cell_id uuid references cells(id) on delete cascade,
        created_at timestamp without time zone default (now() at time zone 'UTC'));
      create table pending_cell_orders(id uuid primary key default gen_random_uuid(),plan_id text,
        status text,cell_payload jsonb,password_hash text,password_salt text,stripe_session_id text,
        stripe_payment_intent text,refund_id text,refund_status text,error_message text);
      create table cleanup_blocker(cell_id uuid references cells(id));
      alter table cells enable row level security;
      grant select,insert,update,delete on all tables in schema public to service_role;
      set role service_role;
    `);
    await db.exec('reset role');
    await db.exec(fs.readFileSync('supabase/migrations/202610300002_cell_reservations.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/202611160001_cell_editing.sql','utf8'));
    body.slotId=(await db.query('select slot_id from private.board_slots where x=0 and y=0')).rows[0].slot_id;
    await db.exec('set role service_role');
  });
  after(async()=>{await db?.close();});
  beforeEach(async()=>{
    await db.exec('reset role; truncate private.cell_editors; truncate cells cascade; truncate pending_cell_orders; update private.board_slots set cell_id=null,cell_expires_at=null,order_id=null,owner_hash=null,ip_hash=null,hold_until=null; set role service_role');
  });
  const now=Date.now();
  class Clock extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
  const body={x:0,y:0,checkoutAttemptId:'synthetic-request-123456',title:'synthetic',viewerId:'synthetic-viewer',planId:'normal_free_1d',
    links:[],images:[{image_url:'synthetic.png',original_image_url:'synthetic-original.png'}]};
  const payload={x:0,y:0,title:'synthetic paid',rental_days:1,plan_id:'normal_1d',price_yen:100,
    images:[{image_url:'synthetic.png',sort_order:0}],links:[],viewer_id:'synthetic-viewer'};
  const quote=name=>{assert.match(name,/^[a-z_]+$/);return `"${name}"`;};

  function handler(name) {
    const state={queries:[],sessions:[],refunds:[],rpc:[]};
    const admin={rpc:async(name,args)=>{
      state.rpc.push({name,args});if(name==='consume_posting_attempt')return {data:{allowed:true,retry_after:0},error:null};
      assert.match(name,/^[a-z_]+$/);const keys=Object.keys(args);
      try {
        const result=await db.query('select public.'+name+'('+keys.map((key,i)=>`${quote(key)} => $${i+1}`).join(',')+') as result',keys.map(key=>typeof args[key]==='object'&&args[key]!==null?JSON.stringify(args[key]):args[key]));
        return {data:result.rows[0].result,error:null};
      } catch(error){return {data:null,error:{message:error.message}};}
    },
      from:table=>{
        let operation='select', values, single=false, maybe=false, exact=false;
        const filters=[];
        const q={};
        q.select=(_columns,options)=>{exact=options?.count==='exact';return q;};
        q.insert=value=>{operation='insert';values=Array.isArray(value)?value:[value];return q;};
        q.update=value=>{operation='update';values=value;return q;};
        q.delete=()=>{operation='delete';return q;};
        for(const [method,operator] of Object.entries({eq:'=',gt:'>',gte:'>=',lte:'<=',lt:'<',in:'in'}))
          q[method]=(column,value)=>{filters.push({column,operator,value});return q;};
        q.single=()=>{single=true;return execute();};
        q.maybeSingle=()=>{maybe=true;return execute();};
        q.then=(resolve,reject)=>execute().then(resolve,reject);
        async function execute() {
          const args=[];
          const bind=value=>{args.push(value && typeof value==='object' && !Array.isArray(value)?JSON.stringify(value):value);return `$${args.length}`;};
          const where=filters.length?' where '+filters.map(f=>f.operator==='in'
            ? `${quote(f.column)}=any(${bind(f.value)}::text[])`
            : `${quote(f.column)}${f.operator}${bind(f.value)}`).join(' and '):'';
          let sql;
          if(operation==='delete')sql=`delete from ${quote(table)}${where} returning *`;
          else if(operation==='insert') {
            const keys=Object.keys(values[0]);
            sql=`insert into ${quote(table)}(${keys.map(quote).join(',')}) values `+
              values.map(row=>`(${keys.map(key=>bind(row[key])).join(',')})`).join(',')+' returning *';
          } else if(operation==='update') {
            const set=Object.entries(values).map(([key,value])=>`${quote(key)}=${bind(value)}`).join(',');
            sql=`update ${quote(table)} set ${set}${where} returning *`;
          } else sql=`select ${exact?'count(*)::integer as count':'*'} from ${quote(table)}${where}`;
          state.queries.push({table,operation,filters});
          try {
            const {rows}=await db.query(sql,args);
            if(single && rows.length!==1)throw Error('Expected one synthetic row');
            return {data:single||maybe?rows[0]||null:rows,error:null,count:exact?rows[0].count:null};
          } catch(error) {return {data:null,error:{message:error.message},count:null};}
        }
        return q;
      }};
    class Stripe {
      constructor(){
        this.checkout={sessions:{create:async value=>{state.sessions.push(value);return {id:'cs_test_synthetic',url:'https://checkout.invalid',status:'open',payment_status:'unpaid',client_reference_id:value.client_reference_id,metadata:value.metadata,expires_at:value.expires_at};},
          retrieve:async()=>{const order=(await db.query("select * from pending_cell_orders where stripe_session_id='cs_test_synthetic'")).rows[0];assert.ok(order);return {id:'cs_test_synthetic',status:'complete',payment_status:'paid',payment_intent:'pi_test_synthetic',client_reference_id:order.id,metadata:{orderId:order.id},amount_total:100,currency:'jpy',expires_at:order.checkout_expires_at?Math.floor(Date.parse(order.checkout_expires_at)/1000):null};}}};
        this.webhooks={constructEvent:()=>({id:'evt_synthetic123',type:'checkout.session.completed',data:{object:{id:'cs_test_synthetic',payment_status:'paid',payment_intent:'pi_test_synthetic'}}})};
        this.refunds={create:async()=>{state.refunds.push(true);return {id:'re_test_synthetic',status:'succeeded'};}};
      }
    }
    const env={NODE_ENV:'production',VERCEL:'1',NEXT_PUBLIC_SUPABASE_URL:'https://db.invalid',
      SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-role',STRIPE_SECRET_KEY:'sk_test_synthetic',STRIPE_WEBHOOK_SECRET:'synthetic'};
    const mocks={'../../../lib/checkout-owner':{checkoutOwner:()=> 'a'.repeat(64)},'next/server':{NextResponse:{json:(data,options)=>({data,status:options?.status||200})}},
      '@supabase/supabase-js':{createClient:(_url,key)=>{assert.equal(key,'synthetic-service-role');return admin;}},stripe:Stripe};
    const modules=new Map();
    function load(file) {
      file=path.normalize(file);if(modules.has(file))return modules.get(file);
      const exports={};modules.set(file,exports);
      const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
      vm.runInNewContext(code,{exports,Date:Clock,URL,Buffer,process:{env},require:module=>module in mocks?mocks[module]:
        module.startsWith('.')?load(path.join(path.dirname(file),`${module}.ts`)):require(module)});
      return exports;
    }
    const route=load(`app/api/${name}/route.ts`);
    return {state,post:(overrides={})=>route.POST({url:'https://app.invalid/api',
      headers:new Headers({'x-vercel-forwarded-for':'203.0.113.1','stripe-signature':'synthetic'}),
      json:async()=>({...body,...overrides}),text:async()=>''})};
  }
  const seed=async(active=false)=>{
    const row=(await db.query(`insert into cells(x,y,title,expires_at) values
      (0,0,'old',$1) returning id`,[new Date(now+(active?600000:0)).toISOString()])).rows[0];
    await db.exec("insert into cells(x,y,title,expires_at) values(2,2,'untouched expired','2000-01-01T00:00:00')");
    await db.query("insert into cell_images(cell_id,image_url) values($1,'old synthetic image')",[row.id]);
    return row.id;
  };
  const order=()=>db.query("insert into pending_cell_orders(status,stripe_session_id,cell_payload) values('pending','cs_test_synthetic',$1)",[JSON.stringify(payload)]);

  for(const zone of ['UTC','Asia/Tokyo','America/New_York']) {
    test(`free post reuses expired UUID coordinate under ${zone}, keeping unrelated expired rows`,async()=>{
      await db.query("select set_config('TimeZone',$1,false)",[zone]);
      const old=await seed();
      const h=handler('create-cell');assert.equal((await h.post()).status,200);
      const rows=(await db.query('select id,title from cells order by x')).rows;
      assert.equal(rows.length,2);assert.notEqual(rows[0].id,old);assert.equal(rows[0].title,'synthetic');
      assert.equal(rows[1].title,'untouched expired');
      assert.equal((await db.query('select count(*)::integer as n from cell_images where cell_id=$1',[old])).rows[0].n,0);
      assert.equal((await db.query('select count(*)::integer as n from free_cell_posts')).rows[0].n,1);
      assert.deepEqual(h.state.rpc.map(r=>r.name),['consume_posting_attempt','save_free_cell']);
    });
    test(`paid start and signed completion reuse expired coordinate under ${zone}`,async()=>{
      await db.query("select set_config('TimeZone',$1,false)",[zone]);
      const old=await seed();
      const start=handler('create-checkout-session');assert.equal((await start.post({planId:'normal_1d'})).status,200);
      assert.equal(start.state.sessions.length,1);
      // Reservation does not delete the old row; finalization owns cleanup.
      assert.equal((await db.query('select count(*)::int n from cells where id=$1',[old])).rows[0].n,1);
      await db.query('delete from cells where id=$1',[old]);
      // Another expired row can remain until payment arrives; finalization must
      // perform its own cleanup even if checkout start previously succeeded.
      await db.query("insert into cells(x,y,title,expires_at) values(0,0,'expired while paying','2000-01-01T00:00:00')");
      const finish=handler('stripe-webhook');assert.equal((await finish.post()).status,200);
      assert.equal(finish.state.refunds.length,0);
      const rows=(await db.query('select id,title from cells order by x')).rows;
      assert.equal(rows.length,2);assert.notEqual(rows[0].id,old);assert.equal(rows[0].title,'synthetic');
      assert.equal(rows[1].title,'untouched expired');
      assert.equal((await db.query('select status from pending_cell_orders')).rows[0].status,'paid');
    });
  }
  test('active cells survive free/paid attempts; paid completion retains existing refund path',async()=>{
    const id=await seed(true);
    assert.equal((await handler('create-cell').post()).status,409);
    const start=handler('create-checkout-session');assert.equal((await start.post({planId:'normal_1d'})).status,409);
    assert.equal(start.state.sessions.length,0);
    await order();const finish=handler('stripe-webhook');assert.equal((await finish.post()).status,200);
    assert.equal(finish.state.refunds.length,1);
    assert.equal((await db.query('select title from cells where id=$1',[id])).rows[0].title,'old');
  });
  test('free FK cleanup failure returns 503 and rolls back every cell/child/history write',async()=>{
    const id=await seed();await db.query('insert into cleanup_blocker values($1)',[id]);
    const h=handler('create-cell');assert.equal((await h.post()).status,503);
    assert.equal(h.state.sessions.length,0);assert.equal(h.state.refunds.length,0);
    assert.equal((await db.query('select title from cells where id=$1',[id])).rows[0].title,'old');
    assert.equal((await db.query('select count(*)::int n from free_cell_posts')).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int n from cells')).rows[0].n,2);
  });
  for(const legacy of [false,true]) test('paid FK cleanup failure preserves rows and refunds exactly once; legacy='+legacy,async()=>{
    const id=await seed();await db.query('insert into cleanup_blocker values($1)',[id]);
    if(legacy)await order();
    else {
      const start=handler('create-checkout-session');assert.equal((await start.post({planId:'normal_1d'})).status,200);
      assert.equal(start.state.sessions.length,1);
      assert.equal((await db.query('select title from cells where id=$1',[id])).rows[0].title,'old');
    }
    const finish=handler('stripe-webhook');assert.equal((await finish.post()).status,200);
    assert.equal(finish.state.refunds.length,1);
    assert.equal((await db.query('select status from pending_cell_orders')).rows[0].status,'cell_taken_refunded');
    assert.equal((await db.query('select count(*)::int n from cells')).rows[0].n,2);
    assert.equal((await db.query('select title from cells where id=$1',[id])).rows[0].title,'old');
    assert.equal((await db.query('select count(*)::int n from free_cell_posts')).rows[0].n,0);
    assert.equal((await finish.post()).data.alreadyProcessed,true);assert.equal(finish.state.refunds.length,1);
  });
  test('invalid coordinates never clean cells or consume a start attempt',async()=>{
    for(const name of ['create-cell','create-checkout-session'])for(const x of [-1,32,0.5,'0',null]) {
      const h=handler(name);assert.equal((await h.post({x,planId:name==='create-cell'?'normal_free_1d':'normal_1d'})).status,400);
      assert.equal(h.state.queries.length,0);assert.equal(h.state.rpc.length,0);
    }
  });
}
