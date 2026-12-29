import { App } from 'antd'
import dayjs, { Dayjs } from 'dayjs'
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { runRules } from './rules'
import { migrate } from './migrate'
import { DATA_VERSION, seed } from './seed'
import { State, User } from './types'

// ---- 儲存層：展示版用瀏覽器的 IndexedDB。接上後端時只需替換 load / save ----
const db = new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('facility-maintenance', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('kv')
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error)
})
const load = async () => { const d = await db; return new Promise<State | undefined>((ok, no) => { const r = d.transaction('kv').objectStore('kv').get('state'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }) }
const save = async (s: State) => { const d = await db; return new Promise<void>((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(s, 'state'); t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error) }) }

type Act = <T>(fn: (draft: State, user: User, now: Dayjs) => T, done?: string) => { ok: boolean; value?: T }
interface Store { state: State; user: User; now: Dayjs; act: Act; switchUser: (id: string) => void; reset: () => void }
const Ctx = createContext<Store>(null!)
export const useStore = () => useContext(Ctx)

const tab = new BroadcastChannel('facility-maintenance')
const savedUser = () => { try { return sessionStorage.getItem('user') } catch { return null } }

export function StoreProvider({ children }: { children: ReactNode }) {
  const { message } = App.useApp()
  const [state, setState] = useState<State>()
  const [userId, setUserId] = useState(savedUser() ?? 'mg-A02-t')
  const [now, setNow] = useState(dayjs())
  const ref = useRef<State>(undefined)

  const commit = useCallback((s: State) => {
    ref.current = s; setState(s)
    save(s).then(() => tab.postMessage('saved')).catch(() => message.error('無法儲存，瀏覽器空間可能已滿。請先到設定頁重設展示資料。'))
  }, [message])
  const tick = useCallback(() => {
    if (!ref.current) return
    const t = dayjs(), d = structuredClone(ref.current)
    setNow(t); if (runRules(d, t)) commit(d)
  }, [commit])

  useEffect(() => {
    load().catch(() => undefined).then((s) => { commit(!s ? seed(dayjs()) : s.version === DATA_VERSION ? s : migrate(s, dayjs()) ?? seed(dayjs())); tick() })
    const id = setInterval(tick, 60_000)
    tab.onmessage = () => load().then((s) => { if (s) { ref.current = s; setState(s) } })
    return () => clearInterval(id)
  }, [commit, tick])

  if (!state) return null
  const user = state.users.find((u) => u.id === userId) ?? state.users[0]
  const act: Act = (fn, done) => {
    const d = structuredClone(ref.current!), t = dayjs()
    try { const value = fn(d, user, t); runRules(d, t); setNow(t); commit(d); if (done) message.success(done); return { ok: true, value } }
    catch (e) { message.error((e as Error).message); return { ok: false } }
  }
  const switchUser = (id: string) => { try { sessionStorage.setItem('user', id) } catch { /* 無痕模式 */ } setUserId(id) }
  const reset = () => { commit(seed(dayjs())); tick() }
  return <Ctx.Provider value={{ state, user, now, act, switchUser, reset }}>{children}</Ctx.Provider>
}

// ---- 換頁：#/cases/xxx?a=b ----
export const go = (path: string) => { location.hash = path }
export function useRoute() {
  const parse = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); const [page = '', id] = p.split('/').map(decodeURIComponent); return { page, id, query: new URLSearchParams(q) } }
  const [r, set] = useState(parse)
  useEffect(() => { const f = () => { set(parse()); scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return r
}
