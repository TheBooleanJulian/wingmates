-- wingmates (wingmates.thebooleanjulian.dev): Buttons (play money, never sold), what they bought, and bonus codes.
-- Source of truth for the SQL: wingmates/db. App role: wingmates_app (password via scripts/provision.mjs).
-- No personal data: a wallet is the SHA-256 of a random key kept in the player's browser. No names, no IPs.
-- The app never deletes, and can't create codes or change what they're worth.

create schema if not exists wingmates;

create table if not exists wingmates.wallets (
  id              text primary key check (id ~ '^[0-9a-f]{64}$'),
  buttons         integer not null default 0 check (buttons >= 0),
  win_day         integer not null default -1,   -- Singapore day number of the last first-win bonus
  solo_started_at timestamptz,                   -- a game against bots is running since
  solo_day        integer not null default -1,
  solo_games      integer not null default 0,    -- paid games against bots on that day
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists wingmates.wallet_items (
  wallet_id text not null references wingmates.wallets (id),
  item      text not null,                       -- 'hat:santa', see shared/shop.ts
  bought_at timestamptz not null default now(),
  primary key (wallet_id, item)
);

-- Every change to a balance. The unique key is what stops a game or a code from paying the same wallet twice.
create table if not exists wingmates.ledger (
  id        bigint generated always as identity primary key,
  wallet_id text not null references wingmates.wallets (id),
  kind      text not null check (kind in ('game', 'solo', 'buy', 'code')),
  ref       text not null,                       -- the game, item or code
  amount    integer not null,
  at        timestamptz not null default now(),
  unique (wallet_id, kind, ref)
);

-- Bonus codes, added by hand: Table Editor > schema wingmates > codes > Insert row. Only `buttons` is needed;
-- the code is made up for you. Each wallet can use a code once, and `max_uses` wallets can use it in all.
create table if not exists wingmates.codes (
  code       text primary key default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
             check (code ~ '^[A-Z0-9-]{6,32}$'),
  buttons    integer not null check (buttons between 1 and 100000),
  max_uses   integer not null default 1 check (max_uses > 0),
  uses       integer not null default 0 check (uses between 0 and max_uses),
  expires_at timestamptz,
  note       text,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'wingmates_app') then
    create role wingmates_app nologin;
  end if;
end $$;

revoke all on schema wingmates from public;
grant usage on schema wingmates to wingmates_app;
grant select, insert, update on wingmates.wallets to wingmates_app;
grant select, insert on wingmates.wallet_items, wingmates.ledger to wingmates_app;
grant select, update (uses) on wingmates.codes to wingmates_app;
