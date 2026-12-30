// 流程規則：不碰畫面與儲存，之後換成後端時可整份搬過去。
// 每個動作直接修改傳入的草稿 state；不合規則就 throw，外層會放棄這份草稿。
import dayjs, { Dayjs } from 'dayjs'
import {
  Attachment, AuditEntity, CaseEvent, CloseKind, Equipment, MaintTask, Purchase, PurchaseKind, PurchaseLine, RepairCase, Season, SeasonSetting, SiteId, Sop, Standard, State, Term, LocationSpec, Part, UsedPart, User, WAITING, WaitingStatus, WashWeek,
  Inspection, Mail, MaintLog, Quote, TestResult, Vendor, VendorContact } from './types'
import { NO_RECORD, untouched } from './sheet'

export const LIMITS = { urgentHours: 24, remindWorkdays: 3, escalateWorkdays: 5, assessWorkdays: 3, reopenDays: 7, contractLeadDays: [60, 30], maxPhotos: 5, weeklyLeadDays: 2, termWeeks: 16, verifyDays: 7, warrantyLeadDays: [60, 30], directorOverdueDays: 7, reviewLeadDays: 14 }

const day = (d: Dayjs) => d.format('YYYY-MM-DD')
const fail = (msg: string): never => { throw new Error(msg) }
const need = (v: string | undefined, msg: string) => (v && v.trim() ? v.trim() : fail(msg))

/** 往後推 n 個工作天（週一到週五；國定假日尚未納入） */
export function addWorkdays(from: Dayjs, n: number): Dayjs {
  let d = from
  while (n > 0) { d = d.add(1, 'day'); if (d.day() !== 0 && d.day() !== 6) n-- }
  return d
}
export const isOpen = (c: RepairCase) => c.status !== '已結案' && c.status !== '無法修復／不處理' && c.status !== '已退件'
export const isWaiting = (c: RepairCase) => (WAITING as readonly string[]).includes(c.status)
/** 季別依日期排序 */
export const sortedTerms = (s: State) => [...s.terms].sort((a, b) => a.start.localeCompare(b.start))
/** 季末檢討的期限：季休開始前要決定，才來得及排施工；沒有填季休就用結束日 */
export const reviewDay = (t: Term) => t.offStart ?? t.end
/** 目前這一季；兩季之間有空檔時回傳下一季 */
export const currentTerm = (s: State, now: Dayjs) => sortedTerms(s).find((t) => t.end >= day(now))
/** 統計範圍從上一季結束的隔天算起，季休期間才不會漏掉 */
export const termFrom = (s: State, t: Term) => { const p = sortedTerms(s).filter((x) => x.end < t.start).at(-1); return p ? day(dayjs(p.end).add(1, 'day')) : t.start }
export const termName = (s: State, c: RepairCase) => s.terms.find((t) => t.id === c.reviewTerm)?.name ?? '未設定季別'
const setReview = (c: RepairCase, t: Term) => { c.reviewTerm = t.id; c.reviewOn = reviewDay(t) }
export const isDeferred = (c: RepairCase) => c.status === '暫緩'
export const acceptDeadline = (c: RepairCase) => c.urgent ? dayjs(c.createdAt).add(LIMITS.urgentHours, 'hour') : addWorkdays(dayjs(c.createdAt), LIMITS.remindWorkdays)
export const needsAssessment = (c: RepairCase) => c.status === '處理中' && !!c.escalatedAt && !c.assessedAt
export const assessDeadline = (c: RepairCase) => addWorkdays(dayjs(c.escalatedAt), LIMITS.assessWorkdays)

/** 案件目前是否逾時，回傳原因 */
export function overdueReason(c: RepairCase, now: Dayjs): string | undefined {
  if (c.status === '待受理' && now.isAfter(acceptDeadline(c))) return '逾時未受理'
  if (needsAssessment(c) && now.isAfter(assessDeadline(c))) return '逾時未評估'
  if (isWaiting(c) && c.followUp && c.followUp < day(now)) return '追蹤日已過'
  if (isDeferred(c) && c.reviewOn! < day(now)) return '季末未檢討'
  if (c.status === '處理中' && c.plannedDate && c.plannedDate < day(now)) return '預計維修日已過'
  if (c.status === '待驗收' && now.diff(dayjs(c.completedAt), 'day', true) > LIMITS.verifyDays) return '逾時未驗收'
}

// ---- 權限 ----
export const seesAllSites = (u: User) => u.role === 'maintainer' || u.role === 'director'
export const canSeeSite = (u: User, site: SiteId) => seesAllSites(u) || u.site === site
export const canSeeMoney = (u: User) => u.role !== 'staff'
export const canManageSite = (u: User, site: SiteId) => seesAllSites(u) || (u.role === 'siteManager' && u.site === site)
/** 轉單後由維修專員負責，現場主管只看進度 */
export const canHandle = (u: User, c: RepairCase) => seesAllSites(u) || (u.role === 'siteManager' && u.site === c.site && !c.escalatedAt)
/** 待驗收時隨時可以退回；結案後 7 天內還能重開 */
export const canReject = (c: RepairCase, now: Dayjs) => c.status === '待驗收' || (!!c.closedAt && (c.status === '已結案' || c.status === '已退件') && now.diff(dayjs(c.closedAt), 'day', true) <= LIMITS.reopenDays)
export const canReopen = (u: User, c: RepairCase, now: Dayjs) => canReject(c, now) && (u.id === c.reporterId || canManageSite(u, c.site))
const isFixer = (id: string | undefined, c: RepairCase) => !!id && (id === c.completedBy || id === c.assigneeId)
/** 由報修人、該據點現場主管或上級主管驗收；修的人不能驗收自己的案件 */
export const canVerify = (u: User, c: RepairCase) => c.status === '待驗收' && !isFixer(u.id, c) && (u.id === c.reporterId || u.role === 'director' || (u.role === 'siteManager' && u.site === c.site))

/** 報修人驗收後，主管 7 天內可以複查；修的人不能複查自己的案件 */
export const canRecheck = (u: User, c: RepairCase, now: Dayjs) => c.status === '已結案' && !!c.reporterClosed && !c.recheckedBy && canReject(c, now) && !isFixer(u.id, c) && (u.role === 'director' || (u.role === 'siteManager' && u.site === c.site))

/** 負責人；報修表匯入的案件顯示表上的承修者 */
export const ownerName = (s: State, c: RepairCase) => c.fixer ?? (c.assigneeId ? userName(s, c.assigneeId) : '尚未受理')

// ---- 共用 ----
export const newId = (s: State, prefix: string) => `${prefix}${++s.seq}`
export const userName = (s: State, id?: string) => s.users.find((u) => u.id === id)?.name ?? '系統'
export const siteOf = (s: State, id: SiteId) => s.sites.find((x) => x.id === id)!
export const locName = (s: State, id: string) => { const l = s.locations.find((x) => x.id === id); return l?.name ?? '未指定位置' }
/** 區域統稱加上手動填的細部位置 */
export const placeOf = (s: State, x: { locationId: string; place: string; sheet?: string }) => x.sheet ? x.place : [locName(s, x.locationId), x.place].filter(Boolean).join('／')
const norm = (t: string) => t.toLowerCase().replace(/[\s（）()／/、，,]/g, '')
/** 兩段文字有連續兩個字相同就視為相關，用來從同區域挑出可能用得到的規格與紀錄 */
export function related(a: string, b: string) { const x = norm(a), y = norm(b); for (let i = 0; i < x.length - 1; i++) if (y.includes(x.slice(i, i + 2))) return true; return false }
export const getCase = (s: State, id: string) => s.cases.find((c) => c.id === id) ?? fail('找不到這筆案件')
const log = (x: { events: CaseEvent[] }, now: Dayjs, by: string, text: string) => { x.events.push({ at: now.toISOString(), by, text }) }
const handler = (u: User, c: RepairCase) => { if (!canHandle(u, c)) fail('你沒有處理這筆案件的權限') }
const opened = (c: RepairCase) => { if (!isOpen(c)) fail('案件已結案，請先重開'); if (c.status === '待驗收') fail('案件已修好，正在等驗收') }
const accepted = (c: RepairCase) => { opened(c); if (c.status === '待受理') fail('請先受理案件') }

function mail(s: State, now: Dayjs, to: (string | undefined)[], subject: string, body: string, o: { cc?: string[]; caseId?: string; urgent?: boolean } = {}) {
  const uniq = [...new Set(to.filter((x): x is string => !!x))]
  if (!uniq.length) return
  s.mails.unshift({ id: newId(s, 'M'), at: now.toISOString(), to: uniq, cc: [...new Set(o.cc ?? [])].filter((x) => !uniq.includes(x)), subject: (o.urgent ? '【緊急】' : '') + subject, body, caseId: o.caseId, urgent: !!o.urgent })
}
/** 信裡的按鈕要帶收件人去哪裡：受理、處理的人直接進維修單；報修的員工進免登入的進度頁 */
export function mailLink(s: State, m: Mail, uid: string): { path: string; label: string; open?: boolean } | undefined {
  const c = s.cases.find((x) => x.id === m.caseId), u = s.users.find((x) => x.id === uid); if (!c || !u) return
  return u.role === 'staff' && c.reporterId === uid ? { path: trackLink(c), label: '查看報修進度', open: true } : { path: `/cases/${encodeURIComponent(c.id)}`, label: `開啟維修單 ${c.id}` }
}
const caseText = (s: State, c: RepairCase) =>
  `維修單號：${c.id}\n據點：${siteOf(s, c.site).name}\n位置：${placeOf(s, c)}\n物品：${c.item}\n狀況：${c.desc}\n報修人：${c.reporterName}`
const directors = (s: State) => s.users.filter((u) => u.role === 'director').map((u) => u.id)

const snap = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '')

