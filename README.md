# Shop Sales Book

Orders, table-QR ordering and plain-language sales reports for small cafés and food carts.
Runs in the browser on the owner's phone. Nothing to install, no extra hardware needed.

## What's in v1

| Area | What it does |
| --- | --- |
| Order pad | Most-ordered items first, sections sorted by what sells, sizes with their own prices, flavours, extras (add-ons), quantity, Counter / Zomato / Swiggy / Phone, Cash or UPI, repeat last order, edit and void |
| Works offline | Counter orders are saved on the phone first and sent when the internet is back. Nothing taken at the counter is lost |
| Table-QR ordering | One QR code per table opens the shop's menu. The customer orders with their name, pays at the counter, and gets an order number and live status |
| New-order alerts | A table order pops up on the owner's screen with a chime. "Got it, paid" / "Got it, payment later". There's a "Waiting for payment" list |
| Reports | Today, 7 days, 30 days, this month, all time. Best sellers (extras kept out of the ranking), extras, sales by day, busy hours, days of the week, channels with commission and what the shop keeps, cash vs UPI, CSV download |
| What stands out | Under the key numbers on Reports: a one-sentence headline ("A stronger week, led by Cutting chai and the 6pm rush."), then cards for the change vs before, star of the menu, the three-hour rush, best weekday, what delivery apps leave you, who spends most, and short notes on the slowest seller, extras and cash vs UPI |
| Full report pages | Every Reports card (the four totals, Sales by day, Best sellers, Busy hours, Paid at the shop, channels) opens into its own page: tap it, and it grows out of the card; pull the top bar down or press back to put it away. The pages add items per order, order sizes, orders with extras, voided orders, sales by part of day, a weekday-by-hour heat map, per-item detail (daily sales, busiest hour, sizes and flavours, rising or falling), items often ordered together, items that didn't sell, per-table numbers, and a day-end cash/UPI/apps table |
| Look | "Day book": apricot paper, wine ink, camel and chocolate trims; Fraunces headings, Instrument Sans text, every digit and ₹ in Figtree; the current order is a paper ticket with a torn edge. Designed in Lovable, ported to this codebase |
| Menu | Add, edit, hide, delete. Price changes affect new orders only |
| Shop settings | No separate tab: tap the shop name or the settings button for name, address and account; table ordering and QR codes sit at the top of Menu; app commission is edited from Reports or the order pad |
| Feedback loop | A feedback button on every owner screen, usage events (app opened, order saved, report viewed…) and an `/admin` page showing each shop's activity and all feedback |
| Many shops, one backend | Every shop's data is separated by row-level security in Postgres. Tested in `tests/db.test.ts` |

Not in v1, by decision: online UPI through a payment gateway, raw-material inventory, menu-from-photo, Zomato/Swiggy integration.

## Run it in 1 minute (demo mode)

```bash
npm install
npm run dev
```

Open http://localhost:5173. With no Supabase keys the app runs in **demo mode**. It has a sample café with 10 weeks of orders, and everything stays in that browser. This is good for showing shops on your phone.

To see a table order arrive live, open **Menu → Table ordering → Preview** in a new tab, place an order, then switch back.

## Connect a real backend (Supabase, free tier)

1. Create a project at [supabase.com](https://supabase.com).
2. In the project's **SQL Editor**, paste and run `supabase/migrations/0001_init.sql`.
3. **Authentication → Providers → Email**: keep it on. For quick testing you can turn off "Confirm email".
4. Copy `.env.example` to `.env.local` and fill in the **Project URL** and **anon public key** from **Project Settings → API**.
5. `npm run dev`, create an account, name your shop, add the menu, print the QR codes.

Make yourself a platform admin (for `/admin`):

```sql
update public.profiles set is_platform_admin = true
where id = (select id from auth.users where email = 'you@example.com');
```

Add a second person (e.g. staff) to a shop. They sign up first, then:

```sql
insert into public.shop_members (shop_id, user_id, role)
select s.id, u.id, 'staff' from public.shops s, auth.users u
where s.slug = 'their-shop' and u.email = 'staff@example.com';
```

## Live demo (GitHub Pages)

Every push to `main` rebuilds and publishes the app with GitHub Actions (`.github/workflows/deploy.yml`).
With no Supabase secrets set, the hosted site runs in demo mode: each visitor gets their own sample café in their browser.
To point it at your real backend, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository secrets
(Settings → Secrets and variables → Actions) and re-run the workflow.

Build the Pages version locally with `BASE_PATH=/shop-sales-book/ npm run build:pages`.

## Deploy (Vercel, free)

Import the repo in Vercel and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as environment variables. `vercel.json` already sends every path to the app, so `/s/<shop>/t/<table>` QR links work.

## Onboarding a shop

1. Sign up with the owner's email (or yours, then add them as a member).
2. Create the shop. Its web address becomes the table-menu link: `/s/<address>/t/<table>`.
3. Enter the menu in **Menu**: sizes, flavours, extras.
4. Set the number of tables and print the QR codes from **Menu → Table ordering**.
5. Enter Zomato/Swiggy commission % from **Reports → App commission** (the order pad also offers it when an app isn't set up) so reports show what they keep.
6. Shop name, web address, switching shops and signing out: tap the shop name at the top.

## How it's built

- React + TypeScript + Vite, `react-router-dom`, no UI framework.
- Supabase: Postgres, auth and realtime. One schema file: `supabase/migrations/0001_init.sql`.
- `src/lib/api/`: one `Api` interface with two backends, `supabase.ts` and `demo.ts` (on-device). `outbox.ts` is the offline queue.
- `src/lib/pricing.ts`, `reports.ts` and `insights.ts` hold the pure logic, unit-tested in `tests/logic.test.ts`.
- `src/pages/owner/*`: the owner app. `src/pages/customer/*`: the table-QR pages.

### Security model

- Every table has row-level security. A signed-in user reaches only the shops in `shop_members`. Platform admins see all.
- Customers are anonymous and can't read or write any table. They use three server functions: `get_public_menu`, `place_qr_order` and `get_qr_order`.
- `place_qr_order` rejects hidden items, wrong sizes or flavours, extras that don't belong to the item, and unknown tables. It prices every order from the menu, so a customer cannot change what they pay.
- Each QR order gets a secret `view_token`, so a customer can see only their own order.
- An order's shop, day number and token can't be changed after it's created.

### Tests

```bash
npm test        # pricing/reports/insights + database tests (real migration in PGlite)
npm run build   # type-check and production build
```

## Known limits (fine for the pilot, revisit later)

- Reports are calculated in the browser. This is fast up to tens of thousands of orders per shop; after that, move them to SQL views.
- The table-order flood guard is simple: 15 orders per table per 10 minutes.
- There is no screen yet to invite staff (use the SQL above).
- Demo mode's live alert works only between tabs of the same browser.
