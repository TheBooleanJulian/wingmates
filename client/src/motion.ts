/** Less movement? The player's own setting, or the device's until they choose. The shell keeps the attribute up to date. */
export const still = { get matches(): boolean { return document.documentElement.dataset.tbjMotion === 'reduce'; } };