// ---- 修改紀錄：記下誰、何時、改前改後 ----
type Row = { id: string }
export function recordChange(s: State, u: User, now: Dayjs, entity: AuditEntity, row: Row, name: string, site: SiteId | undefined, action: string, before?: Row) {
  const a = row as unknown as Record<string, unknown>, b = before as unknown as Record<string, unknown> | undefined
  const changes = b ? [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])).map((key) => ({ key, before: b[key], after: snap(a[key] ?? null) })) : []
  if (b && !changes.length) return
  s.audits.unshift({ id: newId(s, 'A'), at: now.toISOString(), by: u.name, entity, targetId: row.id, name, site, ...(Array.isArray(a.sites) && { sites: [...a.sites] as SiteId[] }), action, changes })
}
/** 新增或修改一筆資料，並自動留下修改紀錄 */
export function saveRow<T extends Row>(s: State, u: User, now: Dayjs, entity: AuditEntity, prefix: string, id: string | undefined, name: string, site: SiteId | undefined, values: Omit<T, 'id'>) {
  if (u.role === 'staff' || (site && !canManageSite(u, site))) fail('你沒有編輯這個據點資料的權限')
  const list = s[entity] as unknown as T[], old = list.find((x) => x.id === id)
  if (old) {
    const oldSite = (old as unknown as { site?: SiteId }).site; if (oldSite && !canManageSite(u, oldSite)) fail('你沒有編輯這個據點資料的權限')
    const before = snap(old); Object.assign(old, values); recordChange(s, u, now, entity, old, name, site, '修改', before)
  } else { const row = { ...values, id: newId(s, prefix) } as T; list.push(row); recordChange(s, u, now, entity, row, name, site, '新增') }
}
export const canRestore = (s: State, u: User, id: string) => { const a = s.audits.find((x) => x.id === id); return !!a && a.changes.length > 0 && u.role !== 'staff' && (!a.site || canManageSite(u, a.site)) && (!a.sites || a.sites.every((x) => canManageSite(u, x))) }
/** 只有目前內容仍是「改後」的樣子才復原，避免蓋掉之後的修改 */
export function restoreChange(s: State, u: User, now: Dayjs, id: string) {
  if (!canRestore(s, u, id)) fail('這筆紀錄不能復原')
  const a = s.audits.find((x) => x.id === id)!, row = (s[a.entity] as unknown as Row[]).find((x) => x.id === a.targetId) ?? fail('原本的資料已經不存在')
  const cur = row as unknown as Record<string, unknown>
  if (a.changes.some((c) => !same(cur[c.key], c.after))) fail('這些欄位後來又改過，請先復原較新的紀錄')
  const before = snap(row); for (const c of a.changes) cur[c.key] = c.before === undefined ? undefined : snap(c.before)
  recordChange(s, u, now, a.entity, row, a.name, a.site, '復原', before)
}

// ---- 保固 ----
export const inWarranty = (e: Equipment | undefined, now: Dayjs) => !!e?.warrantyUntil && e.warrantyUntil >= day(now)

// ---- 花費 ----
const SPENT = ['已到貨', '待核銷', '已核銷']
export interface Cost { date: string; site: SiteId; amount: number; caseId?: string; equipmentId?: string; vendor: string; label: string }
export function costEntries(s: State): Cost[] {
  const own = s.cases.filter((c) => (c.labor ?? 0) + (c.material ?? 0) > 0).map((c): Cost => ({ date: c.completedOn ?? day(dayjs(c.createdAt)), site: c.site, amount: (c.labor ?? 0) + (c.material ?? 0), caseId: c.id, equipmentId: c.equipmentId, vendor: s.vendors.find((v) => v.id === c.vendorId)?.name ?? '未指定廠商', label: c.item }))
  const bought = s.purchases.filter((p) => SPENT.includes(p.status)).map((p): Cost => { const c = s.cases.find((x) => x.id === p.caseId); return { date: day(dayjs(p.createdAt)), site: p.site, amount: purchaseTotal(p), caseId: p.caseId, equipmentId: c?.equipmentId, vendor: p.vendor || '未指定廠商', label: p.lines.map((l) => l.name).join('、') } })
  return [...own, ...bought]
}
export const caseCost = (s: State, id: string) => costEntries(s).filter((x) => x.caseId === id).reduce((n, x) => n + x.amount, 0)
const amount = (v: number | undefined, msg: string) => (typeof v === 'number' && v >= 0 ? v : fail(msg))
export function updateCost(s: State, u: User, now: Dayjs, id: string, labor: number, material: number) {
  const c = getCase(s, id); handler(u, c); const before = { id: c.id, labor: c.labor, material: c.material }
  c.labor = amount(labor, '請填寫工錢，沒有就填 0'); c.material = amount(material, '請填寫材料費，沒有就填 0')
  recordChange(s, u, now, 'cases', { id: c.id, labor: c.labor, material: c.material } as Row, `${c.id} ${c.item}`, c.site, '修改花費', before as Row)
}

// ---- 案件 ----
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
export const trackLink = (c: RepairCase) => `/t/${c.token}`
export interface NewCase { reporterId?: string; reporterName?: string; site: SiteId; locationId: string; place: string; item: string; desc: string; urgent: boolean; photos: string[] }
/** 掃 QR code 報修不需要登入，所以報修人由表單選擇，不看目前登入的人 */
export function createCase(s: State, now: Dayjs, i: NewCase): RepairCase {
  const who = s.users.find((x) => x.id === i.reporterId)
  const reporterName = who?.name ?? need(i.reporterName, '請選擇報修人')
  if (!s.locations.some((l) => l.id === i.locationId && l.site === i.site)) fail('請選擇區域')
  need(i.item, '請填寫物品名稱'); need(i.desc, '請描述狀況')
  if (!i.photos.length) fail('請至少附上 1 張照片')
  if (i.photos.length > LIMITS.maxPhotos) fail(`照片最多 ${LIMITS.maxPhotos} 張`)
  const c: RepairCase = {
    site: i.site, locationId: i.locationId, place: i.place?.trim() ?? '', urgent: i.urgent, photos: i.photos, item: i.item.trim(), desc: i.desc.trim(), id: `${i.site}-${now.format('YYMM')}-${String(++s.seq).padStart(4, '0')}`,
    reporterId: who?.id, reporterName, createdAt: now.toISOString(), status: '待受理', used: [], events: [], token: newToken(), afterPhotos: [],
  }
  c.equipmentId = guessEquipment(s, c)
  s.cases.unshift(c)
  log(c, now, reporterName, `送出報修${i.urgent ? '（緊急）' : ''}`)
  const e = s.equipment.find((x) => x.id === c.equipmentId), warranty = inWarranty(e, now) ? `\n\n這台設備還在保固內（到 ${e!.warrantyUntil}），請先聯絡原廠。` : ''
  const managers = siteOf(s, i.site).managerIds
  if (!managers.length) { assignToMaintainer(s, c, now, '此據點沒有現場主管，直接派給維修專員'); return c }
  mail(s, now, i.urgent ? [...managers, s.maintainerId] : managers, `新報修：${c.item}`,
    `${caseText(s, c)}\n\n請在 ${acceptDeadline(c).format('M/D HH:mm')} 前受理。先按「受理」的人負責。${warranty}`, { caseId: c.id, urgent: i.urgent })
  return c
}

/** 同區域剛好只有一台名稱相符的設備時自動對應；不確定就留給處理的人選 */
function guessEquipment(s: State, c: RepairCase) {
  const item = norm(c.item)
  const hit = s.equipment.filter((e) => e.status !== '報廢' && e.site === c.site && e.locationId === c.locationId && (item.includes(norm(e.name)) || (item.length > 1 && norm(e.name).includes(item))))
  return hit.length === 1 ? hit[0].id : undefined
}
export function linkEquipment(s: State, u: User, now: Dayjs, id: string, equipmentId?: string) {
  const c = getCase(s, id); handler(u, c)
  const e = s.equipment.find((x) => x.id === equipmentId)
  if (equipmentId && e?.site !== c.site) fail('只能選同據點的設備')
  c.equipmentId = equipmentId; log(c, now, u.name, e ? `對應設備：${e.name}` : '取消對應設備')
}

function assignToMaintainer(s: State, c: RepairCase, now: Dayjs, why: string) {
  c.assigneeId = s.maintainerId; c.escalatedAt = now.toISOString(); c.acceptedAt ??= now.toISOString()
  c.status = '處理中'; c.followUp = undefined; c.assessedAt = undefined
  log(c, now, '系統', why)
  mail(s, now, [s.maintainerId], `案件轉入：${c.item}`, `${caseText(s, c)}\n\n${why}\n請在 ${day(assessDeadline(c))} 前填寫評估和預計維修日。`,
    { caseId: c.id, urgent: c.urgent, cc: siteOf(s, c.site).managerIds })
}

export function acceptCase(s: State, u: User, now: Dayjs, id: string) {
  const c = getCase(s, id); handler(u, c)
  if (c.status !== '待受理') fail(`已由${userName(s, c.assigneeId)}受理`)
  c.status = '處理中'; c.assigneeId = u.id; c.acceptedAt = now.toISOString()
  if (u.role === 'maintainer') c.escalatedAt = now.toISOString()
  log(c, now, u.name, '受理案件')
  mail(s, now, [...siteOf(s, c.site).managerIds.filter((m) => m !== u.id), c.reporterId], `已受理：${c.item}`, `${caseText(s, c)}\n\n由${u.name}負責處理。`, { caseId: c.id })
}

export function escalateCase(s: State, u: User, now: Dayjs, id: string, reason: string, tried: string) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  if (c.escalatedAt) fail('案件已經在維修專員手上')
  need(reason, '請填寫轉單原因'); need(tried, '請填寫已經試過的處理')
  assignToMaintainer(s, c, now, `${u.name}轉給維修專員。原因：${reason.trim()}；已試過：${tried.trim()}`)
}

export function assessCase(s: State, u: User, now: Dayjs, id: string, assessment: string, plannedDate: string, vendorId?: string) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  c.assessment = need(assessment, '請填寫評估結果'); c.plannedDate = need(plannedDate, '請選擇預計維修日')
  c.vendorId = vendorId; c.assessedAt = now.toISOString(); if (isDeferred(c)) c.status = '處理中'
  log(c, now, u.name, `評估：${c.assessment}；預計維修日 ${plannedDate}`)
  mail(s, now, [...siteOf(s, c.site).managerIds, c.reporterId].filter((x) => x !== u.id), `已排定維修：${c.item}`, `${caseText(s, c)}\n\n評估：${c.assessment}\n預計維修日：${plannedDate}`, { caseId: c.id })
}

