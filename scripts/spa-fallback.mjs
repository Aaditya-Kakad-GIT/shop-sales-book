// GitHub Pages has no SPA rewrites. Serving the app as 404.html makes deep links
// (a table's QR address, /app/reports) load the app, which then reads the URL.
import { copyFileSync } from 'node:fs'
copyFileSync('dist/index.html', 'dist/404.html')
console.log('dist/404.html written')
