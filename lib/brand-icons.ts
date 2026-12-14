/**
 * Bump when ANY icon file in /public changes (favicon, icon.svg, PNGs,
 * apple-touch, maskable). Every icon URL and the manifest link carry it, so a
 * browser treats the new icon as a new resource instead of serving its cache.
 */
export const ICON_VERSION = 5;

/** `/favicon.ico` → `/favicon.ico?v=5` */
export const iconUrl = (path: string) => `${path}?v=${ICON_VERSION}`;
