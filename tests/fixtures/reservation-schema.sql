-- Isolated in-memory fixture only. Never run against Supabase.
-- Confirmed types only; FK actions/defaults below remain test assumptions.
create role anon; create role authenticated; create role service_role bypassrls;
create table public.cells (
 id uuid default gen_random_uuid() primary key, x integer,y integer,title text,author text,description text,
 link_type text,link_url text,image_url text,original_image_url text,expires_at timestamp without time zone,
 has_delete_password boolean,plan_id text,is_premium boolean,price_yen integer,rental_days integer,
 viewer_id text,comments_enabled boolean
);
create table public.cell_images(cell_id uuid references cells(id) on delete cascade,image_url text,original_image_url text,sort_order integer);
create table public.cell_links(cell_id uuid references cells(id) on delete cascade,link_type text,link_url text,sort_order integer);
create table public.cell_delete_passwords(cell_id uuid references cells(id) on delete cascade,password_hash text,salt text);
create table public.free_cell_posts(viewer_id text,ip_hash text,cell_id uuid references cells(id) on delete cascade,created_at timestamp without time zone default now());
create table public.pending_cell_orders(
 id uuid primary key default gen_random_uuid(),plan_id text,status text,cell_payload jsonb,password_hash text,password_salt text,
 stripe_session_id text,stripe_payment_intent text,refund_id text,refund_status text,error_message text
);
grant all on public.cells,public.pending_cell_orders to service_role;