export function setWaiting(s: State, u: User, now: Dayjs, id: string, status: WaitingStatus, followUp: string, note: string) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  need(followUp, '請選擇下次追蹤日')
  if (followUp < day(now)) fail('下次追蹤日不能早於今天')
  c.status = status; c.followUp = followUp
  log(c, now, u.name, `改為「${status}」，下次追蹤 ${followUp}${note?.trim() ? `。${note.trim()}` : ''}`)
}

export function resumeCase(s: State, u: User, now: Dayjs, id: string) {
  const c = getCase(s, id); handler(u, c)
  if (!isWaiting(c) && !isDeferred(c)) fail('只有等待中或暫緩的案件可以恢復處理')
  c.status = '處理中'; c.followUp = undefined
  log(c, now, u.name, '恢復處理')
}

// ---- 季別 ----
export function saveTerm(s: State, u: User, id: string | undefined, i: { name: string; start: string; end: string; offStart?: string; offEnd?: string }) {
  if (!seesAllSites(u)) fail('只有維修專員和上級主管可以設定季別')
  const name = need(i.name, '請填寫季別名稱'); need(i.start, '請選擇開始日'); need(i.end, '請選擇結束日')
  if (i.end <= i.start) fail('結束日必須晚於開始日')
  if (!i.offStart !== !i.offEnd) fail('季休的開始日和結束日要一起填，或都不填')
  if (i.offStart && i.offEnd && (i.offEnd < i.offStart || i.offStart < i.start || i.offEnd > i.end)) fail('季休日期必須在這一季的開始日和結束日之間')
  const others = s.terms.filter((t) => t.id !== id), hit = others.find((t) => t.start <= i.end && i.start <= t.end)
  if (others.some((t) => t.name === name)) fail(`已經有「${name}」了`)
  if (hit) fail(`日期和「${hit.name}」重疊`)
  const t: Term = { id: id ?? newId(s, 'T'), name, start: i.start, end: i.end, offStart: i.offStart || undefined, offEnd: i.offEnd || undefined }
  s.terms = [...others, t]
  for (const c of s.cases) if (isDeferred(c) && c.reviewTerm === t.id) c.reviewOn = reviewDay(t)
}
export function deleteTermDate(s: State, u: User, id: string) {
  if (!seesAllSites(u)) fail('只有維修專員和上級主管可以設定季別')
  if (s.cases.some((c) => isDeferred(c) && c.reviewTerm === id)) fail('還有暫緩案件要在這一季檢討，不能刪除')
  s.terms = s.terms.filter((t) => t.id !== id)
}

// ---- 暫緩與季末檢討 ----
export function deferCase(s: State, u: User, now: Dayjs, id: string, i: { reason: string; safe: boolean; estimate?: number }) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  if (c.urgent) fail('緊急案件不能暫緩')
  if (!i.safe) fail('請先確認不影響營運，也沒有安全疑慮')
  if (isDeferred(c)) fail('案件已經暫緩')
  c.deferReason = need(i.reason, '請填寫暫緩原因'); c.estimate = i.estimate ?? undefined; c.deferTimes = 0
  setReview(c, sortedTerms(s).find((t) => reviewDay(t) >= day(now)) ?? fail('還沒有設定下一季的日期，請維修專員到「設定」新增'))
  c.status = '暫緩'; c.followUp = undefined; c.plannedDate = undefined; c.assessedAt ??= now.toISOString()
  log(c, now, u.name, `暫緩，列入「${termName(s, c)}」季末檢討。原因：${c.deferReason}`)
  mail(s, now, [...siteOf(s, c.site).managerIds, c.reporterId].filter((x) => x !== u.id), `先暫緩：${c.item}`, `${caseText(s, c)}\n\n原因：${c.deferReason}\n這件不影響營運，「${termName(s, c)}」季末會一起檢討要不要修。如果情況變嚴重，請再報修一次。`, { caseId: c.id })
}
/** 這筆暫緩案件還趕得上的季休 */
export const reviewBreak = (s: State, now: Dayjs, c: RepairCase) => s.terms.find((t) => t.id === c.reviewTerm && !!t.offEnd && t.offEnd >= day(now))
export function reviewDeferred(s: State, u: User, now: Dayjs, id: string, decision: '這次季休處理' | '下一季處理' | '再放一季') {
  const c = getCase(s, id); handler(u, c); if (!isDeferred(c)) fail('這筆案件不在暫緩狀態')
  if (decision === '這次季休處理') {
    const t = reviewBreak(s, now, c) ?? fail('這一季沒有季休，或季休已經結束')
    c.status = '處理中'; c.plannedDate = t.offStart! < day(now) ? day(now) : t.offStart
    log(c, now, u.name, `季末檢討：決定在這次季休處理（${t.offStart}～${t.offEnd}）`)
    mail(s, now, [c.assigneeId, ...siteOf(s, c.site).managerIds, c.reporterId].filter((x) => x !== u.id), `季休會處理：${c.item}`, `${caseText(s, c)}\n\n預計在季休期間處理（${t.offStart}～${t.offEnd}）。`, { caseId: c.id })
    return
  }
  const next = sortedTerms(s).find((x) => reviewDay(x) > c.reviewOn! && reviewDay(x) >= day(now)) ?? fail('還沒有設定下一季的日期，請維修專員到「設定」新增')
  if (decision === '再放一季') { setReview(c, next); c.deferTimes = (c.deferTimes ?? 0) + 1; log(c, now, u.name, `季末檢討：再放一季，「${next.name}」季末再看`); return }
  c.status = '處理中'; c.plannedDate = next.end
  log(c, now, u.name, `季末檢討：決定在「${next.name}」處理，最晚 ${next.end}`)
  mail(s, now, [c.assigneeId, ...siteOf(s, c.site).managerIds, c.reporterId].filter((x) => x !== u.id), `下一季會處理：${c.item}`, `${caseText(s, c)}\n\n預計在「${next.name}」處理，最晚 ${next.end}。`, { caseId: c.id })
}
/** 某一季退件的報修，依據點和物品歸類，不列報修人 */
export function returnStats(s: State, u: User, term: Term, site?: SiteId) {
  const from = termFrom(s, term)
  const m = new Map<string, { site: SiteId; item: string; count: number; notes: string[]; ids: string[] }>()
  for (const c of s.cases) {
    if (c.status !== '已退件' || !canManageSite(u, c.site) || (site && c.site !== site)) continue
    const d = day(dayjs(c.closedAt)); if (d < from || d > term.end) continue
    const k = `${c.site}|${norm(c.item)}`, g = m.get(k) ?? { site: c.site, item: c.item, count: 0, notes: [], ids: [] }
    g.count++; g.ids.push(c.id); if (!g.notes.includes(c.resolution!)) g.notes.push(c.resolution!); m.set(k, g)
  }
  return [...m.values()].sort((a, b) => b.count - a.count)
}
/** 處理結果；沒有修就結案的，前面加上原因分類 */
export const outcome = (c: RepairCase) => [c.status === '已退件' ? '退件' : c.closeKind, c.resolution].filter(Boolean).join('：')

export function completeCase(s: State, u: User, now: Dayjs, id: string, i: { resolution: string; completedOn: string; category: string; used: UsedPart[]; photos: string[]; labor?: number; material?: number }) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  c.resolution = need(i.resolution, '請填寫處理方式'); c.completedOn = need(i.completedOn, '請選擇完成日'); c.category = need(i.category, '請選擇修繕類別')
  if (i.completedOn > day(now)) fail('完成日不能晚於今天，還沒修好請改用等待狀態')
  if (i.completedOn < day(dayjs(c.createdAt))) fail('完成日不能早於報修日')
  if (!i.photos?.length) fail('請附上修好後的照片')
  if (i.photos.length > LIMITS.maxPhotos) fail(`照片最多 ${LIMITS.maxPhotos} 張`)
  const labor = amount(i.labor, '請填寫工錢，沒有就填 0'), material = amount(i.material, '請填寫材料費，沒有就填 0')
  c.used.push(...i.used)
  c.labor = labor; c.material = material; c.afterPhotos.push(...i.photos); c.completedBy = u.id
  c.status = '待驗收'; c.completedAt = now.toISOString(); c.followUp = undefined
  log(c, now, u.name, `完成維修：${c.resolution}${i.used.length ? `（用料：${i.used.map((p) => partName(s, p.partId)).join('、')}）` : ''}`)
  const text = `${caseText(s, c)}\n\n處理方式：${c.resolution}\n${c.urgent ? '這是緊急案件，一定要有人驗收才會結案。' : `${LIMITS.verifyDays} 天內沒有人驗收會自動結案。`}`
  const reporter = isFixer(c.reporterId, c) ? undefined : c.reporterId, others = verifiers(s, c).filter((x) => x !== reporter)
  mail(s, now, [reporter], `請確認是否修好：${c.item}`, text, { caseId: c.id, urgent: c.urgent })
  mail(s, now, others, `待驗收：${c.item}`, text, { caseId: c.id, urgent: c.urgent })
}
/** 可以驗收的主管；據點沒有其他主管時由上級主管驗收 */
function verifiers(s: State, c: RepairCase) {
  const m = siteOf(s, c.site).managerIds.filter((x) => !isFixer(x, c))
  return m.length ? m : directors(s).filter((x) => !isFixer(x, c))
}
function close(c: RepairCase, now: Dayjs, by: string, text: string) { c.status = '已結案'; c.closedAt = now.toISOString(); c.verifiedBy = by; log(c, now, by, text) }
export function verifyCase(s: State, u: User, now: Dayjs, id: string) {
  const c = getCase(s, id)
  if (c.status !== '待驗收') fail('這筆案件不在待驗收狀態')
  if (!canVerify(u, c)) fail(isFixer(u.id, c) ? '修的人不能驗收自己的案件' : '只有報修人或主管可以驗收')
  close(c, now, u.name, '驗收通過，結案')
  c.reporterClosed = u.role === 'staff' || undefined
}
export function recheckCase(s: State, u: User, now: Dayjs, id: string) {
  const c = getCase(s, id)
  if (!canRecheck(u, c, now)) fail(isFixer(u.id, c) ? '修的人不能複查自己的案件' : `只有主管可以在結案後 ${LIMITS.reopenDays} 天內複查一次`)
  c.recheckedBy = u.name; c.recheckedAt = now.toISOString(); log(c, now, u.name, '主管複查，確認修好')
}
/** 免登入進度頁：只憑隨機碼，權限等同報修人 */
export const caseByToken = (s: State, token?: string) => token ? s.cases.find((c) => c.token === token) : undefined
export function answerByToken(s: State, now: Dayjs, token: string, fixed: boolean, note = '') {
  const c = caseByToken(s, token) ?? fail('找不到這筆案件')
  if (!fixed) { if (!canReject(c, now)) fail('這筆案件目前不能回報問題'); return reject(s, c, now, c.reporterName, note) }
  if (c.status !== '待驗收') fail('這筆案件不在待驗收狀態')
  if (isFixer(c.reporterId, c)) fail('修的人不能驗收自己的案件')
  close(c, now, c.reporterName, '報修人確認修好，結案')
  c.reporterClosed = (s.users.find((x) => x.id === c.reporterId)?.role ?? 'staff') === 'staff' || undefined
}

