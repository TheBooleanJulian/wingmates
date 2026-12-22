// Wallets in Postgres (the shared Supabase project, schema `wingmates`). The rules are in wallet.ts; this file loads a
// wallet, holds it while they run, and writes the result with a ledger line, all or nothing.
import postgres from 'postgres';
import type { Progress, Tally } from '../shared/goals.ts';
import { priceOf, type Paid, type WalletView } from '../shared/shop.ts';
import { buy, newWallet, pay, soloFinish, soloStart, viewOf, type Wallet } from './wallet.ts';

export type Sql = postgres.Sql;
type Tx = postgres.TransactionSql;
/** A wallet from before the move to Postgres, with the games it was paid for. */
export type OldWallet = Omit<Wallet, 'progress'> & { receipts?: string[] };
export type Redeemed = { result: 'ok' | 'used' | 'unknown'; buttons: number };

const PATIENCE = 8000;

/** Opens a connection for one piece of work. Hyperdrive keeps the real ones open, so this is quick. */
export async function withDb<V>(url: string, later: (p: Promise<unknown>) => void, work: (sql: Sql) => Promise<V>): Promise<V> {
  const sql: Sql = postgres(url, { max: 1, fetch_types: false, connect_timeout: 5, onnotice: () => {} });
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      work(sql),
      new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('The database took too long')), PATIENCE); }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    later(sql.end({ timeout: 1 }).catch(() => {}));
  }
}

interface Row { buttons: number; win_day: number; solo_started_at: Date | null; solo_day: number; solo_games: number; progress: Partial<Progress>; owned: string[] }
const fromRow = (r: Row): Wallet => ({
  buttons: r.buttons, owned: r.owned, winDay: r.win_day,
  solo: { startedAt: r.solo_started_at?.getTime() ?? null, day: r.solo_day, games: r.solo_games }, progress: r.progress,
});

export class Store {
  private readonly sql: Sql;
  private readonly old: (id: string) => Promise<OldWallet | null>;
  private readonly now: () => number;

  constructor(sql: Sql, old: (id: string) => Promise<OldWallet | null> = async () => null, now: () => number = Date.now) {
    [this.sql, this.old, this.now] = [sql, old, now];
  }

  /** Looking doesn't create a wallet; most visitors never earn anything. */
  async view(id: string): Promise<WalletView> {
    return viewOf(await this.read(this.sql, id) ?? await this.moveIn(id) ?? newWallet(), this.now());
  }

  /** Pays for an online game once, however often it's asked. Null if it was already paid. */
  award(id: string, receipt: string, place: number, againstPeople: boolean, tally?: Tally): Promise<Paid | null> {
    return this.change(id, async (w, tx) => (await this.seen(tx, id, 'game', receipt) ? null : pay(w, place, againstPeople, this.now(), tally && { tally, online: true })), () => ['game', receipt]);
  }

  buy(id: string, item: string): Promise<{ result: ReturnType<typeof buy>; wallet: WalletView }> {
    if (priceOf(item) === null) return this.view(id).then((wallet) => ({ result: 'unknown', wallet }));
    return this.change(id, async (w) => ({ result: buy(w, item, this.now()), wallet: viewOf(w, this.now()) }), () => ['buy', item]);
  }

  soloStart(id: string): Promise<void> {
    return this.change(id, async (w) => soloStart(w, this.now()), () => null);
  }

  soloFinish(id: string, place: number, tally: Tally | null = null): Promise<Paid | 'too-short' | 'enough-today'> {
    return this.change(id, async (w) => soloFinish(w, place, this.now(), tally), () => ['solo', String(this.now())]);
  }

