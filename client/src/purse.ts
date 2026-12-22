// Your Buttons and items. They live on the server; this browser only holds the key to them.
import type { ItemId, Paid, WalletView } from '../../shared/shop.ts';
import type { Tally } from '../../shared/goals.ts';
import type { OpenRoom } from '../../shared/protocol.ts';
import { isWalletKey } from '../../shared/protocol.ts';
import { fromSaveCode, toSaveCode } from '../../shared/savecode.ts';

/** Empty means "the site this page came from". An embed elsewhere (itch.io) sets VITE_SERVER at build time. */
export const SERVER = (import.meta.env.VITE_SERVER as string | undefined) ?? location.origin;
const KEY = 'wingmates.wallet';

function readKey(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (isWalletKey(saved)) return saved;
  } catch { /* blocked storage: the wallet lasts as long as the page */ }
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(KEY, key); } catch { /* as above */ }
  return key;
}

export class Purse {
  key = readKey();
  /** Null until the server has answered. */
  view: WalletView | null = null;
  /** Called when the view was updated in the background. */
  changed: () => void = () => {};

  private async call<V>(path: string, body?: object): Promise<V | null> {
    try {
      const r = await fetch(new URL(path, SERVER), {
        method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${this.key}` },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000),
      });
      return r.ok && r.status !== 204 ? await r.json() as V : null;
    } catch { return null; } // offline: bot games still work, they just don't pay
  }

  /** The key to these Buttons, for writing down. */
  get code(): string { return toSaveCode(this.key); }

  /** Is there anything here to lose? */
  get worthKeeping(): boolean { return !!this.view && (this.view.buttons > 0 || this.view.owned.length > 0); }

  /** Opens the wallet of a save code here instead of the current one. Nothing changes unless the server answers. */
  async restore(text: string): Promise<'ok' | 'same' | 'bad' | 'unreachable'> {
    const key = fromSaveCode(text), before = this.key;
    if (!key) return 'bad';
    if (key === before) return 'same';
    this.key = key;
    if (!await this.refresh()) {
      this.key = before;
      return 'unreachable';
    }
    try { localStorage.setItem(KEY, key); } catch { /* blocked storage: it lasts as long as the page */ }
    return 'ok';
  }

  async refresh(): Promise<boolean> {
    const v = await this.call<WalletView>('/api/wallet');
    if (v) this.view = v;
    return v !== null;
  }

  async buy(item: ItemId): Promise<'ok' | 'owned' | 'poor' | 'unknown' | 'unreachable'> {
    const r = await this.call<{ result: 'ok' | 'owned' | 'poor' | 'unknown'; wallet: WalletView }>('/api/buy', { item });
    if (!r) return 'unreachable';
    this.view = r.wallet;
    return r.result;
  }

  async redeem(code: string): Promise<{ result: 'ok' | 'used' | 'unknown' | 'unreachable'; added: number }> {
    const before = this.view?.buttons ?? 0;
    const r = await this.call<{ result: 'ok' | 'used' | 'unknown'; buttons?: number }>('/api/redeem', { code });
    if (r?.result === 'ok') await this.refresh();
    return { result: r?.result ?? 'unreachable', added: (this.view?.buttons ?? 0) - before };
  }

  soloStart(): void {
    void this.call('/api/solo/start', {});
  }

  /** The rooms anyone may join, or null if they can't be fetched. */
  rooms(): Promise<OpenRoom[] | null> {
    return this.call<OpenRoom[]>('/api/rooms');
  }

  async soloFinish(place: number, tally: Tally): Promise<Paid | 'too-short' | 'enough-today' | null> {
    const r = await this.call<{ result: Paid | 'too-short' | 'enough-today' }>('/api/solo/finish', { place, tally });
    if (r && typeof r.result === 'object') this.paid(r.result);
    return r?.result ?? null;
  }

  /** The last pay. For tests. */
  last: Paid | null = null;

  paid(p: Paid): void {
    this.last = p;
    void this.refresh().then((ok) => { if (ok) this.changed(); }); // for the goals
    if (this.view) this.view = { ...this.view, buttons: p.buttons, firstWinReady: this.view.firstWinReady && !p.firstWin };
  }
}