export function closeUnfixable(s: State, u: User, now: Dayjs, id: string, kind: CloseKind, reason: string) {
  const c = getCase(s, id); handler(u, c); accepted(c)
  if (!kind) fail('請選擇結案原因')
  c.closeKind = kind; c.resolution = need(reason, '請填寫說明'); c.status = '無法修復／不處理'; c.completedAt = now.toISOString(); c.closedAt = c.completedAt; c.followUp = undefined
  log(c, now, u.name, `結案，${outcome(c)}`)
  mail(s, now, [c.reporterId], `這次不修：${c.item}`, `${caseText(s, c)}\n\n原因：${kind}\n說明：${c.resolution}`, { caseId: c.id })
}
/** 退件：確認過沒有壞。待受理時就可以退，報修人 7 天內可以再反映 */
export function returnCase(s: State, u: User, now: Dayjs, id: string, reason: string) {
  const c = getCase(s, id); handler(u, c); opened(c)
  c.resolution = need(reason, '請填寫退件說明')
  if (c.status === '待受理') { c.assigneeId = u.id; c.acceptedAt = now.toISOString(); if (u.role === 'maintainer') c.escalatedAt = now.toISOString() }
  c.status = '已退件'; c.completedAt = now.toISOString(); c.closedAt = c.completedAt; c.followUp = undefined; c.plannedDate = undefined
  log(c, now, u.name, `退件，沒有壞：${c.resolution}`)
  mail(s, now, [c.reporterId], `退件，確認沒有壞：${c.item}`, `${caseText(s, c)}\n\n謝謝你回報。我們確認過沒有壞，不用修。\n說明：${c.resolution}\n如果還是覺得有問題，${LIMITS.reopenDays} 天內可以從進度頁再反映。`, { caseId: c.id })
}

export function reopenCase(s: State, u: User, now: Dayjs, id: string, reason: string) {
  const c = getCase(s, id)
  if (!canReopen(u, c, now)) fail(`只有報修人或主管可以在結案後 ${LIMITS.reopenDays} 天內重開`)
  reject(s, c, now, u.name, reason)
}
function reject(s: State, c: RepairCase, now: Dayjs, by: string, reason: string) {
  need(reason, '請說明還有什麼問題')
  if (c.status === '已退件') c.resolution = undefined
  c.status = '處理中'; c.completedAt = undefined; c.completedOn = undefined; c.plannedDate = undefined; c.assessedAt = undefined
  c.completedBy = undefined; c.closedAt = undefined; c.verifiedBy = undefined; c.autoClosed = undefined
  c.reporterClosed = undefined; c.recheckedBy = undefined; c.recheckedAt = undefined
  if (c.escalatedAt) c.escalatedAt = now.toISOString()
  log(c, now, by, `還有問題，退回處理：${reason.trim()}`)
  mail(s, now, [c.assigneeId ?? s.maintainerId], `案件重開：${c.item}`, `${caseText(s, c)}\n\n原因：${reason.trim()}`, { caseId: c.id, urgent: c.urgent })
}

export function reassignCase(s: State, u: User, now: Dayjs, id: string, toId: string) {
  const c = getCase(s, id); opened(c)
  if (!seesAllSites(u)) fail('只有維修專員和上級主管可以改派')
  const to = s.users.find((x) => x.id === toId) ?? fail('找不到這位人員')
  if (!(to.role === 'maintainer' || (to.role === 'siteManager' && to.site === c.site))) fail('只能派給維修專員或該據點的現場主管')
  c.assigneeId = to.id; c.fixer = undefined; c.acceptedAt ??= now.toISOString()
  if (c.status === '待受理') c.status = '處理中'
  if (to.role === 'maintainer') c.escalatedAt ??= now.toISOString()
  else c.escalatedAt = undefined
  log(c, now, u.name, `改派給${to.name}`)
  mail(s, now, [to.id], `案件派給你：${c.item}`, caseText(s, c), { caseId: c.id, urgent: c.urgent })
}

export function commentCase(s: State, u: User, now: Dayjs, id: string, text: string) {
  const c = getCase(s, id)
  if (!canSeeSite(u, c.site)) fail('看不到這筆案件')
  log(c, now, u.name, `留言：${need(text, '請輸入留言')}`)
}

// ---- 維修單上方的進度條 ----
/** done 完成、now 目前這一關、wait 還沒到、skip 沒有經過、stop 在這裡結束（退件或不修） */
export interface CaseStep { key: string; title: string; state: 'done' | 'now' | 'wait' | 'skip' | 'stop'; who?: string; when?: string }
/** 只從案件既有的紀錄推算，不另外存資料。專員評估、採購簽核有經過才會出現 */
export function caseSteps(s: State, c: RepairCase): CaseStep[] {
  const md = (d?: string) => d ? dayjs(d).format('M/D') : undefined, last = (f: (t: string) => boolean) => c.events.filter((e) => f(e.text)).at(-1)
  const ended = c.status === '已退件' || c.status === '無法修復／不處理', fixed = c.status === '待驗收' || c.status === '已結案', waiting = c.status === '待受理'
  // 逾時自動轉單也會記受理時間，所以看是誰按了受理；沒按受理就直接退件或改派的，算那個人處理
  const taker = (last((t) => t === '受理案件') ?? last((t) => /^(退件，|改派給)/.test(t)))?.by, byFixer = s.users.find((u) => u.name === taker)?.role === 'maintainer'
  const out: CaseStep[] = [{ key: 'report', title: '報修', state: 'done', who: c.reporterName, when: md(c.createdAt) }]
  out.push(waiting ? { key: 'accept', title: '主管受理', state: 'now', who: '等現場主管', when: `${acceptDeadline(c).format('M/D HH:mm')} 前` }
    : taker ? { key: 'accept', title: byFixer ? '專員受理' : '主管受理', state: 'done', who: taker, when: md(c.acceptedAt) }
      : { key: 'accept', title: '主管受理', state: 'skip', who: c.sheet ? NO_RECORD : siteOf(s, c.site).managerIds.length ? '沒人受理，自動轉專員' : '沒有主管，直接派專員' })
  const assessing = needsAssessment(c)
  if (c.escalatedAt && !(ended && !c.assessedAt)) out.push(assessing ? { key: 'assess', title: '專員評估', state: 'now', who: `等${userName(s, c.assigneeId)}`, when: `${md(assessDeadline(c).toISOString())} 前` }
    : c.assessedAt ? { key: 'assess', title: '專員評估', state: 'done', who: last((t) => t.startsWith('評估：'))?.by ?? userName(s, c.assigneeId), when: md(c.assessedAt) } : { key: 'assess', title: '專員評估', state: 'skip', who: '沒有填評估' })
  const buys = s.purchases.filter((p) => p.caseId === c.id && p.kind === '採購單'), pending = buys.find((p) => p.status === '待開單' || p.status === '簽核中')
  const approved = buys.flatMap((p) => p.events.filter((e) => e.text === '簽核通過').map((e) => e.at)).sort().at(-1), passed = buys.some((p) => p.status === '待到貨' || p.status === '已到貨')
  const buying = !!pending && !assessing && !fixed && !ended
  if (buys.length) out.push(pending ? { key: 'buy', title: '採購簽核', state: buying ? 'now' : assessing ? 'wait' : 'skip', who: buying || assessing ? (pending.status === '待開單' ? '等開採購單' : '等簽核結果') : '沒有等到簽核', when: pending.status === '簽核中' ? pending.meNo : undefined }
    : passed ? { key: 'buy', title: '採購簽核', state: 'done', who: '已核准', when: md(approved) } : { key: 'buy', title: '採購簽核', state: 'skip', who: '採購被退回' })
  if (ended) return [...out, { key: 'end', title: c.status === '已退件' ? '退件' : '不修，結案', state: 'stop', who: c.events.filter((e) => /^(退件|結案)，/.test(e.text)).at(-1)?.by ?? c.fixer, when: md(c.closedAt) }]
  const active = !waiting && !assessing && !buying && !fixed
  out.push(fixed ? { key: 'fix', title: '維修', state: 'done', who: c.completedBy ? userName(s, c.completedBy) : c.fixer, when: md(c.completedOn) }
    : active ? { key: 'fix', title: isDeferred(c) ? '暫緩' : '維修中', state: 'now', who: isDeferred(c) ? `${termName(s, c)}季末檢討` : isWaiting(c) ? c.status : ownerName(s, c), when: isWaiting(c) ? c.followUp && `${md(c.followUp)} 追蹤` : isDeferred(c) ? undefined : c.plannedDate && `預計 ${md(c.plannedDate)}` } : { key: 'fix', title: '維修', state: 'wait' })
  const closed = c.status === '已結案'
  out.push(closed ? { key: 'verify', title: '驗收', state: c.autoClosed || !c.verifiedBy ? 'skip' : 'done', who: c.autoClosed ? '逾期沒人驗收' : c.verifiedBy ?? NO_RECORD, when: c.autoClosed ? undefined : md(c.closedAt) }
    : fixed ? { key: 'verify', title: '驗收', state: 'now', who: '等報修人或主管', when: c.urgent ? undefined : `${dayjs(c.completedAt).add(LIMITS.verifyDays, 'day').format('M/D')} 前` } : { key: 'verify', title: '驗收', state: 'wait' })
  out.push(closed ? { key: 'end', title: '結案', state: 'done', who: c.autoClosed ? '系統自動結案' : undefined, when: md(c.closedAt) } : { key: 'end', title: '結案', state: 'wait' })
  return out
}