  /** A bonus code: anyone can use it, once each unless it's repeatable, and up to `max_uses` times in all if that's set. */
  redeem(id: string, code: string): Promise<Redeemed> {
    let ref = code;
    return this.change<Redeemed>(id, async (w, tx) => {
      const again = await this.seen(tx, id, 'code', code);
      if (again) ref = `${code} ${crypto.randomUUID()}`;
      if (again && !(await tx`select 1 from wingmates.codes where code = ${code} and repeatable`).length) return { result: 'used', buttons: w.buttons };
      const [bonus] = await tx<{ buttons: number }[]>`
        update wingmates.codes set uses = uses + 1
        where code = ${code} and (max_uses is null or uses < max_uses) and (expires_at is null or expires_at > now()) returning buttons`;
      if (!bonus) return { result: 'unknown', buttons: w.buttons };
      w.buttons += bonus.buttons;
      return { result: 'ok', buttons: w.buttons };
    }, () => ['code', ref]);
  }

  private async read(sql: Sql | Tx, id: string, lock = false): Promise<Wallet | null> {
    const [row] = await sql<Row[]>`
      select buttons, win_day, solo_started_at, solo_day, solo_games, progress,
        (select coalesce(json_agg(item order by bought_at, item), '[]') from wingmates.wallet_items where wallet_id = w.id) as owned
      from wingmates.wallets w where id = ${id} ${lock ? sql`for update of w` : sql``}`;
    return row ? fromRow(row) : null;
  }

  private async seen(tx: Tx, id: string, kind: string, ref: string): Promise<boolean> {
    return (await tx`select 1 from wingmates.ledger where wallet_id = ${id} and kind = ${kind} and ref = ${ref}`).length > 0;
  }

  /** Brings over a wallet from before Postgres. Two at once do no harm: only the first one lands. */
  private async moveIn(id: string): Promise<Wallet | null> {
    const w = await this.old(id);
    if (!w) return null;
    await this.sql.begin(async (tx) => {
      const [made] = await tx`
        insert into wingmates.wallets (id, buttons, win_day, solo_day, solo_games)
        values (${id}, ${w.buttons}, ${w.winDay}, ${w.solo.day}, ${w.solo.games}) on conflict do nothing returning id`;
      if (!made) return;
      for (const item of w.owned) await tx`insert into wingmates.wallet_items (wallet_id, item) values (${id}, ${item})`;
      for (const ref of w.receipts ?? []) await tx`insert into wingmates.ledger (wallet_id, kind, ref, amount) values (${id}, 'game', ${ref}, 0)`;
    });
    return this.read(this.sql, id);
  }

  /** Runs `fn` on the locked wallet and saves what it changed. `line` names the ledger entry if the balance moved. */
  private async change<V>(id: string, fn: (w: Wallet, tx: Tx) => Promise<V>, line: () => [kind: string, ref: string] | null): Promise<V> {
    if (!(await this.sql`select 1 from wingmates.wallets where id = ${id}`).length && !(await this.moveIn(id))) {
      await this.sql`insert into wingmates.wallets (id) values (${id}) on conflict do nothing`;
    }
    return await this.sql.begin(async (tx) => {
      const w = (await this.read(tx, id, true))!, before = { buttons: w.buttons, owned: w.owned };
      const result = await fn(w, tx);
      await tx`
        update wingmates.wallets set buttons = ${w.buttons}, win_day = ${w.winDay}, solo_day = ${w.solo.day}, solo_games = ${w.solo.games},
          solo_started_at = ${w.solo.startedAt === null ? null : new Date(w.solo.startedAt)}, updated_at = now(),
          progress = ${tx.json(w.progress as postgres.JSONValue)}
        where id = ${id}`;
      for (const item of w.owned) if (!before.owned.includes(item)) await tx`insert into wingmates.wallet_items (wallet_id, item) values (${id}, ${item})`;
      const entry = w.buttons === before.buttons ? null : line();
      if (entry) await tx`insert into wingmates.ledger (wallet_id, kind, ref, amount) values (${id}, ${entry[0]}, ${entry[1]}, ${w.buttons - before.buttons})`;
      return result;
    }) as V;
  }
}
