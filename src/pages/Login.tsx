import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useSession } from '../state/session'

export function Login() {
  const { session } = useSession()
  const nav = useNavigate()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to="/app" replace />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setInfo('')
    if (!email.includes('@')) return setErr('Enter a valid email address.')
    if (password.length < 8) return setErr('Use a password of at least 8 characters.')
    setBusy(true)
    try {
      if (mode === 'in') {
        await api.signIn(email.trim(), password)
        nav('/app')
      } else {
        const r = await api.signUp(email.trim(), password)
        if (r.needsConfirmation) setInfo('Check your email for a link to confirm your account, then sign in.')
        else nav('/setup')
      }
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
          <div className="eyebrow">Shop Sales Book</div>
          <h1 className="page-title">{mode === 'in' ? 'Sign in to your shop' : 'Create an account'}</h1>
        </div>
        <div className="field">
          <label htmlFor="l-email">Email</label>
          <input id="l-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="l-pass">Password</label>
          <input id="l-pass" className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <p className="form-err" role="alert">{err}</p>
        {info && <div className="banner">{info}</div>}
        <button type="submit" className="btn primary block" disabled={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="btn ghost" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  )
}
