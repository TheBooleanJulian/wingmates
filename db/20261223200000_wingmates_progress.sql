-- Quests and achievements: what each wallet has done so far, as counts (see wingmates/shared/goals.ts). Nothing personal.
alter table wingmates.wallets add column if not exists progress jsonb not null default '{}'::jsonb;
