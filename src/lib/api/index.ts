import { demoApi } from './demo'
import { supabaseApi } from './supabase'
import type { Api } from './types'

// With VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set, the app talks to Supabase.
// Without them it runs in demo mode on this device, which is handy for showing shops.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const api: Api = url && key ? supabaseApi(url, key) : demoApi()
export type { Api, OrderEvent, Session } from './types'
