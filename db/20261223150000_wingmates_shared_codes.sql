-- Bonus codes are for everyone: any number of players can use one, once each. Pick your own word for `code` or leave it out.
-- `max_uses` limits how many times it works in all (empty = no limit). `repeatable` lets the same player use it again and again.
alter table wingmates.codes alter column max_uses drop default;
alter table wingmates.codes alter column max_uses drop not null;
alter table wingmates.codes add column if not exists repeatable boolean not null default false;
