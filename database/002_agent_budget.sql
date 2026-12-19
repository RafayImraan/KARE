-- Optional testnet agent spending ledger. Server-only; never expose service credentials to an agent client.
begin;
create schema if not exists kare_agent;
revoke all on schema kare_agent from public,anon,authenticated;
grant usage on schema kare_agent to service_role;
create table kare_agent.budgets (
 id uuid primary key default gen_random_uuid(),
 network text not null check(network ~ '^eip155:[1-9][0-9]*$'),
 asset text not null check(asset ~ '^0x[0-9a-f]{40}$' and asset <> '0x0000000000000000000000000000000000000000'),
 max_per_payment numeric(78,0) not null check(max_per_payment>0 and max_per_payment<power(2::numeric,256)),
 max_total numeric(78,0) not null check(max_total>0 and max_total<power(2::numeric,256)),
 settled numeric(78,0) not null default 0 check(settled>=0 and settled<=max_total),
 check(max_per_payment<=max_total)
);
create table kare_agent.reservations (
 id uuid primary key default gen_random_uuid(), budget_id uuid not null references kare_agent.budgets(id),
 amount numeric(78,0) not null check(amount>0),
 state text not null default 'pending' check(state in ('pending','settled','released')),
 created_at timestamptz not null default now(), resolved_at timestamptz
);
create index reservations_budget_state on kare_agent.reservations(budget_id,state);
alter table kare_agent.budgets enable row level security;
alter table kare_agent.reservations enable row level security;
-- A budget is provisioned only by an operator. The server must pin its id in trusted configuration.
create function kare_agent.reserve(p_budget uuid,p_network text,p_asset text,p_amount text) returns uuid
language plpgsql security definer set search_path=pg_catalog,kare_agent as $$
declare b kare_agent.budgets%rowtype; n numeric; pending numeric; new_id uuid;
begin
 if p_amount is null or p_amount !~ '^[1-9][0-9]{0,77}$' then raise exception 'invalid amount';end if;
 n:=p_amount::numeric;select * into b from kare_agent.budgets where id=p_budget for update;
 if not found or b.network is distinct from p_network or b.asset is distinct from lower(p_asset) then raise exception 'budget not allowed';end if;
 select coalesce(sum(r.amount),0) into pending from kare_agent.reservations r where r.budget_id=b.id and r.state='pending';
 if n>b.max_per_payment or b.settled+pending+n>b.max_total then raise exception 'spending limit exceeded';end if;
 insert into kare_agent.reservations(budget_id,amount) values(b.id,n) returning id into new_id;return new_id;
end $$;
create function kare_agent.resolve(p_budget uuid,p_id uuid,p_settled boolean) returns void
language plpgsql security definer set search_path=pg_catalog,kare_agent as $$
declare r kare_agent.reservations%rowtype;
begin
 if p_settled is null then raise exception 'invalid resolution';end if;
 perform 1 from kare_agent.budgets where id=p_budget for update;if not found then raise exception 'unknown budget';end if;
 select * into r from kare_agent.reservations where id=p_id and budget_id=p_budget for update;
 if not found or r.state<>'pending' then raise exception 'unknown or resolved reservation';end if;
 if p_settled then update kare_agent.budgets set settled=settled+r.amount where id=p_budget;end if;
 update kare_agent.reservations set state=case when p_settled then 'settled' else 'released' end,resolved_at=now() where id=p_id;
end $$;
revoke all on all tables in schema kare_agent from public,anon,authenticated,service_role;
revoke all on function kare_agent.reserve(uuid,text,text,text),kare_agent.resolve(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function kare_agent.reserve(uuid,text,text,text),kare_agent.resolve(uuid,uuid,boolean) to service_role;
commit;
