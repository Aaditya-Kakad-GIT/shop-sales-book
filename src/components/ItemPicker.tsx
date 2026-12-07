import { useState } from 'react'
import { money } from '../lib/format'
import type { Item, Line } from '../lib/types'
import { Sheet, useSheetDismiss } from './Sheet'

type Props = {
  item: Item
  addons: Item[]
  currency: string
  onAdd: (line: Line) => void
  onClose: () => void
}

/** Picks size, flavour, extras and quantity for one item. Used at the counter and by customers. */
export function ItemPicker(props: Props) {
  return (
    <Sheet title={props.item.name} onClose={props.onClose}>
      <PickerBody {...props} />
    </Sheet>
  )
}

function PickerBody({ item, addons, currency, onAdd }: Props) {
  const dismiss = useSheetDismiss()
  const [size, setSize] = useState<string | null>(item.sizes.length === 1 ? item.sizes[0].name : null)
  const [flavour, setFlavour] = useState<string | null>(item.flavours.length === 1 ? item.flavours[0] : null)
  const [extras, setExtras] = useState<string[]>([])
  const [qty, setQty] = useState(1)
  const [tried, setTried] = useState(false)

  const base = item.sizes.length ? item.sizes.find((s) => s.name === size)?.price ?? null : item.price
  const chosen = addons.filter((a) => extras.includes(a.id))
  const unit = (base ?? 0) + chosen.reduce((s, a) => s + a.price, 0)
  const missingSize = item.sizes.length > 0 && !size
  const missingFlavour = item.flavours.length > 0 && !flavour
  const m = (n: number) => money(n, currency)

  const add = () => {
    setTried(true)
    if (missingSize || missingFlavour || base == null) return
    const line: Line = {
      item_id: item.id,
      name: item.name,
      price: base,
      size: item.sizes.length ? size : null,
      flavour: item.flavours.length ? flavour : null,
      addons: chosen.map((a) => ({ id: a.id, name: a.name, price: a.price })),
      qty,
    }
    dismiss(() => onAdd(line))
  }

  const need = (missing: boolean) => tried && missing && <span style={{ color: 'var(--bad)', textTransform: 'none', letterSpacing: 0 }}>· pick one</span>

  return (
    <>
      <div className="between">
        <div style={{ display: 'grid', gap: 2 }}>
          <h2>{item.name}</h2>
          <span className="note">{item.sizes.length ? 'Pick a size' : <span className="num">{m(item.price)}</span>}</span>
        </div>
        <button type="button" className="btn ghost small" onClick={() => dismiss()} data-skip-focus>Close</button>
      </div>

      {item.sizes.length > 0 && (
        <div className="group" style={{ gap: 8 }}>
          <span className="eyebrow">Size {need(missingSize)}</span>
          <div className="opt-grid" role="group" aria-label="Size">
            {item.sizes.map((s) => (
              <button key={s.name} type="button" className="opt" aria-pressed={size === s.name} onClick={() => setSize(s.name)}>
                {s.name} <small className="num">{m(s.price)}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {item.flavours.length > 0 && (
        <div className="group" style={{ gap: 8 }}>
          <span className="eyebrow">Flavour {need(missingFlavour)}</span>
          <div className="opt-grid" role="group" aria-label="Flavour">
            {item.flavours.map((f) => (
              <button key={f} type="button" className="opt" aria-pressed={flavour === f} onClick={() => setFlavour(f)}>{f}</button>
            ))}
          </div>
        </div>
      )}

      {addons.length > 0 && (
        <div className="group" style={{ gap: 8 }}>
          <span className="eyebrow">Extras</span>
          <div className="opt-grid" role="group" aria-label="Extras">
            {addons.map((a) => {
              const on = extras.includes(a.id)
              return (
                <button key={a.id} type="button" className="opt" aria-pressed={on}
                  onClick={() => setExtras(on ? extras.filter((x) => x !== a.id) : [...extras, a.id])}>
                  {on ? '✓ ' : '+ '}{a.name} <small className="num">{m(a.price)}</small>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="between" style={{ paddingTop: 4 }}>
        <div className="qty" aria-label="Quantity">
          <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="One less">−</button>
          <b>{qty}</b>
          <button type="button" onClick={() => setQty(Math.min(50, qty + 1))} aria-label="One more">+</button>
        </div>
        <button type="button" className="btn primary" style={{ minWidth: 172, minHeight: 50 }} onClick={add}>
          Add · <span className="num">{base == null ? '—' : m(unit * qty)}</span>
        </button>
      </div>
    </>
  )
}