/** 免登入進度頁用的進度條：處理的人只寫職稱，不帶姓名和採購單號 */
export function publicSteps(s: State, c: RepairCase): CaseStep[] {
  const JOB: Record<string, string> = { siteManager: '現場主管', maintainer: '維修專員', director: '上級主管' }
  const job = (name?: string) => name && (JOB[s.users.find((u) => u.name === name)?.role ?? ''] ?? '負責人'), owner = job(userName(s, c.assigneeId))
  return caseSteps(s, c).map((x) => {
    if (x.key === 'buy') return x.state === 'now' ? { ...x, when: undefined } : x
    if (x.key === 'verify' && x.state === 'now') return { ...x, who: isFixer(c.reporterId, c) ? '等主管確認' : '等你確認' }
    if (x.key === 'verify' && x.state === 'done') return { ...x, who: x.who === c.reporterName ? x.who : job(x.who) }
    if (x.key === 'assess' && x.state === 'now') return { ...x, who: `等${owner}` }
    if (x.key === 'fix' && x.state === 'now') return isWaiting(c) || isDeferred(c) ? x : { ...x, who: owner }
    if (x.state === 'stop' || (x.state === 'done' && ['accept', 'assess', 'fix'].includes(x.key))) return { ...x, who: job(x.who) }
    return x
  })
}

// ---- 設備的標準值、季節設定與 SOP ----
export const seasonOf = (now: Dayjs): Season => (now.month() >= 4 && now.month() <= 9 ? '夏令' : '冬令')
export function getEquipment(s: State, u: User, id: string) {
  const e = s.equipment.find((x) => x.id === id) ?? fail('找不到這台設備')
  if (!canManageSite(u, e.site)) fail('你沒有編輯這個據點設備的權限')
  return e
}
export function saveValues(s: State, u: User, now: Dayjs, id: string, standards: Standard[], settings: SeasonSetting[]) {
  const e = getEquipment(s, u, id)
  for (const x of standards) { need(x.item, '請填寫標準值的項目'); need(x.range, `請填寫「${x.item}」的標準值`) }
  for (const x of settings) { need(x.item, '請填寫季節設定的項目'); if (!x.summer?.trim() && !x.winter?.trim()) fail(`「${x.item}」的夏令或冬令至少要填一個`) }
  const before = snap(e)
  e.standards = standards.map((x) => ({ item: x.item.trim(), range: x.range.trim() }))
  e.settings = settings.map((x) => ({ item: x.item.trim(), summer: x.summer?.trim() ?? '', winter: x.winter?.trim() ?? '' }))
  recordChange(s, u, now, 'equipment', e, e.name, e.site, '修改設定值', before)
}
export function saveSop(s: State, u: User, now: Dayjs, equipmentId: string, i: { id?: string; title: string; steps: string; caution?: string; photos?: string[] }) {
  const e = getEquipment(s, u, equipmentId)
  const steps = i.steps.split('\n').map((x) => x.trim().replace(/^\d+[.、．)]\s*/, '')).filter(Boolean)
  if (!steps.length) fail('請至少填寫一個步驟')
  const row: Sop = { id: i.id ?? newId(s, 'sop'), title: need(i.title, '請填寫 SOP 名稱'), steps, caution: i.caution?.trim() ?? '', photos: i.photos ?? [], updatedAt: now.toISOString(), updatedBy: u.name }
  const before = snap(e), k = e.sops.findIndex((x) => x.id === i.id)
  if (k >= 0) e.sops[k] = row; else e.sops.push(row)
  recordChange(s, u, now, 'equipment', e, e.name, e.site, `${k >= 0 ? '修改' : '新增'} SOP「${row.title}」`, before)
}
export function deleteSop(s: State, u: User, now: Dayjs, equipmentId: string, id: string) {
  const e = getEquipment(s, u, equipmentId), before = snap(e), title = e.sops.find((x) => x.id === id)?.title
  e.sops = e.sops.filter((x) => x.id !== id)
  recordChange(s, u, now, 'equipment', e, e.name, e.site, `刪除 SOP「${title}」`, before)
}

// ---- 耗材規格 ----
export const partName = (s: State, id: string) => s.parts.find((p) => p.id === id)?.name ?? '未知耗材'
export type Place = Omit<LocationSpec, 'id' | 'kind' | 'partId'> & { id?: string }
/** 一次儲存耗材和它用在哪裡；其他據點的位置不會被動到 */
export function savePart(s: State, u: User, now: Dayjs, id: string | undefined, i: { name: string; spec: string; buyFrom: string }, places: Place[]) {
  if (u.role === 'staff') fail('你沒有編輯耗材規格的權限')
  const name = need(i.name, '請填寫耗材名稱')
  for (const p of places) { if (!p.site || !p.locationIds?.length) fail('請選擇據點和區域'); if (!canManageSite(u, p.site)) fail('你沒有編輯這個據點資料的權限') }
  const old = s.parts.find((x) => x.id === id), values = { name, spec: i.spec.trim(), buyFrom: i.buyFrom.trim(), unit: old?.unit ?? '個' }
  if (!old && s.parts.some((x) => x.name === name)) fail(`已經有「${name}」了，請直接編輯那一筆`)
  saveRow<Part>(s, u, now, 'parts', 'part', id, name, undefined, values)
  const partId = id ?? s.parts.at(-1)!.id
  for (const x of s.specs.filter((x) => x.partId === partId && canManageSite(u, x.site) && !places.some((p) => p.id === x.id))) {
    s.specs = s.specs.filter((y) => y !== x); recordChange(s, u, now, 'specs', x, `${name}（${placesOf(s, x)}）`, x.site, '移除')
  }
  for (const p of places) {
    const row = { site: p.site, locationIds: p.locationIds, place: p.place?.trim() ?? '', spec: p.spec?.trim() ?? '', verified: !!p.verified, partId, kind: s.specs.find((x) => x.id === p.id)?.kind ?? name }
    saveRow<LocationSpec>(s, u, now, 'specs', 'sp', p.id, name, p.site, row)
  }
}
export const placesOf = (s: State, x: { locationIds: string[]; place: string }) => [x.locationIds.map((l) => locName(s, l)).join('、'), x.place].filter(Boolean).join('／')

// ---- 請購／核銷：簽核在 Me 進行，這裡只整理內容與記錄單號 ----
export interface NewPurchase { kind: PurchaseKind; site: SiteId; caseId?: string; lines: PurchaseLine[]; vendor: string; reason: string; invoice?: string; followUp?: string }
export function createPurchase(s: State, u: User, now: Dayjs, i: NewPurchase): Purchase {
  if (!canManageSite(u, i.site)) fail('只有現場主管和維修專員可以請購或核銷')
  if (!i.lines.length) fail('請至少填一個品項')
  for (const l of i.lines) { need(l.name, '請填寫品名'); if (!Number.isInteger(l.qty) || l.qty <= 0) fail('數量必須是大於 0 的整數'); if (!(l.price >= 0)) fail('請填寫單價') }
  need(i.reason, '請填寫用途')
  if (i.kind === '核銷單' && !i.invoice) fail('核銷必須附上發票照片')
  if (i.caseId) {
    const c = getCase(s, i.caseId); if (c.site !== i.site) fail('據點和案件不一致')
    if (i.kind === '採購單') setWaiting(s, u, now, c.id, '採購簽核中', i.followUp ?? '', '')
    else if (!canHandle(u, c)) fail('案件已轉給維修專員，請由維修專員核銷')
  }
  const { followUp: _f, ...rest } = i
  const p: Purchase = { ...rest, id: newId(s, i.kind === '採購單' ? 'P' : 'E'), status: i.kind === '採購單' ? '待開單' : '待核銷', createdBy: u.id, createdAt: now.toISOString(), events: [] }
  s.purchases.unshift(p)
  log(p, now, u.name, `建立${i.kind}內容`)
  if (p.caseId) log(getCase(s, p.caseId), now, u.name, `建立${i.kind} ${p.id}`)
  return p
}
const getPurchase = (s: State, u: User, id: string) => {
  const p = s.purchases.find((x) => x.id === id) ?? fail('找不到這張單')
  if (!canManageSite(u, p.site)) fail('你沒有處理這張單的權限')
  return p
}
export function setPurchaseNo(s: State, u: User, now: Dayjs, id: string, no: string) {
  const p = getPurchase(s, u, id)
  if (p.status !== '待開單' && p.status !== '待核銷') fail('這張單已經填過單號')
  p.meNo = need(no, '請填寫單號'); p.status = p.kind === '採購單' ? '簽核中' : '已核銷'
  log(p, now, u.name, `填入單號 ${p.meNo}`)
}
export function decidePurchase(s: State, u: User, now: Dayjs, id: string, approved: boolean, followUp: string, reason = '') {
  const p = getPurchase(s, u, id)
  if (p.status !== '簽核中') fail('只有簽核中的採購單可以登錄結果')
  if (!approved) need(reason, '請填寫退回原因')
  p.status = approved ? '待到貨' : '已退回'
  log(p, now, u.name, approved ? '簽核通過' : `簽核退回：${reason.trim()}`)
  const c = p.caseId ? getCase(s, p.caseId) : undefined
  if (approved) { if (c && c.status === '採購簽核中') { need(followUp, '請填寫預計到貨日'); c.status = '待料'; c.followUp = followUp; log(c, now, '系統', `採購 ${p.id} 已核准，預計 ${followUp} 到貨`) } }
  else {
    if (c) backToWork(s, c, now, `採購 ${p.id} 被退回：${reason.trim()}`)
    mail(s, now, [s.maintainerId, p.createdBy], `採購被退回：${p.lines[0].name}`, `單號：${p.meNo}\n原因：${reason.trim()}`, { caseId: p.caseId })
  }
}
export function receivePurchase(s: State, u: User, now: Dayjs, id: string) {
  const p = getPurchase(s, u, id)
  if (p.status !== '待到貨') fail('只有待到貨的採購單可以登錄到貨')
  p.status = '已到貨'; log(p, now, u.name, '登錄到貨')
  if (p.caseId) backToWork(s, getCase(s, p.caseId), now, `採購 ${p.id} 已到貨`)
}
/** 同一案件可能有多張採購單，全部有結果才回到處理中 */
function backToWork(s: State, c: RepairCase, now: Dayjs, text: string) {
  log(c, now, '系統', text)
  const pending = s.purchases.some((p) => p.caseId === c.id && ['待開單', '簽核中', '待到貨'].includes(p.status))
  if (pending || (c.status !== '採購簽核中' && c.status !== '待料')) return
  c.status = '處理中'; c.followUp = undefined
  if (c.assigneeId) mail(s, now, [c.assigneeId], `可以繼續處理：${c.item}`, `${caseText(s, c)}\n\n${text}`, { caseId: c.id })
}
export const purchaseTotal = (p: { lines: PurchaseLine[] }) => p.lines.reduce((n, l) => n + l.qty * l.price, 0)
export const purchaseText = (s: State, p: Purchase) => [
  `【${p.kind}】`, `公司：${siteOf(s, p.site).company || '（請填入公司全名）'}`, `據點：${siteOf(s, p.site).name}`, `廠商：${p.vendor || '未指定'}`, `用途：${p.reason}`,
  ...(p.caseId ? [`維修單號：${p.caseId}`] : []), '品項：',
  ...p.lines.map((l, i) => `${i + 1}. ${l.name}${l.spec ? `（${l.spec}）` : ''} × ${l.qty}，單價 ${l.price}，小計 ${l.qty * l.price}`), `合計：${purchaseTotal(p)} 元`,
].join('\n')

