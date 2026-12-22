/** Tries a download up to three times: one hiccup shouldn't leave someone without a table. */
export async function retry<V>(load: () => Promise<V>): Promise<V> {
  for (let tries = 1; ; tries++) {
    try { return await load(); } catch (e) {
      if (tries === 3) throw e;
      await new Promise((r) => setTimeout(r, 600 * tries));
    }
  }
}
