export type SiteId = 'A01' | 'A02' | 'HQ' | 'BK'
export type Role = 'staff' | 'siteManager' | 'maintainer' | 'director'
export const ROLE_NAME: Record<Role, string> = { staff: '員工', siteManager: '現場主管', maintainer: '維修專員', director: '上級主管' }

export interface User { id: string; name: string; role: Role; site?: SiteId; hrId?: string }
export interface Site { id: SiteId; name: string; company: string; managerIds: string[] }
export interface Location { id: string; site: SiteId; name: string }

export const WAITING = ['採購簽核中', '待料', '待廠商', '排入季休'] as const
export type WaitingStatus = (typeof WAITING)[number]
export type CaseStatus = '待受理' | '處理中' | WaitingStatus | '暫緩' | '待驗收' | '已結案' | '無法修復／不處理' | '已退件'
export const STATUSES: CaseStatus[] = ['待受理', '處理中', ...WAITING, '暫緩', '待驗收', '已結案', '無法修復／不處理', '已退件']
export const CATEGORIES = ['衛浴', '日常電器', '裝潢', '水電', '燈具', '教具', '泳池結構', '過濾桶', '次氯酸設備', '熱泵空調', '電腦網路', '日常用品', '其他']

export interface CaseEvent { at: string; by: string; text: string }
export interface UsedPart { partId: string; qty: number }
/** 沒有修就結案的原因 */
export const CLOSE_KINDS = ['無法修復', '不值得修'] as const
export type CloseKind = (typeof CLOSE_KINDS)[number]
export interface RepairCase {
  id: string; site: SiteId; locationId: string; place: string; equipmentId?: string
  item: string; desc: string; urgent: boolean; photos: string[]
  reporterId?: string; reporterName: string; createdAt: string; status: CaseStatus
  assigneeId?: string; acceptedAt?: string; escalatedAt?: string
  assessment?: string; assessedAt?: string; plannedDate?: string; vendorId?: string
  followUp?: string; category?: string; completedAt?: string; completedOn?: string; resolution?: string
  used: UsedPart[]; events: CaseEvent[]
  /** 報修人免登入查進度用的隨機碼 */
  token: string
  afterPhotos: string[]; completedBy?: string; closedAt?: string; verifiedBy?: string; autoClosed?: boolean
  /** 由報修人自己驗收結案，主管可以再複查；不複查也不影響結案 */
  reporterClosed?: boolean; recheckedBy?: string; recheckedAt?: string
  /** 沒有開請購／核銷單的花費；有開單的由單據自動加總 */
  labor?: number; material?: number
  /** 暫緩：不影響營運，等季末一起檢討。reviewTerm 是要檢討的季別，reviewOn 是那一季最後一天，改季別日期時會一起更新 */
  deferReason?: string; reviewTerm?: string; reviewOn?: string; deferTimes?: number; estimate?: number
  closeKind?: CloseKind
  /** 從報修表匯入的原始內容，用來判斷 Excel 有沒有改過；fixer 是報修表的承修者 */
  sheet?: string; fixer?: string
}

/** 課程季別，日期由使用者設定；季與季之間是季休。draft 表示日期是預估的，還沒確認 */
/** offStart～offEnd 是這一季裡連續停課的季休，不是每季都在最後一天 */
export interface Term { id: string; name: string; start: string; end: string; offStart?: string; offEnd?: string; draft?: boolean }
export const FILTERS = ['3M', 'RO 逆滲透', '其他'] as const
export type Season = '夏令' | '冬令'
export interface Standard { item: string; range: string }
export interface SeasonSetting { item: string; summer: string; winter: string }
export interface Sop { id: string; title: string; steps: string[]; caution: string; photos: string[]; updatedAt: string; updatedBy: string }
export interface Equipment {
  standards: Standard[]; settings: SeasonSetting[]; sops: Sop[]
  id: string; site: SiteId; locationId: string; place: string; category: string; name: string
  brand: string; model: string; serial: string; refrigerant: string; warrantyUntil: string
  vendorId?: string; partIds: string[]; note: string; verified: boolean
  /** 飲水機、淨水器才填 */
  filter?: string
  status: EquipmentStatus; boughtOn: string; price?: number; photos: string[]
}
export type EquipmentStatus = '使用中' | '停用' | '報廢'
export type AuditEntity = 'equipment' | 'specs' | 'parts' | 'vendors' | 'contracts' | 'tasks' | 'cases' | 'quotes' | 'inspections'
export interface AuditChange { key: string; before?: unknown; after?: unknown }
export interface Audit { id: string; at: string; by: string; entity: AuditEntity; targetId: string; name: string; site?: SiteId; /** 一份資料跨多館時才有 */ sites?: SiteId[]; action: string; changes: AuditChange[] }
/** 耗材用在哪裡。spec 空白表示和耗材本身的規格相同 */
export interface LocationSpec { id: string; site: SiteId; locationIds: string[]; place: string; kind: string; spec: string; partId?: string; verified: boolean }
export interface Part { id: string; name: string; spec: string; unit: string; buyFrom: string }
/** 庫存先不做，之後併入採購系統；型別保留給舊資料 */
export interface Stock { partId: string; site: SiteId; qty: number; min: number; place: string }
export type MoveType = '入庫' | '領用' | '盤點' | '調撥入' | '調撥出'
export interface Move { id: string; at: string; site: SiteId; partId: string; delta: number; type: MoveType; by: string; note: string; caseId?: string }