// ---- 定期保養與合約 ----
export function completeTask(s: State, u: User, now: Dayjs, id: string, doneOn: string, note: string, file?: Attachment, result?: TestResult) {
  const t = s.tasks.find((x) => x.id === id) ?? fail('找不到這個保養項目')
  if (!canManageSite(u, t.site)) fail('你沒有登錄這個據點保養的權限')
  need(doneOn, '請選擇完成日'); if (doneOn > day(now)) fail('完成日不能晚於今天')
  if (!file) return fail('請附上報告或照片')
  if (t.recheck && !result) fail('請選擇合格或不合格')
  if (result === '不合格') need(note, '請寫明哪一台、哪一項不合格')
  t.logs.unshift({ doneOn, by: u.name, note, file, ...(result && { result }) })
  if (result === '不合格' && t.recheck) openRedo(s, now, t, note)
  t.visitOn = undefined
  // 維持原本的週期；提前或延後完成都不會讓日期越推越偏
  const weekly = t.unit === '週', first = weekly ? dayjs(t.nextDue) : dayjs(t.nextDue).startOf('month'), limit = weekly ? doneOn : `${doneOn.slice(0, 7)}-00`
  let next = first, k = 0
  do { k++; next = first.add(t.everyMonths * k, weekly ? 'week' : 'month') } while (day(next) <= limit)
  t.nextDue = day(next)
}
const owners = (s: State, site: SiteId) => [...siteOf(s, site).managerIds, s.maintainerId]
const redoText = (s: State, t: MaintTask) => `據點：${siteOf(s, t.site).name}\n不合格的內容：${t.redo!.note}\n登錄日：${t.redo!.at}`
/** 不合格：立刻通知，之後由 runRules 每週提醒到複驗合格 */
function openRedo(s: State, now: Dayjs, t: MaintTask, note: string) {
  t.redo = { at: day(now), note: note.trim() }
  mail(s, now, owners(s, t.site), `不合格，請安排複驗：${t.title}`, `${redoText(s, t)}\n\n複驗合格前，建議先停用不合格的設備。\n請和廠商約複驗，並到「定期保養」填上複驗日期。`)
}
const getRedo = (s: State, u: User, id: string) => {
  const t = s.tasks.find((x) => x.id === id) ?? fail('找不到這個保養項目')
  if (!canManageSite(u, t.site)) fail('你沒有登錄這個據點保養的權限')
  if (!t.redo) fail('這個項目沒有等待中的複驗')
  return t as MaintTask & { redo: NonNullable<MaintTask['redo']> }
}
export function setRedoOn(s: State, u: User, now: Dayjs, id: string, on?: string) {
  const t = getRedo(s, u, id), before = snap(t); t.redo.on = on || undefined
  recordChange(s, u, now, 'tasks', t, t.title, t.site, on ? '填複驗日期' : '清除複驗日期', before)
}
/** 登錄複驗結果。複驗是另外加驗的，不影響原本排好的下一次 */
export function completeRedo(s: State, u: User, now: Dayjs, id: string, doneOn: string, result: TestResult | undefined, note: string, file?: Attachment) {
  const t = getRedo(s, u, id)
  need(doneOn, '請選擇複驗日'); if (doneOn > day(now)) fail('複驗日不能晚於今天')
  if (!file) return fail('請附上報告或照片')
  if (!result) return fail('請選擇合格或不合格')
  if (result === '不合格') need(note, '請寫明哪一台、哪一項不合格')
  t.logs.unshift({ doneOn, by: u.name, note, file, result, redo: true })
  t.redo = undefined as never
  if (result === '不合格') openRedo(s, now, t, note)
}
export function redoState(t: MaintTask, now: Dayjs): { tone: 'ok' | 'warn' | 'err'; text: string } {
  const on = t.redo?.on; return !on ? { tone: 'err', text: '不合格，請安排複驗' } : on > day(now) ? { tone: 'warn', text: '不合格，已約複驗' } : { tone: 'err', text: '請登錄複驗結果' }
}
/** 補登以前的檢驗報告：只留紀錄，不排下一次、不寄通知 */
export function addPastReport(s: State, u: User, now: Dayjs, id: string, doneOn: string, result: TestResult | undefined, note: string, file?: Attachment) {
  const t = s.tasks.find((x) => x.id === id) ?? fail('找不到這個檢驗項目')
  if (!canManageSite(u, t.site)) fail('你沒有登錄這個據點報告的權限')
  need(doneOn, '請選擇採樣日'); if (doneOn > day(now)) fail('採樣日不能晚於今天')
  if (!file) return fail('請附上報告')
  if (t.recheck && !result) fail('請選擇合格或不合格')
  if (result === '不合格') need(note, '請寫明哪一台、哪一項不合格')
  t.logs.push({ doneOn, by: u.name, note, file, past: true, ...(result && { result }) }); t.logs.sort((a, b) => b.doneOn.localeCompare(a.doneOn))
}
/** 這份報告是哪一次的：到了既定月份就是這一次，還在等複驗就是複驗，其餘當作補登 */
export const guessReport = (t: MaintTask, doneOn: string): 'next' | 'redo' | 'past' => (isWeekly(t) ? doneOn >= t.nextDue : doneOn.slice(0, 7) >= t.nextDue.slice(0, 7)) ? 'next' : t.redo && doneOn >= t.redo.at ? 'redo' : 'past'
export function saveInspection(s: State, u: User, now: Dayjs, id: string | undefined, v: Omit<Inspection, 'id' | 'by'>) {
  const old = s.inspections.find((x) => x.id === id), title = need(v.title, '請填寫檢驗名稱')
  need(v.site, '請選擇據點'); need(v.doneOn, '請選擇採樣日'); if (v.doneOn > day(now)) fail('採樣日不能晚於今天')
  if (!v.file) fail('請附上報告')
  if (v.result === '不合格') need(v.note, '請寫明哪一台、哪一項不合格')
  saveRow<Inspection>(s, u, now, 'inspections', 'i', id, title, v.site, { ...v, title, note: v.note?.trim() ?? '', by: old?.by ?? u.name })
}
export type ReportRow = Omit<MaintLog, 'file'> & { id: string; site: SiteId; title: string; file: Attachment; own?: Inspection }
/** 所有檢驗報告：定期檢驗登錄的加上另外建立的，新的在前 */
export const allReports = (s: State): ReportRow[] => [
  ...s.tasks.filter(isTest).flatMap((t) => t.logs.map((l, i) => ({ ...l, id: `${t.id}-${i}`, site: t.site, title: t.title }))),
  ...s.inspections.map((x) => ({ ...x, own: x })),
].sort((a, b) => b.doneOn.localeCompare(a.doneOn))

// ---- 報價單 ----
export const canSeeQuote = (u: User, q: Quote) => q.sites.some((x) => canManageSite(u, x))
export const canEditQuote = (u: User, q: Quote) => q.sites.every((x) => canManageSite(u, x))
export function saveQuote(s: State, u: User, now: Dayjs, id: string | undefined, v: Omit<Quote, 'id'>) {
  const old = s.quotes.find((x) => x.id === id), title = need(v.title, '請填寫報價內容')
  if (!v.sites?.length) fail('請選擇據點')
  if (!canEditQuote(u, v as Quote) || (old && !canEditQuote(u, old))) fail('你沒有編輯這份報價單的權限')
  need(v.vendorId, '請選擇廠商'); need(v.quotedOn, '請選擇報價日')
  if (v.validUntil && v.validUntil < v.quotedOn) fail('有效期限不能早於報價日')
  if (v.amount != null && v.amount < 0) fail('金額不能是負數')
  if (v.status === '已簽回') { need(v.signedOn, '請選擇簽回日'); if (v.signedOn! > day(now)) fail('簽回日不能晚於今天') }
  if (v.caseId && !v.sites.includes(getCase(s, v.caseId).site)) fail('維修單和報價單的據點不同')
  saveRow<Quote>(s, u, now, 'quotes', 'q', id, title, undefined, { ...v, title, note: v.note?.trim() ?? '', signedOn: v.status === '已簽回' ? v.signedOn : undefined })
}

