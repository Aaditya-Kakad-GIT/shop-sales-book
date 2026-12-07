// Runs the real migration in an in-process Postgres (PGlite) with a small stand-in for
// Supabase's auth schema, then checks that shops cannot reach each other's data and that
// customer QR orders are priced by the server.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const ADMIN = '00000000-0000-4000-8000-0000000000ad'

let db: PGlite
let shopA = ''
let shopB = ''
let coffee = ''
let shake = ''
let cheese = ''
let hidden = ''

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
`

async function as(user: string | null, fn: () => Promise<unknown>) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false);`)
  await db.exec(user ? 'set role authenticated' : 'set role anon')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(SUPABASE_STUB)
  await db.exec(readFileSync('supabase/migrations/0001_init.sql', 'utf8'))
  await db.exec(`insert into auth.users (id) values ('${A}'), ('${B}'), ('${ADMIN}');
                 update public.profiles set is_platform_admin = true where id = '${ADMIN}';`)

  await as(A, async () => { shopA = (await q<{ id: string }>(`select id from create_shop('Cafe A', 'cafe-a')`))[0].id })
  await as(B, async () => { shopB = (await q<{ id: string }>(`select id from create_shop('Cafe B', 'cafe-b')`))[0].id })

  await as(A, async () => {
    cheese = (await q<{ id: string }>(
      `insert into items (shop_id, name, price, is_addon) values ($1, 'Extra cheese', 20, true) returning id`, [shopA]))[0].id
    coffee = (await q<{ id: string }>(
      `insert into items (shop_id, name, price, sizes, addon_ids) values ($1, 'Cold coffee', 0,
         '[{"name":"Small","price":90},{"name":"Large","price":140}]', array[$2::uuid]) returning id`, [shopA, cheese]))[0].id
    shake = (await q<{ id: string }>(
      `insert into items (shop_id, name, price, flavours) values ($1, 'Shake', 120, '{Mango,Oreo}') returning id`, [shopA]))[0].id
    hidden = (await q<{ id: string }>(
      `insert into items (shop_id, name, price, visible) values ($1, 'Old item', 50, false) returning id`, [shopA]))[0].id
  })
})

describe('tenant isolation', () => {
  it('a shop sees only its own shop row and items', async () => {
    await as(B, async () => {
      expect(await q(`select id from shops`)).toEqual([{ id: shopB }])
      expect(await q(`select id from items where shop_id = $1`, [shopA])).toEqual([])
    })
  })

  it('a shop cannot write into another shop', async () => {
    await as(B, async () => {
      await expect(q(`insert into items (shop_id, name, price) values ($1, 'Sneaky', 1)`, [shopA])).rejects.toThrow()
      await expect(q(`insert into orders (shop_id, channel, total) values ($1, 'counter', 10)`, [shopA])).rejects.toThrow()
      const updated = await q(`update items set price = 1 where shop_id = $1 returning id`, [shopA])
      expect(updated).toEqual([])
    })
  })

  it('an order cannot be moved to another shop', async () => {
    await as(A, async () => {
      const [o] = await q<{ id: string }>(`insert into orders (shop_id, channel, total) values ($1, 'counter', 10) returning id`, [shopA])
      await q(`update orders set shop_id = $1, total = 11 where id = $2`, [shopB, o.id])
      expect(await q(`select shop_id, total from orders where id = $1`, [o.id])).toEqual([{ shop_id: shopA, total: '11.00' }])
    })
  })

  it('customers (anon) cannot read tables directly', async () => {
    await as(null, async () => {
      await expect(q(`select * from orders`)).rejects.toThrow(/permission denied/)
      await expect(q(`select * from items`)).rejects.toThrow(/permission denied/)
    })
  })
})

describe('customer QR ordering', () => {
  it('the public menu lists visible items only', async () => {
    await as(null, async () => {
      const [{ m }] = await q<{ m: { shop: { name: string }; items: { id: string }[] } }>(`select get_public_menu('cafe-a') as m`)
      expect(m.shop.name).toBe('Cafe A')
      const ids = m.items.map((i) => i.id)
      expect(ids).toContain(coffee)
      expect(ids).not.toContain(hidden)
    })
  })

  it('prices come from the menu, not from the customer', async () => {
    await as(null, async () => {
      const lines = [
        { item_id: coffee, size: 'Large', qty: 2, price: 1, addon_ids: [cheese] },
        { item_id: shake, flavour: 'Mango', qty: 1, price: 0 },
      ]
      const [{ r }] = await q<{ r: { id: string; view_token: string; total: number } }>(
        `select place_qr_order('cafe-a', 2, 'Riya', $1::jsonb) as r`, [JSON.stringify(lines)])
      expect(Number(r.total)).toBe((140 + 20) * 2 + 120)

      const [{ o }] = await q<{ o: { payment_status: string; lines: { price: number }[] } }>(
        `select get_qr_order($1, $2) as o`, [r.id, r.view_token])
      expect(o.payment_status).toBe('pending')
      expect(Number(o.lines[0].price)).toBe(140)

      const [{ none }] = await q<{ none: unknown }>(`select get_qr_order($1, gen_random_uuid()) as none`, [r.id])
      expect(none).toBeNull()
    })
  })

  it('rejects bad orders', async () => {
    await as(null, async () => {
      const place = (table: number, lines: unknown) =>
        q(`select place_qr_order('cafe-a', $1, 'Riya', $2::jsonb)`, [table, JSON.stringify(lines)])
      await expect(place(99, [{ item_id: shake, flavour: 'Mango', qty: 1 }])).rejects.toThrow(/Unknown table/)
      await expect(place(1, [{ item_id: hidden, qty: 1 }])).rejects.toThrow(/no longer available/)
      await expect(place(1, [{ item_id: shake, qty: 1 }])).rejects.toThrow(/flavour/)
      await expect(place(1, [{ item_id: coffee, qty: 1 }])).rejects.toThrow(/size/)
      await expect(place(1, [{ item_id: shake, flavour: 'Mango', qty: 1, addon_ids: [cheese] }])).rejects.toThrow(/extra/)
      await expect(place(1, [{ item_id: cheese, qty: 1 }])).rejects.toThrow(/no longer available/)
      await expect(place(1, [])).rejects.toThrow(/empty/)
    })
  })

  it('numbers orders per shop per day', async () => {
    await as(A, async () => {
      const rows = await q<{ day_no: number }>(`select day_no from orders where shop_id = $1 order by day_no`, [shopA])
      expect(rows.map((r) => r.day_no)).toEqual(rows.map((_, i) => i + 1))
      const [n] = await q<{ day_no: number }>(
        `insert into orders (shop_id, channel, total) values ($1, 'counter', 5) returning day_no`, [shopA])
      expect(n.day_no).toBe(rows.length + 1)
    })
    await as(B, async () => {
      const [n] = await q<{ day_no: number }>(
        `insert into orders (shop_id, channel, total) values ($1, 'counter', 5) returning day_no`, [shopB])
      expect(n.day_no).toBe(1)
    })
  })
})

describe('admin', () => {
  it('only platform admins get shop stats', async () => {
    await as(A, async () => { await expect(q(`select * from admin_shop_stats()`)).rejects.toThrow(/admins only/) })
    await as(ADMIN, async () => {
      const rows = await q<{ slug: string }>(`select slug from admin_shop_stats()`)
      expect(rows.map((r) => r.slug).sort()).toEqual(['cafe-a', 'cafe-b'])
    })
  })
})
