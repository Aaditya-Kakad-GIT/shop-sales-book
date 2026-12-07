import { useMemo, useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { TableOrdering } from '../../components/ShopSettings'
import { api } from '../../lib/api'
import { money, newId } from '../../lib/format'
import type { Item, Size } from '../../lib/types'
import { useShop } from '../../state/shop'

const blank = (shopId: string, is_addon = false): Item => ({
  id: newId(), shop_id: shopId, name: '', section: is_addon ? 'Extras' : '', price: 0, flavours: [], sizes: [],
  is_addon, addon_ids: [], visible: true, sort: 0,
})

export function MenuPage() {
  const { shop, items, setItems, toast, log } = useShop()
  const [editing, setEditing] = useState<Item | null>(null)
  const m = (n: number) => money(n, shop.currency)

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const i of items.filter((x) => !x.is_addon).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) {
      map.set(i.section || 'Menu', [...(map.get(i.section || 'Menu') ?? []), i])
    }
    return [...map.entries()]
  }, [items])
  const addons = items.filter((i) => i.is_addon).sort((a, b) => a.name.localeCompare(b.name))

  const toggleVisible = async (it: Item) => {
    try {
      const saved = await api.saveItem({ ...it, visible: !it.visible })
      setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)))
      toast(saved.visible ? `${saved.name} is back on the menu` : `${saved.name} hidden from the menu`)
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const priceText = (it: Item) =>
    it.sizes.length ? it.sizes.map((s) => `${s.name} ${m(s.price)}`).join(' · ') : m(it.price)

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h2 className="page-title">Menu</h2>
          <p className="note">{items.filter((i) => !i.is_addon).length} items · {addons.length} extras. Price changes apply to new orders only.</p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => setEditing(blank(shop.id, true))}>Add extra</button>
          <button type="button" className="btn primary" onClick={() => setEditing(blank(shop.id))}>Add item</button>
        </div>
      </div>

      <TableOrdering />

      {!items.length && (
        <div className="card empty">
          <p>Your menu is empty. Add the items you sell, with sizes or flavours where they have them.</p>
        </div>
      )}

      {groups.map(([section, list]) => (
        <section key={section} className="group">
          <h3 className="group-header"><span>{section}</span><span>{list.length}</span></h3>
          <div className="list">
          {list.map((it) => (
            <div key={it.id} className={`mrow ${it.visible ? '' : 'hidden'}`}>
              <div className="grow">
                <div className="mname">{it.name} {!it.visible && <span className="pill">Hidden</span>}</div>
                <div className="note num">{priceText(it)}</div>
                {(it.flavours.length > 0 || it.addon_ids.length > 0) && (
                  <div className="note">
                    {it.flavours.length > 0 && `Flavours: ${it.flavours.join(', ')}`}
                    {it.flavours.length > 0 && it.addon_ids.length > 0 && ' · '}
                    {it.addon_ids.length > 0 && `Extras: ${it.addon_ids.map((id) => items.find((a) => a.id === id)?.name).filter(Boolean).join(', ')}`}
                  </div>
                )}
              </div>
              <div className="row">
                <button type="button" className="btn small" onClick={() => void toggleVisible(it)}>{it.visible ? 'Hide' : 'Show'}</button>
                <button type="button" className="btn small" onClick={() => setEditing(it)}>Edit</button>
              </div>
            </div>
          ))}
          </div>
        </section>
      ))}

      {addons.length > 0 && (
        <section className="group">
          <h3 className="group-header">Extras (add-ons)</h3>
          <div className="list">
          {addons.map((it) => (
            <div key={it.id} className={`mrow ${it.visible ? '' : 'hidden'}`}>
              <div className="grow">
                <div className="mname">{it.name} {!it.visible && <span className="pill">Hidden</span>}</div>
                <div className="note num">{m(it.price)} · on {items.filter((x) => x.addon_ids.includes(it.id)).length} items</div>
              </div>
              <div className="row">
                <button type="button" className="btn small" onClick={() => void toggleVisible(it)}>{it.visible ? 'Hide' : 'Show'}</button>
                <button type="button" className="btn small" onClick={() => setEditing(it)}>Edit</button>
              </div>
            </div>
          ))}
          </div>
          <p className="note" style={{ padding: '6px 16px 0' }}>Charged on top of an item. Reports count them separately from your best sellers.</p>
        </section>
      )}

      {editing && (
        <ItemForm
          item={editing}
          all={items}
          onClose={() => setEditing(null)}
          onSaved={(saved, attachTo) => {
            setItems((list) => {
              let next = list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved]
              if (attachTo) {
                next = next.map((x) => {
                  if (x.is_addon) return x
                  const has = x.addon_ids.includes(saved.id)
                  const want = attachTo.includes(x.id)
                  return has === want ? x : { ...x, addon_ids: want ? [...x.addon_ids, saved.id] : x.addon_ids.filter((a) => a !== saved.id) }
                })
              }
              return next
            })
            setEditing(null)
            toast(`${saved.name} saved`)
            log('menu_item_saved', { is_addon: saved.is_addon })
          }}
          onDeleted={(id) => {
            setItems((list) => list.filter((x) => x.id !== id).map((x) => ({ ...x, addon_ids: x.addon_ids.filter((a) => a !== id) })))
            setEditing(null)
            toast('Removed from the menu')
          }}
        />
      )}
    </div>
  )
}

