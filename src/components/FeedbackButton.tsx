import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { useShop } from '../state/shop'
import { Sheet } from './Sheet'

/** Always-visible way for owners to tell us what's wrong. Goes straight to the admin page. */
export function FeedbackButton() {
  const { shop, toast, log } = useShop()
  const loc = useLocation()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      const page = loc.pathname.split('/').pop() || 'record'
      await api.sendFeedback(shop.id, text.trim(), page)
      log('feedback_sent', { page })
      setText('')
      setOpen(false)
      toast('Thanks! We read every message.')
    } catch {
      toast("Couldn't send. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="btn small fb-btn no-print" onClick={() => setOpen(true)}>Feedback</button>
      {open && (
        <Sheet title="Send feedback" onClose={() => setOpen(false)}>
          <h2>Tell us what to fix</h2>
          <p className="note">What slowed you down, what's missing, what you'd change. Hindi, Marathi or English, anything works.</p>
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
            placeholder="e.g. I want to see how many cold coffees we sold after 6pm" />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="btn primary" disabled={!text.trim() || busy} onClick={send}>Send</button>
          </div>
        </Sheet>
      )}
    </>
  )
}
