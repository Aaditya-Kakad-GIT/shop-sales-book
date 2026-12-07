import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { appUrl } from '../../lib/url'
import { useShop } from '../../state/shop'

/** One printable card per table. Each QR opens that table's menu. */
export function QrPrintPage() {
  const { shop } = useShop()
  const [codes, setCodes] = useState<{ n: number; url: string; img: string }[]>([])

  useEffect(() => {
    let alive = true
    const tables = Array.from({ length: shop.table_count }, (_, i) => i + 1)
    void Promise.all(
      tables.map(async (n) => {
        const url = appUrl(`/s/${shop.slug}/t/${n}`)
        const img = await QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: 'M' })
        return { n, url, img }
      }),
    ).then((c) => alive && setCodes(c))
    return () => { alive = false }
  }, [shop.slug, shop.table_count])

  return (
    <div className="stack">
      <div className="between no-print">
        <div>
          <h2 className="page-title">Table QR codes</h2>
          <p className="note">Print, cut and stick one on each table. Each code opens that table's menu.</p>
        </div>
        <div className="row">
          <Link className="btn" to="/app/menu">Back</Link>
          <button type="button" className="btn primary" onClick={() => window.print()} disabled={!codes.length}>Print</button>
        </div>
      </div>
      {!shop.qr_ordering && <div className="banner no-print">Table ordering is switched off (Menu tab → Tables), so these codes will show a message instead of the menu.</div>}
      {shop.table_count === 0 && <p className="empty">This shop has no tables. Turn on “This shop has tables” in the Menu tab to print table QR codes.</p>}
      <div className="qr-grid">
        {codes.map((c) => (
          <div className="qr-card" key={c.n}>
            <div style={{ fontWeight: 700 }}>{shop.name}</div>
            <div className="t">Table {c.n}</div>
            <img src={c.img} alt={`QR code for table ${c.n}`} />
            <div style={{ fontSize: '0.9rem' }}>Scan to see the menu and order</div>
          </div>
        ))}
      </div>
    </div>
  )
}