function ItemForm({ item, all, onClose, onSaved, onDeleted }: {
  item: Item
  all: Item[]
  onClose: () => void
  onSaved: (it: Item, attachTo?: string[]) => void
  onDeleted: (id: string) => void
}) {
  const isNew = !all.some((x) => x.id === item.id)
  const [name, setName] = useState(item.name)
  const [section, setSection] = useState(item.section)
  const [price, setPrice] = useState(item.sizes.length ? '' : String(item.price || ''))
  const [hasSizes, setHasSizes] = useState(item.sizes.length > 0)
  const [sizes, setSizes] = useState<{ name: string; price: string }[]>(
    item.sizes.length ? item.sizes.map((s) => ({ name: s.name, price: String(s.price) })) : [{ name: 'Regular', price: '' }, { name: 'Large', price: '' }],
  )
  const [flavours, setFlavours] = useState(item.flavours.join(', '))
  const [addonIds, setAddonIds] = useState(item.addon_ids)
  const [visible, setVisible] = useState(item.visible)
  // for an extra: which items offer it
  const [attachTo, setAttachTo] = useState(all.filter((x) => x.addon_ids.includes(item.id)).map((x) => x.id))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const sectionsList = [...new Set(all.filter((x) => !x.is_addon).map((x) => x.section).filter(Boolean))]
  const extras = all.filter((x) => x.is_addon)
  const plainItems = all.filter((x) => !x.is_addon)

  const save = async () => {
    setErr('')
    const nm = name.trim()
    if (!nm) return setErr('Give it a name.')
    let parsedSizes: Size[] = []
    let p = 0
    if (!item.is_addon && hasSizes) {
      parsedSizes = sizes.filter((s) => s.name.trim() || s.price).map((s) => ({ name: s.name.trim(), price: Number(s.price) }))
      if (parsedSizes.length < 1) return setErr('Add at least one size, or turn sizes off.')
      if (parsedSizes.some((s) => !s.name || !Number.isFinite(s.price) || s.price < 0)) return setErr('Each size needs a name and a price.')
      if (new Set(parsedSizes.map((s) => s.name)).size !== parsedSizes.length) return setErr('Two sizes have the same name.')
      p = Math.min(...parsedSizes.map((s) => s.price))
    } else {
      p = Number(price)
      if (price.trim() === '' || !Number.isFinite(p) || p < 0) return setErr('Enter a price, like 90.')
    }
    const fl = item.is_addon ? [] : [...new Set(flavours.split(',').map((f) => f.trim()).filter(Boolean))]
    const next: Item = {
      ...item, name: nm, section: section.trim().slice(0, 40), price: p, sizes: parsedSizes, flavours: fl,
      addon_ids: item.is_addon ? [] : addonIds, visible,
    }
    setBusy(true)
    try {
      const saved = await api.saveItem(next)
      if (item.is_addon) {
        // update which items offer this extra
        const changes = plainItems.filter((x) => x.addon_ids.includes(item.id) !== attachTo.includes(x.id))
        for (const x of changes) {
          await api.saveItem({ ...x, addon_ids: attachTo.includes(x.id) ? [...x.addon_ids, item.id] : x.addon_ids.filter((a) => a !== item.id) })
        }
        onSaved(saved, attachTo)
      } else onSaved(saved)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const del = async () => {
    if (!confirmDel) return setConfirmDel(true)
    setBusy(true)
    try {
      for (const x of plainItems.filter((x) => x.addon_ids.includes(item.id))) {
        await api.saveItem({ ...x, addon_ids: x.addon_ids.filter((a) => a !== item.id) })
      }
      await api.deleteItem(item.id)
      onDeleted(item.id)
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Sheet title={isNew ? 'New item' : `Edit ${item.name}`} onClose={onClose}>
      <h2>{isNew ? (item.is_addon ? 'New extra' : 'New item') : `Edit ${item.name}`}</h2>
      <div className="field">
        <label htmlFor="f-name">Name</label>
        <input id="f-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)}
          placeholder={item.is_addon ? 'e.g. Extra cheese' : 'e.g. Cold coffee'} />
      </div>

      {!item.is_addon && (
        <div className="field">
          <label htmlFor="f-sec">Section</label>
          <input id="f-sec" className="input" list="f-sections" maxLength={40} value={section} onChange={(e) => setSection(e.target.value)} placeholder="e.g. Beverages" />
          <datalist id="f-sections">{sectionsList.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
      )}

      {!item.is_addon && (
        <label className="check"><input type="checkbox" checked={hasSizes} onChange={(e) => setHasSizes(e.target.checked)} /> Comes in sizes with different prices</label>
      )}

      {!item.is_addon && hasSizes ? (
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Sizes</span>
          {sizes.map((s, i) => (
            <div className="size-row" key={i}>
              <input className="input" aria-label={`Size ${i + 1} name`} value={s.name} maxLength={20} placeholder="e.g. Small"
                onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className="input num" aria-label={`Size ${i + 1} price`} inputMode="decimal" value={s.price} placeholder="Price"
                onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
              <button type="button" className="btn small ghost" aria-label={`Remove size ${i + 1}`} onClick={() => setSizes(sizes.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => setSizes([...sizes, { name: '', price: '' }])} disabled={sizes.length >= 6}>Add size</button>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="f-price">Price</label>
          <input id="f-price" className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="90" />
        </div>
      )}

      {!item.is_addon && (
        <div className="field">
          <label htmlFor="f-flav">Flavours (same price, separate with commas)</label>
          <input id="f-flav" className="input" maxLength={300} value={flavours} onChange={(e) => setFlavours(e.target.value)} placeholder="e.g. Oreo, Mango, Chocolate" />
        </div>
      )}

      {!item.is_addon && extras.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="label">Extras offered with this item</span>
          <div className="opt-grid">
            {extras.map((a) => {
              const on = addonIds.includes(a.id)
              return (
                <button key={a.id} type="button" className="opt" aria-pressed={on}
                  onClick={() => setAddonIds(on ? addonIds.filter((x) => x !== a.id) : [...addonIds, a.id])}>
                  {on ? '✓ ' : '+ '}{a.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {item.is_addon && plainItems.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="label">Offer this extra on</span>
          <div className="opt-grid">
            {plainItems.map((x) => {
              const on = attachTo.includes(x.id)
              return (
                <button key={x.id} type="button" className="opt" aria-pressed={on}
                  onClick={() => setAttachTo(on ? attachTo.filter((a) => a !== x.id) : [...attachTo, x.id])}>
                  {on ? '✓ ' : ''}{x.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <label className="check"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Show on the menu</label>
      <p className="form-err" role="alert">{err}</p>
      <div className="between">
        {!isNew ? (
          <button type="button" className={`btn ${confirmDel ? 'danger' : 'ghost'}`} onClick={() => void del()} disabled={busy}>
            {confirmDel ? 'Tap again to delete' : 'Delete'}
          </button>
        ) : <span />}
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={busy}>Save</button>
        </div>
      </div>
      {!isNew && <p className="note">Deleting keeps past sales in your reports. To pause an item for a while, hide it instead.</p>}
    </Sheet>
  )
}
