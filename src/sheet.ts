// 報修表（Excel）匯入：只讀，不寫回。sync/sync.py 把 Excel 轉成 repairs.json，這裡轉成維修單。
import dayjs from 'dayjs'
import { CaseStatus, RepairCase, SiteId, State } from './types'

export interface SheetRow { no?: number; at?: string; date: string; who: string; site: string; place: string; item: string; desc: string; fixer: string; state: string; how: string; plan: string; kind: string }
export interface Sheet { at: string; rows: SheetRow[] }

export const NO_RECORD = '原表單沒有紀錄'
/** 匯入後在這台裝置上有沒有處理過；沒處理過就完全以報修表為準，不催辦也不自動轉單 */
export const untouched = (c: RepairCase) => !!c.sheet && c.events.length <= 1

const SITE: Record<string, SiteId> = { 西屯館: 'A01', 北屯館: 'A02', 總部: 'HQ', 波淘: 'BK' }
const STATE: Record<string, CaseStatus> = { '': '待受理', 已修復: '已結案', 尚未修復: '處理中', 無法修復: '無法修復／不處理', 待廠商: '待廠商', 待木工: '待廠商', 待料中: '待料', 待料: '待料' }
const KIND: Record<string, string> = { 熱泵: '熱泵空調', 電腦: '電腦網路', 網路: '電腦網路', 次氯酸: '次氯酸設備' }
/** 報修表只有手填的位置，依關鍵字歸到區域供篩選；畫面仍顯示原文 */
function area(site: SiteId, t: string) {
  if (site === 'BK') return '其他'
  if (site === 'HQ') return /廚房/.test(t) ? '廚房' : /廁/.test(t) ? '廁所' : /教室/.test(t) ? '多功能教室' : /出入口|自動門|大門/.test(t) ? '大門與公共區' : /辦公/.test(t) ? '辦公區' : '其他'
  const R: [RegExp, string][] = [[/機房/, '機房'], [/2F|2樓|二樓|二F|三樓|3F|3樓|休息室/i, '2F 以上'], [/淋浴|更衣|尿布/, '淋浴更衣區'], [/草皮|草坪|戶外|屋頂|柵欄|機車|館外|玻璃屋/, '戶外'], [/廁|洗手間/, '廁所'], [/茶水|哺/, '茶水間／哺乳室'], [/泳池|池/, '泳池區'], [/大廳|櫃台|櫃檯|大門|門口|圖書|門市|接待|穿鞋|鞋櫃/, '大廳櫃台']]
  return R.find(([r]) => r.test(t))?.[1] ?? '其他'
}

export function toCases(rows: SheetRow[], maintainerId: string): RepairCase[] {
  const seen = new Map<string, number>()
  return rows.flatMap((r): RepairCase[] => {
    const site = SITE[r.site]; if (!site || !r.date) return []
    const base = `${site}-${dayjs(r.date).format('YYMM')}-F${r.no ?? '0'}`, n = (seen.get(base) ?? 0) + 1; seen.set(base, n)
    const id = n > 1 ? `${base}-${n}` : base, status = STATE[r.state] ?? '處理中'
    // 日期以「請修的日期」為準；同一天送出的才有時間
    const createdAt = dayjs(r.at && r.at.slice(0, 10) === r.date ? r.at : r.date).toISOString()
    return [{
      id, token: `s-${id}`, site, locationId: `${site}_${area(site, r.place)}`, place: r.place, item: r.item, desc: r.desc, urgent: /緊急/.test(r.desc) && !/[不非]緊急/.test(r.desc), photos: [], reporterName: r.who, createdAt, status,
      assigneeId: status === '待受理' ? undefined : maintainerId, fixer: r.fixer || undefined, resolution: r.how || undefined, plannedDate: r.plan || undefined, category: r.kind ? KIND[r.kind] ?? r.kind : undefined,
      used: [], afterPhotos: [], events: [{ at: createdAt, by: r.who, text: `報修表匯入${r.no ? `（編號 ${r.no}）` : ''}` }], sheet: JSON.stringify(r),
    }]
  })
}

/** 第一次換成實際資料時，拿掉展示用的案件、單據、報價和設備；使用者自己新增的保留 */
function dropDemo(s: State) {
  const gone = new Set(s.cases.filter((c) => !c.sheet && /-01[01]\d(-示範\d+)?$/.test(c.id)).map((c) => c.id))
  s.cases = s.cases.filter((c) => !gone.has(c.id))
  s.purchases = s.purchases.filter((p) => p.id !== 'E90' && p.id !== 'P91')
  s.quotes = s.quotes.filter((q) => q.id !== 'q1'); s.equipment = s.equipment.filter((e) => e.id !== 'e90')
  for (const w of s.washes) if (w.done?.note === '示範紀錄') w.done = undefined
  s.mails = s.mails.filter((m) => !(m.caseId && gone.has(m.caseId)) && !/示範除濕機|示範：上半年/.test(m.subject))
  s.audits = s.audits.filter((a) => !gone.has(a.targetId) && !['e90', 'q1'].includes(a.targetId))
}

/** 併入報修表。Excel 那一列沒變，就保留這台裝置上的處理；有變就以 Excel 為準。沒有變動時回傳原本的 state */
export function applySheet(old: State, sheet: Sheet): State {
  if (!Array.isArray(sheet.rows) || !sheet.rows.length) return old
  const had = new Map(old.cases.filter((c) => c.sheet).map((c) => [c.id, c])), next = toCases(sheet.rows, old.maintainerId)
  if (old.sheetAt === sheet.at && next.length === had.size && next.every((c) => had.get(c.id)?.sheet === c.sheet)) return old
  const s = structuredClone(old); if (!s.sheetAt) dropDemo(s)
  const mine = new Map(s.cases.filter((c) => c.sheet).map((c) => [c.id, c]))
  const rows = next.map((c) => { const m = mine.get(c.id); if (!m) return c; if (m.sheet === c.sheet) return m; return { ...c, equipmentId: m.equipmentId, vendorId: m.vendorId, labor: m.labor, material: m.material, afterPhotos: m.afterPhotos } })
  s.cases = [...s.cases.filter((c) => !c.sheet), ...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const ids = new Set(s.cases.map((c) => c.id))
  for (const x of [...s.purchases, ...s.quotes]) if (x.caseId && !ids.has(x.caseId)) x.caseId = undefined
  s.sheetAt = sheet.at
  return s
}