// ---- 廠商 ----
export function saveVendor(s: State, u: User, now: Dayjs, id: string | undefined, v: Omit<Vendor, 'id'>) {
  const contacts = (v.contacts ?? []).filter((c) => c?.value?.trim()).map((c): VendorContact => ({ kind: c.kind, value: c.value.trim(), ...(c.who?.trim() && { who: c.who.trim() }) }))
  for (const c of contacts) { const e = contactError(c); if (e) fail(e) }
  const name = need(v.name, '請填寫廠商名稱')
  saveRow<Vendor>(s, u, now, 'vendors', 'v', id, name, undefined, { name, trade: need(v.trade, '請填寫類別'), contacts, note: v.note?.trim() ?? '' })
}
const PHONES = ['電話', '手機', '傳真']
export function contactError(c: Partial<VendorContact>): string | undefined {
  const v = c.value?.trim(); if (!v) return
  if (!c.kind) return '請選擇聯絡方式'
  if (c.kind === 'E-mail' && !/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(v)) return 'E-mail 格式不正確，例如 name@example.com'
  if (PHONES.includes(c.kind) && v.replace(/\D/g, '').length < 6) return `${c.kind}號碼不完整`
}
/** 可以直接點的聯絡方式：撥電話、寫信，或開啟 Line 官方網址 */
export function contactHref(c: VendorContact): string | undefined {
  if (c.kind === 'E-mail') return `mailto:${c.value}`
  if (c.kind === '電話' || c.kind === '手機') return `tel:${c.value.split(/#|轉|分機|ext/i)[0].replace(/[^\d+]/g, '')}`
  if (c.kind === 'Line' && /^https:\/\/(line\.me|lin\.ee)\//.test(c.value)) return c.value
}

/** 填上和廠商約好的施作日期；填了就不再提醒，清空則恢復提醒 */
export function setVisit(s: State, u: User, now: Dayjs, id: string, on?: string) {
  const t = s.tasks.find((x) => x.id === id) ?? fail('找不到這個保養項目')
  if (!canManageSite(u, t.site)) fail('你沒有修改這個據點保養的權限')
  const before = snap(t); t.visitOn = on || undefined
  recordChange(s, u, now, 'tasks', t, t.title, t.site, on ? '填施作日期' : '清除施作日期', before)
}
/** 大品項 */
export const taskGroup = (t: MaintTask) => t.group || t.title
export const isWeekly = (t: MaintTask) => t.unit === '週'
/** 會拿到檢驗報告的項目 */
export const isTest = (t: MaintTask) => taskGroup(t) === '水質檢測' || !!t.recheck
/** 採樣日已到、報告還沒登錄 */
export const waitingReport = (t: MaintTask, now: Dayjs) => isTest(t) && !isWeekly(t) && !!t.visitOn && t.visitOn <= day(now)
/** 期限：有施作日期就看那天，沒有就是既定月份的最後一天 */
export const taskDue = (t: MaintTask) => isWeekly(t) ? t.nextDue : t.visitOn ?? day(dayjs(t.nextDue).endOf('month'))
/** 要不要列到總覽：每週的提前 2 天；每月的從當月開始，已約好的提前 3 天 */
export const taskSoon = (t: MaintTask, now: Dayjs) => isWeekly(t) || t.visitOn ? dayjs(taskDue(t)).diff(dayjs(day(now)), 'day') <= (isWeekly(t) ? LIMITS.weeklyLeadDays : 3) : t.nextDue.slice(0, 7) <= day(now).slice(0, 7)
export function taskState(t: MaintTask, now: Dayjs): { tone: 'ok' | 'warn' | 'err' | 'off' | 'info'; text: string } {
  const today = day(now), m = t.nextDue.slice(0, 7)
  if (waitingReport(t, now)) return { tone: 'info', text: '已採樣，等報告' }
  if (t.visitOn) return t.visitOn > today ? { tone: 'ok', text: '已約好' } : { tone: 'warn', text: '請登錄完成' }
  return m > today.slice(0, 7) ? { tone: 'off', text: '月份未到' } : m === today.slice(0, 7) ? { tone: 'info', text: '本月要做' } : { tone: 'err', text: '請填施作日期' }
}
/** 這項保養要做的設備，不含停用或報廢的 */
export const taskEqs = (s: State, t: MaintTask) => s.equipment.filter((e) => t.equipmentIds?.includes(e.id) && e.status === '使用中')
/** 停用或報廢的設備不再提醒保養 */
export const taskActive = (s: State, t: MaintTask) => !t.equipmentIds?.length || taskEqs(s, t).length > 0

// ---- 正逆洗排程 ----
export const WASH_SITES: SiteId[] = ['A01', 'A02']
/** 北屯三桶每週洗兩桶、三週一輪，每季第 1 週重新從 A、B 開始；西屯每週都洗 A、B */
export const washTanks = (site: SiteId, no: number) => site === 'A02' ? [['A', 'B'], ['B', 'C'], ['A', 'C']][(no - 1) % 3] : ['A', 'B']
export const mondayOf = (d: Dayjs) => d.subtract((d.day() + 6) % 7, 'day').format('YYYY-MM-DD')
export const washEnd = (w: WashWeek) => day(dayjs(w.start).add(6, 'day'))
/** 週二到週五都在季休裡的週，不排正逆洗 */
export function offWeeks(t: Term) {
  const out: string[] = []; if (!t.offStart || !t.offEnd) return out
  for (let d = dayjs(mondayOf(dayjs(t.offStart))); day(d) <= t.offEnd; d = d.add(7, 'day')) if (day(d.add(1, 'day')) >= t.offStart && day(d.add(4, 'day')) <= t.offEnd) out.push(day(d))
  return out
}
/** 剛過完、還沒有紀錄的那一週；更早的不再追，避免一次寄很多封 */
export const washMissed = (w: WashWeek, now: Dayjs) => { const n = dayjs(day(now)).diff(dayjs(washEnd(w)), 'day'); return !w.done && n > 0 && n <= 7 }
/** 從第一週往後數，跳過沒上課的週，直到排滿 16 週 */
export function termWeeks(first: string, off: string[]) {
  const out: string[] = []
  for (let d = dayjs(mondayOf(dayjs(first))), i = 0; out.length < LIMITS.termWeeks && i < 60; i++, d = d.add(7, 'day')) if (!off.includes(day(d))) out.push(day(d))
  return out
}
export function createTerm(s: State, u: User, site: SiteId, term: string, first: string, off: string[]) {
  if (!canManageSite(u, site)) fail('你沒有排定這個據點正逆洗的權限')
  if (!WASH_SITES.includes(site)) fail('這個據點沒有過濾桶')
  const name = need(term, '請填寫季別名稱'), starts = termWeeks(need(first, '請選擇第一週'), off)
  if (starts.length < LIMITS.termWeeks) fail(`上課週不足 ${LIMITS.termWeeks} 週`)
  if (s.washes.some((w) => w.site === site && w.term === name)) fail(`已經有「${name}」了`)
  const hit = s.washes.find((w) => w.site === site && starts.includes(w.start)); if (hit) fail(`${hit.start} 這週已經排在「${hit.term}」`)
  starts.forEach((start, i) => s.washes.push({ id: newId(s, 'w'), site, term: name, no: i + 1, start, tanks: washTanks(site, i + 1) }))
}
const getWash = (s: State, id: string) => s.washes.find((w) => w.id === id) ?? fail('找不到這一週')
export function editWash(s: State, u: User, id: string, start: string, tanks: string[]) {
  const w = getWash(s, id); if (!canManageSite(u, w.site)) fail('你沒有修改這個據點正逆洗的權限')
  if (w.done) fail('已完成的週次不能修改')
  if (!tanks?.length) fail('請至少選一桶')
  const m = mondayOf(dayjs(need(start, '請選擇日期')))
  if (s.washes.some((x) => x !== w && x.site === w.site && x.start === m)) fail('這週已經有排程')
  w.start = m; w.tanks = [...tanks].sort()
}
export function deleteTerm(s: State, u: User, site: SiteId, term: string) {
  if (!canManageSite(u, site)) fail('你沒有修改這個據點正逆洗的權限')
  if (s.washes.some((w) => w.site === site && w.term === term && w.done)) fail('這一季已經有完成紀錄，不能刪除')
  s.washes = s.washes.filter((w) => w.site !== site || w.term !== term)
}
/** 北屯正逆洗後依 pH 決定檸檬酸用量 */
export const acidAdvice = (ph: number) => ph <= 7.2 ? 'pH 在 7.2 以下，這週不加酸。' : ph < 7.6 ? 'pH 在 7.2～7.6 之間，由老師判斷減量或不加。' : 'pH 在 7.6 以上，加 1000～1500 g。'
export function completeWash(s: State, u: User, now: Dayjs, id: string, i: { on: string; ph?: number; acid?: number; note?: string }) {
  const w = getWash(s, id); if (!canSeeSite(u, w.site)) fail('只能登錄自己據點的正逆洗')
  if (w.done) fail('這週已經登錄過了')
  need(i.on, '請選擇完成日'); if (i.on > day(now)) fail('完成日不能晚於今天'); if (i.on < w.start) fail('完成日不能早於這一週')
  if (w.site === 'A02' && i.ph == null) fail('請填寫加酸前的 pH')
  if (i.ph != null && i.ph <= 7.2 && (i.acid ?? 0) > 0) fail('pH 在 7.2 以下不加酸')
  w.done = { on: i.on, by: u.name, ph: i.ph ?? undefined, acid: i.acid ?? undefined, note: i.note?.trim() ?? '' }
}

export function renewContract(s: State, u: User, now: Dayjs, id: string, start: string, end: string, file?: Attachment) {
  const c = s.contracts.find((x) => x.id === id) ?? fail('找不到這份合約')
  if (!canManageSite(u, c.site)) fail('你沒有更新這份合約的權限')
  need(start, '請選擇起始日'); need(end, '請選擇到期日'); if (end <= start) fail('到期日必須晚於起始日')
  if (!file) return fail('請附上新合約')
  const n = { ...c, id: newId(s, 'K'), start, end, file, renewedBy: undefined }
  s.contracts.push(n); c.renewedBy = n.id
  recordChange(s, u, now, 'contracts', n, n.title, n.site, `續約（${start}～${end}）`)
}

// ---- 自動提醒：可以重複執行，同一則只會寄一次 ----
export function runRules(s: State, now: Dayjs): boolean {
  let changed = false
  const once = (key: string, fn: () => void) => { if (!s.sent[key]) { s.sent[key] = now.toISOString(); fn(); changed = true } }
  const today = day(now)
  for (const c of s.cases) {
    if (untouched(c)) continue
    const k = `${c.id}@${c.escalatedAt ?? ''}`
    if (c.status === '待受理') {
      const limit = c.urgent ? acceptDeadline(c) : addWorkdays(dayjs(c.createdAt), LIMITS.escalateWorkdays)
      if (now.isAfter(limit)) { assignToMaintainer(s, c, now, `${c.urgent ? `${LIMITS.urgentHours} 小時` : `${LIMITS.escalateWorkdays} 個工作天`}內無人受理，自動轉給維修專員`); changed = true }
      else if (!c.urgent && now.isAfter(acceptDeadline(c))) once(`${k}:accept`, () => mail(s, now, siteOf(s, c.site).managerIds, `尚未受理：${c.item}`, `${caseText(s, c)}\n\n已超過 ${LIMITS.remindWorkdays} 個工作天，${limit.format('M/D HH:mm')} 後會自動轉給維修專員。`, { cc: [s.maintainerId], caseId: c.id }))
    }
    if (needsAssessment(c) && now.isAfter(assessDeadline(c))) once(`${k}:assess`, () => mail(s, now, [c.assigneeId!], `尚未評估：${c.item}`, `${caseText(s, c)}\n\n已超過 ${LIMITS.assessWorkdays} 個工作天。`, { cc: directors(s), caseId: c.id }))
    if (isWaiting(c) && c.followUp && c.followUp <= today) once(`${c.id}:follow:${c.followUp}:${Math.floor(dayjs(today).diff(dayjs(c.followUp), 'day') / 7)}`, () => mail(s, now, [c.assigneeId ?? s.maintainerId], `${c.followUp === today ? '今天要追蹤' : '追蹤日已過'}：${c.item}（${c.status}）`, caseText(s, c), { caseId: c.id }))
    if (c.status === '處理中' && c.plannedDate && c.plannedDate < today) once(`${c.id}:plan:${c.plannedDate}:${Math.floor((dayjs(today).diff(dayjs(c.plannedDate), 'day') - 1) / 7)}`, () => mail(s, now, [c.assigneeId ?? s.maintainerId], `預計維修日已過：${c.item}`, `${caseText(s, c)}\n\n原訂 ${c.plannedDate}，請更新進度。`, { caseId: c.id }))
    if (c.status === '待驗收') {
      const n = Math.floor(now.diff(dayjs(c.completedAt), 'day', true))
      if (n >= LIMITS.verifyDays && !c.urgent) { c.autoClosed = true; close(c, now, '系統', `${LIMITS.verifyDays} 天內沒有人驗收，逾期自動結案`); changed = true }
      else if (n >= LIMITS.verifyDays) once(`${c.id}:verify:${c.completedAt}:${Math.floor(n / 7)}`, () => mail(s, now, verifiers(s, c), `緊急案件還沒驗收：${c.item}`, `${caseText(s, c)}\n\n修好已經 ${n} 天，緊急案件必須有人驗收。`, { caseId: c.id, urgent: true, cc: directors(s) }))
    }
  }
  // 逾期後第 0、1、2… 週各提醒一次
  const weekly = (key: string, due: string, leads: number[], send: (left: number) => void) => {
    const left = dayjs(due).diff(dayjs(today), 'day')
    if (left < 0) once(`${key}:late:${Math.floor((-left - 1) / 7)}`, () => send(left))
    else { const lead = [...leads].sort((a, b) => a - b).find((l) => left <= l); if (lead !== undefined) once(`${key}:lead:${lead}`, () => send(left)) }
  }
  const when = (left: number) => left < 0 ? `已逾期 ${-left} 天` : left === 0 ? '今天到期' : `還有 ${left} 天`
  const upward = (left: number) => ({ cc: -left > LIMITS.directorOverdueDays ? directors(s) : [] })
  // 複驗：還沒約的從登錄不合格起每 7 天提醒；約好的那天過了還沒登錄結果，再每週提醒
  for (const t of s.tasks) if (t.redo) {
    const { at, on } = t.redo, n = dayjs(today).diff(dayjs(at), 'day'), key = `${t.id}:redo:${t.logs.filter((l) => !l.past).length}:${at}`
    if (on) weekly(`${key}:${on}`, on, [], (left) => mail(s, now, owners(s, t.site), `請登錄複驗結果：${t.title}（${when(left)}）`, `${redoText(s, t)}\n約好的複驗日：${on}\n\n請到「定期保養」登錄複驗結果；改期請更新複驗日期。`, upward(left)))
    else if (n >= 7) once(`${key}:${Math.floor(n / 7)}`, () => mail(s, now, owners(s, t.site), `還沒安排複驗：${t.title}（已過 ${n} 天）`, `${redoText(s, t)}\n\n複驗合格前，建議先停用不合格的設備。\n請和廠商約複驗，並到「定期保養」填上複驗日期。`, upward(-n)))
  }
  for (const t of s.tasks) if (taskActive(s, t)) {
    const x = siteOf(s, t.site), list = taskEqs(s, t), place = `據點：${x.name}${list.length ? `\n位置：${list.map((e) => placeOf(s, e)).join('；')}` : ''}`
    if (isWeekly(t)) weekly(`${t.id}:${t.nextDue}`, t.nextDue, [LIMITS.weeklyLeadDays], (left) => mail(s, now, owners(s, t.site), `定期保養：${t.title}（${when(left)}）`, `${place}\n應完成日：${t.nextDue}\n完成後請登錄並附上報告。`, upward(left)))
    // 有期限的項目，既定月份當月就每週提醒
    else if (t.early && !t.visitOn && t.nextDue.slice(0, 7) === today.slice(0, 7)) once(`${t.id}:${t.nextDue}:early:${Math.floor((now.date() - 1) / 7)}`, () => mail(s, now, owners(s, t.site), `這個月要做：${t.title}`, `${place}\n既定月份：${dayjs(t.nextDue).format('YYYY 年 M 月')}\n\n請先和廠商約好，並到「定期保養」填上施作日期，填好就不再提醒。`))
    // 既定月份過了還沒填施作日期才提醒；已經填日期的不提醒
    else if (!t.visitOn) weekly(`${t.id}:${t.nextDue}`, taskDue(t), [], (left) => mail(s, now, owners(s, t.site), `請填施作日期：${t.title}（${dayjs(t.nextDue).format('M 月')}的保養）`, `${place}\n既定月份：${dayjs(t.nextDue).format('YYYY 年 M 月')}\n\n請到「定期保養」填上施作日期；已經做完的，請直接登錄完成並附上報告。`, upward(left)))
  }
  // 正逆洗只通知現場主管
  for (const w of s.washes) if (washMissed(w, now)) once(`wash:${w.id}:${w.start}`, () => mail(s, now, siteOf(s, w.site).managerIds, `正逆洗沒有紀錄：第 ${w.no} 週（${dayjs(w.start).format('M/D')}～${dayjs(washEnd(w)).format('M/D')}）`, `據點：${siteOf(s, w.site).name}\n過濾桶：${w.tanks.join('、')}\n\n如果已經洗了，請老師到「設備資料」的「正逆洗紀錄」補登；沒洗請安排補洗。`))
  for (const e of s.equipment) if (e.status !== '報廢' && inWarranty(e, now)) weekly(`${e.id}:warranty:${e.warrantyUntil}`, e.warrantyUntil, LIMITS.warrantyLeadDays, (left) => mail(s, now, owners(s, e.site), `保固快到期：${e.name}（${when(left)}）`, `據點：${siteOf(s, e.site).name}\n位置：${placeOf(s, e)}\n保固到期日：${e.warrantyUntil}\n有小毛病請趁保固內找原廠處理。`))
  const last = sortedTerms(s).at(-1)
  if (last && dayjs(last.end).diff(dayjs(today), 'day') <= 30) once(`terms:${last.id}`, () => mail(s, now, [s.maintainerId], '請設定下一季的日期', `目前只設定到「${last.name}」（${last.end} 結束）。\n請到「設定」新增下一季，季末檢討才能排到下一季。`))
  for (const x of s.sites) {
    const list = s.cases.filter((c) => c.site === x.id && isDeferred(c)); if (!list.length) continue
    const due = list.map((c) => c.reviewOn!).sort()[0]
    weekly(`review:${x.id}:${due}`, due, [LIMITS.reviewLeadDays], (left) => mail(s, now, owners(s, x.id), `季末檢討：${x.name}有 ${list.length} 件暫緩案件（${when(left)}）`, `${list.map((c) => `${c.id} ${c.item}：${c.deferReason}`).join('\n')}\n\n請到「季末檢討」決定下一季處理、再放一季，或不修。`, { cc: directors(s) }))
  }
  for (const c of s.contracts) if (!c.renewedBy) weekly(`${c.id}:${c.end}`, c.end, LIMITS.contractLeadDays, (left) => mail(s, now, owners(s, c.site), `合約到期：${c.title}（${when(left)}）`, `據點：${siteOf(s, c.site).name}\n到期日：${c.end}\n續約後請登錄新合約。`, { cc: directors(s) }))
  return changed
}
