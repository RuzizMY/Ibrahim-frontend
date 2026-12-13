// The post-sign-in splash. A sign-in surface calls markSplash() just before it
// navigates into the app. The shell checks the flag once, plays the splash and
// clears it. A reload or an ordinary visit never shows it.
//
// sessionStorage, not a store: an SSO sign-in leaves the page for the identity
// provider and comes back in the same tab, and a store would not survive that trip.
// The timestamp keeps a flag from an abandoned SSO attempt from firing a day later.

const KEY = "ibrahim:splash";
const MAX_AGE_MS = 10 * 60 * 1000;

export function markSplash(): void {
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // storage disabled: no splash, nothing else changes
  }
}

/** True when a sign-in just happened. Read-only, so it is safe in a render. */
export function peekSplash(): boolean {
  try {
    const at = Number(sessionStorage.getItem(KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < MAX_AGE_MS;
  } catch {
    return false;
  }
}

export function clearSplash(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
