-- Kare testnet: apply to a dedicated Supabase project after review and backup.
-- Never expose the service role. No automatic fulfillment from this schema alone.
begin;
create schema if not exists kare;
revoke all on schema kare from public, anon, authenticated;
grant usage on schema kare to authenticated, service_role;

create table kare.merchants (
 user_id uuid primary key references auth.users(id) on delete restrict,
 business_name text not null check (length(business_name) between 1 and 60 and business_name !~ '[[:cntrl:]]'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table kare.orders (
 id uuid primary key default gen_random_uuid(),
 merchant_id uuid not null references kare.merchants(user_id) on delete restrict,
 chain_id integer not null check(chain_id=400),
 contract_address text not null check(contract_address ~ '^0x[0-9a-f]{40}$' and contract_address <> '0x0000000000000000000000000000000000000000'),
 invoice_id text not null check(invoice_id ~ '^0x[0-9a-f]{64}$' and invoice_id <> '0x' || repeat('0',64)),
 merchant_address text not null check(merchant_address ~ '^0x[0-9a-f]{40}$' and merchant_address <> '0x0000000000000000000000000000000000000000'),
 token_address text not null check(token_address ~ '^0x[0-9a-f]{40}$'),
 amount_base_units text not null check(amount_base_units ~ '^[1-9][0-9]{0,77}$' and amount_base_units::numeric < power(2::numeric,256)),
 status text not null default 'pending' check(status in ('pending','confirmed')),
 created_at timestamptz not null default now(),
 confirmed_at timestamptz,
 unique(chain_id,contract_address,invoice_id)
);
create index orders_merchant_created on kare.orders (merchant_id,created_at desc);
-- Outbox is not accessible to merchants directly; delivery destination is operator-controlled.
create table kare.order_challenges (
 id uuid primary key default gen_random_uuid(),
 merchant_id uuid not null references kare.merchants(user_id) on delete restrict,
 chain_id integer not null check(chain_id=400),
 contract_address text not null check(contract_address ~ '^0x[0-9a-f]{40}$' and contract_address <> '0x0000000000000000000000000000000000000000'),
 invoice_id text not null check(invoice_id ~ '^0x[0-9a-f]{64}$' and invoice_id <> '0x' || repeat('0',64)),
 merchant_address text not null check(merchant_address ~ '^0x[0-9a-f]{40}$' and merchant_address <> '0x0000000000000000000000000000000000000000'),
 token_address text not null check(token_address ~ '^0x[0-9a-f]{40}$'),
 amount_base_units text not null check(amount_base_units ~ '^[1-9][0-9]{0,77}$' and amount_base_units::numeric < power(2::numeric,256)),
 expires_at timestamptz not null default (now()+interval '5 minutes'),
 consumed_at timestamptz
);
create table kare.webhook_outbox (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references kare.orders(id) on delete restrict,
 event_id text not null unique check(event_id ~ '^evt_[0-9a-f]{64}$'),
 state text not null default 'pending' check(state in ('pending','leased','delivered')),
 attempts integer not null default 0 check(attempts>=0),
 available_at timestamptz not null default now(),
 lease_id uuid, lease_until timestamptz, delivered_at timestamptz,
 created_at timestamptz not null default now()
);
create index outbox_due on kare.webhook_outbox(state,available_at);
alter table kare.merchants enable row level security;
alter table kare.orders enable row level security;
alter table kare.webhook_outbox enable row level security;
alter table kare.order_challenges enable row level security;
create policy merchant_read on kare.merchants for select to authenticated using(user_id=(select auth.uid()));
create policy merchant_insert on kare.merchants for insert to authenticated with check(user_id=(select auth.uid()));
create policy merchant_update on kare.merchants for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy order_read on kare.orders for select to authenticated using(merchant_id=(select auth.uid()));
revoke all on all tables in schema kare from public,anon,authenticated;
grant select on kare.merchants,kare.orders to authenticated;
grant select on kare.orders,kare.webhook_outbox,kare.order_challenges to service_role;
grant insert(merchant_id,chain_id,contract_address,invoice_id,merchant_address,token_address,amount_base_units) on kare.order_challenges to service_role;
grant insert(user_id,business_name),update(business_name) on kare.merchants to authenticated;

-- Trusted API verifies signature and authenticated user before consuming this challenge.
create function kare.consume_order_challenge(p_challenge uuid,p_user uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog,kare as $$
declare c kare.order_challenges%rowtype; new_id uuid;
begin
 select * into c from kare.order_challenges where id=p_challenge for update;
 if not found or c.merchant_id<>p_user or c.consumed_at is not null or c.expires_at<=now() then raise exception 'invalid or expired challenge'; end if;
 insert into kare.orders(merchant_id,chain_id,contract_address,invoice_id,merchant_address,token_address,amount_base_units)
 values(c.merchant_id,c.chain_id,c.contract_address,c.invoice_id,c.merchant_address,c.token_address,c.amount_base_units) returning id into new_id;
 update kare.order_challenges set consumed_at=now() where id=p_challenge;
 return new_id;
end $$;
-- Only trusted server code may call this, after independently matching confirmed chain state.
-- Commit of status + event is atomic. Caller supplies the stable event id from the verifier.
create function kare.confirm_order(p_order uuid,p_event_id text) returns void
language plpgsql security definer set search_path = pg_catalog,kare as $$
declare current_status text;
begin
 select status into current_status from kare.orders where id=p_order for update;
 if not found then raise exception 'unknown order'; end if;
 if p_event_id !~ '^evt_[0-9a-f]{64}$' then raise exception 'invalid event id'; end if;
 if current_status='pending' then
  update kare.orders set status='confirmed',confirmed_at=now() where id=p_order;
  insert into kare.webhook_outbox(order_id,event_id) values(p_order,p_event_id);
 elsif not exists(select 1 from kare.webhook_outbox where order_id=p_order and event_id=p_event_id) then
  raise exception 'event mismatch';
 end if;
end $$;
-- Leases can expire after crashes. Fencing tokens stop stale workers acknowledging a new lease.
create function kare.claim_webhooks(p_limit integer,p_lease_seconds integer)
returns table(outbox_id uuid, order_id uuid, event_id text, lease_id uuid, attempts integer)
language plpgsql security definer set search_path = pg_catalog,kare as $$
begin
 if p_limit<1 or p_limit>100 or p_lease_seconds<10 or p_lease_seconds>300 then raise exception 'invalid lease'; end if;
 return query with candidates as (
  select o.id from kare.webhook_outbox o where (o.state='pending' and o.available_at<=now()) or (o.state='leased' and o.lease_until<now())
  order by o.created_at for update skip locked limit p_limit
 ) update kare.webhook_outbox o set state='leased', lease_id=gen_random_uuid(), lease_until=now()+make_interval(secs=>p_lease_seconds), attempts=o.attempts+1
 from candidates c where o.id=c.id returning o.id,o.order_id,o.event_id,o.lease_id,o.attempts;
end $$;
create function kare.finish_webhook(p_id uuid,p_lease uuid,p_success boolean,p_retry_seconds integer default 30) returns boolean
language plpgsql security definer set search_path = pg_catalog,kare as $$
begin
 if p_retry_seconds<1 or p_retry_seconds>86400 or p_success is null then raise exception 'invalid retry'; end if;
 update kare.webhook_outbox set state=case when p_success then 'delivered' else 'pending' end,
  delivered_at=case when p_success then now() else null end,
  available_at=case when p_success then available_at else now()+make_interval(secs=>p_retry_seconds) end,
  lease_id=null,lease_until=null
 where id=p_id and state='leased' and lease_id=p_lease and lease_until>now();
 return found;
end $$;
revoke all on function kare.consume_order_challenge(uuid,uuid),kare.confirm_order(uuid,text),kare.claim_webhooks(integer,integer),kare.finish_webhook(uuid,uuid,boolean,integer) from public,anon,authenticated;
grant execute on function kare.consume_order_challenge(uuid,uuid),kare.confirm_order(uuid,text),kare.claim_webhooks(integer,integer),kare.finish_webhook(uuid,uuid,boolean,integer) to service_role;
commit;
