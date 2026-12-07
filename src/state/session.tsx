import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, type Session } from '../lib/api'

const Ctx = createContext<{ session: Session | null; ready: boolean }>({ session: null, ready: false })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let alive = true
    void api.getSession().then((s) => {
      if (!alive) return
      setSession(s)
      setReady(true)
    })
    const off = api.onAuthChange((s) => setSession(s))
    return () => {
      alive = false
      off()
    }
  }, [])
  return <Ctx.Provider value={{ session, ready }}>{children}</Ctx.Provider>
}

export const useSession = () => useContext(Ctx)