export const CONTACT_KINDS = ['Line', 'E-mail', '電話', '手機', '傳真', '其他'] as const
export interface VendorContact { kind: (typeof CONTACT_KINDS)[number]; value: string; /** 聯絡人 */ who?: string }
export interface Vendor { id: string; name: string; trade: string; contacts: VendorContact[]; note: string }
export interface Attachment { name: string; data: string }
export interface Contract { id: string; site: SiteId; title: string; vendorId: string; start: string; end: string; file?: Attachment; renewedBy?: string }
export type TestResult = '合格' | '不合格'
export interface MaintLog { doneOn: string; by: string; note: string; file: Attachment; result?: TestResult; /** 這筆是複驗 */ redo?: boolean; /** 補登以前的報告，不影響排程 */ past?: boolean }
/** 不在定期保養排程裡的檢驗報告 */
export interface Inspection { id: string; site: SiteId; title: string; vendorId?: string; doneOn: string; result?: TestResult; note: string; file: Attachment; by: string }
export const QUOTE_STATUSES = ['待簽回', '已簽回', '不採用'] as const
/** 一份報價單可以同時報多個館 */
export interface Quote { id: string; sites: SiteId[]; title: string; vendorId: string; quotedOn: string; validUntil?: string; amount?: number; status: (typeof QUOTE_STATUSES)[number]; signedOn?: string; caseId?: string; note: string; file?: Attachment }
/** 以月為週期的保養，nextDue 是既定月份的 1 號，visitOn 是約好的施作日期，同一次做完的多台設備放在同一項；以週為週期的，nextDue 就是到期日 */
export interface MaintTask { id: string; site: SiteId; title: string; /** 大品項，例如飲水機濾心；沒填就用項目名稱 */ group?: string; /** 檢驗或施作內容 */ note?: string; vendorId?: string; equipmentIds?: string[]; everyMonths: number; unit?: '週' | '月'; nextDue: string; visitOn?: string; /** 有期限的項目：既定月份 1 日就開始提醒，不等到隔月 */ early?: boolean; /** 檢驗項目：登錄時要選合格或不合格，不合格就提醒複驗 */ recheck?: boolean; /** 還沒過關的複驗：at 是登錄不合格那天，on 是約好的複驗日期 */ redo?: { at: string; note: string; on?: string }; logs: MaintLog[] }

/** 正逆洗週次：start 是該週週一；一季 16 週，不一定連續 */
export interface WashWeek { id: string; site: SiteId; term: string; no: number; start: string; tanks: string[]; done?: { on: string; by: string; ph?: number; acid?: number; note: string } }

export type PurchaseKind = '採購單' | '核銷單'
export type PurchaseStatus = '待開單' | '簽核中' | '待到貨' | '已到貨' | '已退回' | '待核銷' | '已核銷'
export interface PurchaseLine { name: string; spec: string; qty: number; price: number; partId?: string }
export interface Purchase {
  id: string; kind: PurchaseKind; site: SiteId; caseId?: string; lines: PurchaseLine[]; vendor: string; reason: string
  status: PurchaseStatus; meNo?: string; invoice?: string; createdBy: string; createdAt: string; events: CaseEvent[]
}
export interface Mail { id: string; at: string; to: string[]; cc: string[]; subject: string; body: string; caseId?: string; urgent: boolean }

export interface State {
  version: number; seq: number; season: Season; terms: Term[]; maintainerId: string
  users: User[]; sites: Site[]; locations: Location[]; cases: RepairCase[]
  equipment: Equipment[]; specs: LocationSpec[]; parts: Part[]; stock: Stock[]; moves: Move[]
  vendors: Vendor[]; contracts: Contract[]; tasks: MaintTask[]; washes: WashWeek[]; purchases: Purchase[]; mails: Mail[]; audits: Audit[]
  quotes: Quote[]; inspections: Inspection[]
  sent: Record<string, string>
  /** 報修表上次有變動的時間；有值表示已換成實際資料 */
  sheetAt?: string
}
