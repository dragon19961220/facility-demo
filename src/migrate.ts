import dayjs, { Dayjs } from 'dayjs'
import { currentTerm, newId, reviewDay } from './rules'
import { DATA_VERSION, seed } from './seed'
import { State } from './types'

/** 從第 4 版起逐版升級，保留使用者已填的資料。更舊的版本回傳 undefined，改用全新示範資料 */
export function migrate(old: State, now: Dayjs): State | undefined {
  if (![4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(old.version)) return
  const fresh = seed(now), s = to16(old.version === 15 ? structuredClone(old) : to15(old.version === 14 ? structuredClone(old) : to14(old.version === 13 ? structuredClone(old) : to13(old.version === 12 ? structuredClone(old) : to12(old.version === 11 ? structuredClone(old) : to11(old.version === 10 ? structuredClone(old) : to10(old.version === 9 ? structuredClone(old) : to9(old.version === 8 ? structuredClone(old) : to8(old.version === 7 ? structuredClone(old) : to7(old.version === 6 ? structuredClone(old) : to6(old.version === 4 ? to5(old, fresh) : old, fresh), fresh, now), fresh, now), fresh), fresh), fresh), fresh), fresh))))
  s.version = DATA_VERSION
  return s
}
/** 第 16 版：「烘焙據點」改稱「波淘」；名稱被改過的不動 */
function to16(s: State): State {
  for (const x of s.sites) if (x.id === 'BK' && x.name === '烘焙據點') x.name = '波淘'
  for (const x of s.users) if (x.id === 'st-BK' && x.name === '烘焙據點同仁') x.name = '波淘同仁'
  return s
}
/** 第 15 版：廠商聯絡方式改成可分類的多筆，加入報價單和其他檢驗報告 */
function to15(s: State): State {
  const conv = (v: unknown) => typeof v === 'string' && v.trim() ? [{ kind: '其他' as const, value: v.trim() }] : []
  for (const v of s.vendors) { const o = v as typeof v & { contact?: string }; v.contacts ??= conv(o.contact); delete o.contact }
  for (const a of s.audits) if (a.entity === 'vendors') for (const c of a.changes) if (c.key === 'contact') Object.assign(c, { key: 'contacts', before: conv(c.before), after: conv(c.after) })
  s.quotes ??= []; s.inspections ??= []
  return s
}
/** 第 14 版：北屯的飲用水從 2027 年 3 月開始驗；已經登錄過或約好日期的不動 */
function to14(s: State): State {
  for (const t of s.tasks) if (t.site === 'A02' && t.title === '飲用水檢驗' && !t.logs.length && !t.visitOn && t.nextDue < '2027-03-01') t.nextDue = '2027-03-01'
  return s
}
/** 第 13 版：飲用水檢驗要登錄合格或不合格 */
function to13(s: State, fresh: State): State {
  for (const t of s.tasks) if (t.title === '飲用水檢驗') {
    t.recheck ??= true
    if (t.note === '驗大腸桿菌群，每季抽 1 台飲水機。採樣避開星期一。') t.note = fresh.tasks.find((x) => x.title === t.title)!.note
  }
  return s
}
/** 第 12 版：保養加上大品項，名稱改成 3M 樹脂、3M 活性碳、RO、泳池水、飲用水 */
function to12(s: State, fresh: State): State {
  const names: Record<string, string> = { 樹脂濾材更換: '3M 樹脂濾心更換', 活性碳濾材更換: '3M 活性碳濾心更換', 'RO 濾芯更換': 'RO 濾心更換', 泳池水質檢測: '泳池水檢驗', 飲用水檢測: '飲用水檢驗' }
  for (const t of s.tasks) {
    t.title = names[t.title] ?? t.title
    const f = fresh.tasks.find((x) => x.id === t.id) ?? fresh.tasks.find((x) => x.title === t.title)
    t.group ??= f?.group; t.note ??= f?.note
  }
  return s
}
/** 第 11 版：西屯 RO 在 1F 茶水間；北屯玻璃屋還沒啟用，那台飲水機先停用。使用者改過的不動 */
function to11(s: State, fresh: State): State {
  const get = (id: string) => s.equipment.find((e) => e.id === id && !s.audits.some((a) => a.entity === 'equipment' && a.targetId === id)), new_ = (id: string) => fresh.equipment.find((e) => e.id === id)!
  const ro = get('e60'), glass = get('e65')
  if (ro?.place === '茶水間') ro.place = new_('e60').place
  if (glass) Object.assign(glass, { status: new_('e65').status, note: new_('e65').note })
  return s
}
/** 第 10 版：次氯酸設備改成一年一次、過年前保養；報修人驗收的案件主管可以複查 */
function to10(s: State, fresh: State): State {
  for (const id of ['t06', 't16']) {
    const t = s.tasks.find((x) => x.id === id), f = fresh.tasks.find((x) => x.id === id)!
    if (!t || !t.title.includes('月份待確認') || s.audits.some((a) => a.entity === 'tasks' && a.targetId === id && a.changes.some((c) => ['title', 'everyMonths', 'nextDue'].includes(c.key)))) continue
    // 半年內做過的，那次就算今年的
    let d = dayjs(f.nextDue); while (t.logs[0] && d.diff(dayjs(t.logs[0].doneOn), 'month', true) < 6) d = d.add(12, 'month')
    Object.assign(t, { title: f.title, everyMonths: f.everyMonths, early: true, nextDue: d.format('YYYY-MM-DD') })
  }
  for (const c of s.cases) if (c.status === '已結案' && !c.autoClosed && c.verifiedBy === c.reporterName && (s.users.find((u) => u.id === c.reporterId)?.role ?? 'staff') === 'staff') c.reporterClosed = true
  return s
}
/** 第 9 版：飲水機補上位置，一項保養可對應多台設備 */
function to9(s: State, fresh: State): State {
  const touched = (entity: string, id: string) => s.audits.some((a) => a.entity === entity && a.targetId === id)
  const was: Record<string, string> = { e60: '位置待確認', e61: '位置待確認', e62: '位置待確認', e32: '茶水間' }
  for (const f of fresh.equipment) {
    const e = s.equipment.find((x) => x.id === f.id)
    if (['e63', 'e64', 'e65', 'e66', 'e67'].includes(f.id) && !e) s.equipment.push(f)
    else if (e && was[f.id] === e.place && !touched('equipment', e.id)) Object.assign(e, { site: f.site, locationId: f.locationId, place: f.place })
  }
  for (const t of s.tasks) {
    const o = t as typeof t & { equipmentId?: string }, f = fresh.tasks.find((x) => x.id === t.id)
    t.equipmentIds = f && !s.audits.some((a) => a.entity === 'tasks' && a.targetId === t.id && a.changes.some((c) => c.key === 'equipmentId')) ? f.equipmentIds : t.equipmentIds ?? (o.equipmentId ? [o.equipmentId] : undefined)
    delete o.equipmentId
  }
  // 總部的飲水機併到北屯一起換；改過、約好或登錄過的保留
  s.tasks = s.tasks.filter((t) => !['t31', 't32'].includes(t.id) || t.logs.length || t.visitOn || touched('tasks', t.id))
  return s
}
/** 第 8 版：季別改用學院行事曆、保養改成既定月份、飲水機分過濾系統。改過或登錄過的資料都保留 */
function to8(s: State, fresh: State, now: Dayjs): State {
  const used = (id: string) => s.cases.some((c) => c.reviewTerm === id)
  const mine = s.terms.filter((t) => !fresh.terms.some((f) => f.id === t.id && !f.draft) && (!t.draft || used(t.id)))
  s.terms = [...mine, ...fresh.terms.filter((f) => !mine.some((t) => t.id === f.id || t.name === f.name || (t.start <= f.end && f.start <= t.end)))]
  for (const c of s.cases) if (c.status === '暫緩') {
    const t = s.terms.find((x) => x.id === c.reviewTerm) ?? currentTerm(s, now) ?? s.terms.at(-1)!
    c.reviewTerm = t.id; c.reviewOn = reviewDay(t)
  }
  for (const e of s.equipment) if (!e.filter && e.name.includes('飲水機')) e.filter = e.brand === '3M' ? '3M' : undefined
  for (const p of fresh.parts) if (p.id === 'ro-filter' && !s.parts.some((x) => x.id === p.id)) s.parts.push(p)
  for (const e of fresh.equipment) if (['e60', 'e61', 'e62'].includes(e.id) && !s.equipment.some((x) => x.id === e.id)) s.equipment.push(e)
  const touched = (id: string) => s.audits.some((a) => a.entity === 'tasks' && a.targetId === id)
  for (const f of fresh.tasks) {
    const t = s.tasks.find((x) => x.id === f.id)
    if (!t) { if (f.title.startsWith('RO')) s.tasks.push(f); continue }
    if (touched(t.id)) continue
    let d = dayjs(f.nextDue); while (t.logs[0] && d.format('YYYY-MM') <= t.logs[0].doneOn.slice(0, 7)) d = d.add(f.everyMonths, 'month')
    Object.assign(t, { title: f.title, equipmentIds: f.equipmentIds, everyMonths: f.everyMonths, nextDue: d.format('YYYY-MM-DD') })
  }
  for (const t of s.tasks) if (t.unit !== '週') t.nextDue = `${t.nextDue.slice(0, 7)}-01`
  // 示範季沒有人登錄過才換成正式週次
  for (const site of ['A01', 'A02'] as const) {
    const w = s.washes.filter((x) => x.site === site)
    if (w.every((x) => x.term === '示範季' && (!x.done || x.no <= 2))) s.washes = [...s.washes.filter((x) => x.site !== site), ...fresh.washes.filter((x) => x.site === site)]
  }
  return s
}
/** 第 7 版：自訂季別、退件、耗材規格合成一份清單。原本的庫存數量留在資料裡，只是不再顯示 */
function to7(s: State, fresh: State, now: Dayjs): State {
  s.terms ??= fresh.terms
  const term = currentTerm(s, now) ?? s.terms.at(-1)!
  for (const c of s.cases) {
    if (c.status === '暫緩') { c.reviewTerm ??= term.id; c.reviewOn = s.terms.find((t) => t.id === c.reviewTerm)!.end }
    if ((c.closeKind as string) === '正常狀況，不用修') { c.status = '已退件'; c.closeKind = undefined }
  }
  for (const x of s.specs) if (!x.partId) {
    let p = s.parts.find((y) => y.name === x.kind)
    if (!p) { p = { id: newId(s, 'part'), name: x.kind, spec: x.spec, unit: '個', buyFrom: '' }; s.parts.push(p) }
    x.partId = p.id
  }
  return s
}
/** 第 6 版：「行政」改稱「門市」，加入暫緩與正常狀況的示範案件 */
function to6(old: State, fresh: State): State {
  const s: State = JSON.parse(JSON.stringify(old).replaceAll('北屯行政', '北屯門市').replaceAll('西屯行政', '西屯門市'))
  s.cases.push(...fresh.cases.filter((c) => ['示範置物櫃', '示範冷氣'].includes(c.item) && !s.cases.some((x) => x.id === c.id)))
  return s
}
function to5(old: State, fresh: State): State {
  const s = structuredClone(old)
  s.audits ??= []
  s.cases.forEach((c, i) => {
    c.token ??= Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('') + i
    c.afterPhotos ??= []
    if ((c.status as string) === '已完成') { c.status = '已結案'; c.verifiedBy = '舊資料，沒有驗收紀錄' }
    if (c.status === '已結案' || c.status === '無法修復／不處理') c.closedAt ??= c.completedAt ?? c.createdAt
  })
  for (const e of s.equipment) { e.status ??= '使用中'; e.photos ??= []; e.boughtOn ??= '' }
  if (!s.equipment.some((e) => e.id === 'e90')) {
    s.equipment.unshift(...fresh.equipment.filter((e) => e.id === 'e90'))
    s.cases.push(...fresh.cases.filter((c) => c.equipmentId === 'e90').map((c, i) => ({ ...c, id: `${c.id}-示範${i + 1}` })))
  }
  return s
}
