// The app can be served from the site root (local dev, Vercel) or from a sub-folder
// (GitHub Pages: /shop-sales-book/). Vite's BASE_URL tells us which.
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

/** Full shareable address for an app path, e.g. appUrl('/s/my-cafe/t/1'). */
export const appUrl = (path: string) => `${location.origin}${BASE}${path}`
