import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { slugify } from '../lib/format'
import { appUrl } from '../lib/url'
import { useSession } from '../state/session'

/** First run after sign-up: name the shop and pick the address its table menus live at. */
export function Setup() {
  const { session, ready } = useSession()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [touched, setTouched] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  if (ready && !session) return <Navigate to="/login" replace />
  const s = touched ? slugify(slug) : slugify(name)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    if (!name.trim()) return setErr('Enter your shop name.')
    if (s.length < 2) return setErr('The web address needs at least 2 letters or numbers.')
    setBusy(true)
    try {
      await api.createShop(name.trim(), s)
      nav('/app/menu')
      location.reload()
    } catch (e2) {
      setErr((e2 as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-page">
      <form className="card stack auth-card" onSubmit={submit} noValidate>
        <div>
          <div className="eyebrow">Set up your shop</div>
          <h1 className="page-title">What's your shop called?</h1>
        </div>
        <div className="field">
          <label htmlFor="st-name">Shop name</label>
          <input id="st-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chai & Co." />
        </div>
        <div className="field">
          <label htmlFor="st-slug">Web address for table menus</label>
          <input id="st-slug" className="input" maxLength={40} value={touched ? slug : s} onChange={(e) => { setTouched(true); setSlug(e.target.value) }} />
          <span className="note">Customers' menus will be at {appUrl(`/s/${s || '…'}`).replace(/^https?:\/\//, '')}</span>
        </div>
        <p className="form-err" role="alert">{err}</p>
        <button type="submit" className="btn primary block" disabled={busy}>Create shop</button>
      </form>
    </div>
  )
}
