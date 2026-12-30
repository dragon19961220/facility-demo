import dayjs from 'dayjs'
import { beforeEach, describe, expect, it } from 'vitest'
import { applySheet, SheetRow } from './sheet'
import * as R from './rules'
import { migrate } from './migrate'
import { seed } from './seed'
import { State, User } from './types'

const T0 = dayjs('2026-12-21T10:00:00') // 週一
let s: State
const u = (id: string): User => s.users.find((x) => x.id === id)!
const file = { name: '報告.pdf', data: 'data:,' }
const FIX = { photos: ['data:,'], labor: 0, material: 0 }
const report = (o: Partial<R.NewCase> = {}, by = 'st-A02') =>
  R.createCase(s, T0, { reporterId: by, place: '', site: 'A02', locationId: s.locations.find((l) => l.site === (o.site ?? 'A02'))!.id, item: '蓮蓬頭', desc: '漏水', urgent: false, photos: ['data:,'], ...o })
beforeEach(() => { s = seed(T0); s.cases = []; s.mails = []; s.tasks = []; s.contracts = []; s.purchases = []; s.washes = []; s.equipment.forEach((e) => { e.warrantyUntil = '' }) })

describe('報修與派工', () => {
  it('沒有照片不能送出，超過 5 張也不行', () => {
    expect(() => report({ photos: [] })).toThrow('至少附上 1 張')
    expect(() => report({ photos: Array(6).fill('x') })).toThrow('最多 5 張')
  })
  it('一般案件只通知兩位現場主管，緊急案件加上維修專員', () => {
    report(); expect(s.mails[0].to.sort()).toEqual(['mg-A02-s', 'mg-A02-t'])
    report({ urgent: true }); expect(s.mails[0].to).toContain('fix'); expect(s.mails[0].subject).toContain('【緊急】')
  })
  it('沒有現場主管的據點直接給維修專員', () => {
    const c = report({ site: 'HQ' }, 'st-HQ'); expect(c.assigneeId).toBe('fix'); expect(c.status).toBe('處理中')
  })
  it('先受理的人負責，第二位會被擋下', () => {
    const c = report(); R.acceptCase(s, u('mg-A02-t'), T0, c.id)
    expect(() => R.acceptCase(s, u('mg-A02-s'), T0, c.id)).toThrow('已由北屯教學主管受理')
  })
  it('別館主管和員工不能受理', () => {
    const c = report()
    expect(() => R.acceptCase(s, u('mg-A01-t'), T0, c.id)).toThrow('權限')
    expect(() => R.acceptCase(s, u('st-A02'), T0, c.id)).toThrow('權限')
  })
  it('轉單要寫原因和試過的處理；轉單後主管不能再操作', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    expect(() => R.escalateCase(s, m, T0, c.id, '零件不合', '')).toThrow('試過')
    R.escalateCase(s, m, T0, c.id, '零件不合', '重新鎖過')
    expect(c.assigneeId).toBe('fix'); expect(() => R.resumeCase(s, m, T0, c.id)).toThrow('權限')
  })
})

describe('免登入報修', () => {
  it('報修人可以從名單選，名單沒有時可手動填，兩者都沒有就擋下', () => {
    expect(report().reporterName).toBe('北屯老師')
    const c = report({ reporterId: undefined, reporterName: '新同事' }); expect([c.reporterId, c.reporterName]).toEqual([undefined, '新同事'])
    expect(() => report({ reporterId: undefined })).toThrow('報修人')
    const m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    R.completeCase(s, m, T0, c.id, { ...FIX, resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [] })
    expect(s.mails.every((x) => x.to.every(Boolean) && x.to.length > 0)).toBe(true)
  })
  it('同區域只有一台相符時自動對應設備，多台時不猜', () => {
    expect(report({ item: '脫水機', locationId: 'A02_淋浴更衣區' }).equipmentId).toBe('e29')
    expect(report({ item: '過濾桶', locationId: 'A02_機房' }).equipmentId).toBeUndefined()
    expect(report({ item: '過濾桶 B', locationId: 'A02_機房' }).equipmentId).toBe('e21')
  })
})

describe('設備標準值與 SOP', () => {
  it('貼上有編號的步驟會去掉編號，別館主管不能改', () => {
    const m = u('mg-A02-t'), e = s.equipment.find((x) => x.id === 'e20')!, n = e.sops.length
    R.saveSop(s, m, T0, 'e20', { title: '測試', steps: '1. 關馬達\n\n2、開閥' }); expect(e.sops[n].steps).toEqual(['關馬達', '開閥'])
    expect(() => R.saveSop(s, m, T0, 'e20', { title: '空', steps: ' ' })).toThrow('步驟')
    expect(() => R.saveValues(s, u('mg-A01-t'), T0, 'e20', [], [])).toThrow('權限')
    expect(() => R.saveValues(s, m, T0, 'e20', [{ item: '壓力', range: '' }], [])).toThrow('標準值')
  })
  it('季節預設：11～4 月冬令、5～10 月夏令', () => { expect(['2026-04-30', '2026-05-01', '2026-10-31', '2026-11-01'].map((d) => R.seasonOf(dayjs(d)))).toEqual(['冬令', '夏令', '夏令', '冬令']) })
})

describe('正逆洗排程', () => {
  const m = () => u('mg-A02-t')
  it('跳過沒上課的週排滿 16 週，北屯三週一輪、每季從 A、B 重新開始', () => {
    R.createTerm(s, m(), 'A02', '春季', '2027-01-06', ['2027-02-08'])
    expect(s.washes).toHaveLength(16); expect(s.washes[0].start).toBe('2027-01-04'); expect(s.washes.map((w) => w.start)).not.toContain('2027-02-08')
    expect(s.washes.slice(0, 4).map((w) => w.tanks.join(''))).toEqual(['AB', 'BC', 'AC', 'AB']); expect(s.washes[15].tanks).toEqual(['A', 'B'])
    expect(() => R.createTerm(s, m(), 'A02', '夏季', '2027-03-01', [])).toThrow('已經排在')
    R.createTerm(s, m(), 'A02', '夏季', '2027-06-07', []); expect(s.washes[16].tanks).toEqual(['A', 'B'])
    R.createTerm(s, u('fix'), 'A01', '春季', '2027-01-04', []); expect(s.washes.filter((w) => w.site === 'A01').every((w) => w.tanks.join('') === 'AB')).toBe(true)
    expect(() => R.createTerm(s, u('mg-A01-t'), 'A02', '秋季', '2028-01-03', [])).toThrow('權限')
  })
  it('老師可登錄自己館；北屯要填 pH，7.2 以下不能加酸；過了一週沒紀錄只通知該館現場主管一次', () => {
    R.createTerm(s, m(), 'A02', '冬季', '2026-12-21', []); const w = s.washes[0], on = '2026-12-21'
    R.runRules(s, dayjs('2026-12-27T20:00')); expect(s.mails).toHaveLength(0); R.runRules(s, dayjs('2026-12-28T09:00')); R.runRules(s, dayjs('2026-12-30')); expect(s.mails).toHaveLength(1); expect([s.mails[0].to, s.mails[0].cc]).toEqual([['mg-A02-t', 'mg-A02-s'], []])
    s.mails = []; R.runRules(s, dayjs('2027-03-01')); expect(s.mails).toHaveLength(1)
    expect(() => R.completeWash(s, u('st-A01'), T0, w.id, { on, ph: 7.7 })).toThrow('自己據點')
    expect(() => R.completeWash(s, u('st-A02'), T0, w.id, { on })).toThrow('pH')
    expect(() => R.completeWash(s, u('st-A02'), T0, w.id, { on, ph: 7.2, acid: 500 })).toThrow('不加酸')
    R.completeWash(s, u('st-A02'), T0, w.id, { on, ph: 7.7, acid: 1000 })
    expect(() => R.deleteTerm(s, m(), 'A02', '冬季')).toThrow('完成紀錄')
    expect([7.2, 7.4, 7.6].map((x) => R.acidAdvice(x).slice(-7))).toEqual([R.acidAdvice(7).slice(-7), R.acidAdvice(7.5).slice(-7), R.acidAdvice(8).slice(-7)])
  })
  it('保養可設每週一次', () => {
    s.tasks = [{ id: 'T', site: 'A01', title: '測試', everyMonths: 1, unit: '週', nextDue: '2026-12-21', logs: [] }]
    R.completeTask(s, u('fix'), T0, 'T', '2026-12-21', '', file); expect(s.tasks[0].nextDue).toBe('2026-12-28')
  })
})

describe('時限', () => {
  it('緊急案件滿 24 小時才自動轉單', () => {
    const c = report({ urgent: true })
    R.runRules(s, T0.add(23, 'hour')); expect(c.status).toBe('待受理')
    R.runRules(s, T0.add(25, 'hour')); expect(c.assigneeId).toBe('fix')
  })
  it('一般案件 3 個工作天提醒、5 個工作天轉單，週末不算', () => {
    const c = report()
    R.runRules(s, dayjs('2026-12-24T09:00')); expect(s.mails).toHaveLength(1)
    R.runRules(s, dayjs('2026-12-24T11:00')); expect(s.mails[0].subject).toContain('尚未受理'); expect(s.mails[0].cc).toEqual(['fix'])
    R.runRules(s, dayjs('2026-12-27T11:00')); expect(c.status).toBe('待受理'); expect(s.mails).toHaveLength(2)
    R.runRules(s, dayjs('2026-12-28T11:00')); expect(c.status).toBe('處理中')
  })
  it('維修專員 3 個工作天沒評估會提醒並副本上級', () => {
    const c = report({ site: 'HQ' }, 'st-HQ'); R.runRules(s, dayjs('2026-12-24T11:00'))
    expect(s.mails[0].subject).toContain('尚未評估'); expect(s.mails[0].cc).toEqual(['boss'])
    R.assessCase(s, u('fix'), T0, c.id, '換零件', '2026-12-30'); expect(R.needsAssessment(c)).toBe(false)
  })
})

describe('狀態與結案', () => {
  it('等待狀態必填追蹤日，完成日不能是未來', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    expect(() => R.setWaiting(s, m, T0, c.id, '待料', '', '')).toThrow('追蹤日')
    expect(() => R.completeCase(s, m, T0, c.id, { ...FIX, resolution: 'x', category: '衛浴', completedOn: '2027-01-01', used: [] })).toThrow('不能晚於今天')
  })
  it('完成時記錄用了哪些耗材', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    R.completeCase(s, m, T0, c.id, { ...FIX, resolution: '更換', category: '衛浴', completedOn: '2026-12-21', used: [{ partId: 'hose', qty: 1 }] })
    expect(c.used).toHaveLength(1); expect(c.events.at(-1)!.text).toContain('用料：蓮蓬頭軟管')
  })
  it('結案後報修人 7 天內可重開，之後不行', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    R.completeCase(s, m, T0, c.id, { ...FIX, resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [] })
    R.verifyCase(s, u('st-A02'), T0, c.id); expect(c.status).toBe('已結案')
    expect(R.canReopen(u('st-A02'), c, T0.add(8, 'day'))).toBe(false)
    R.reopenCase(s, u('st-A02'), T0.add(6, 'day'), c.id, '又漏了'); expect(c.status).toBe('處理中')
  })
})

describe('驗收', () => {
  const done = (o: Partial<R.NewCase> = {}, by = 'mg-A02-t', reporter = 'st-A02') => { const c = report(o, reporter); R.acceptCase(s, u(by), T0, c.id); R.completeCase(s, u(by), T0, c.id, { ...FIX, resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [] }); return c }
  it('沒附修好的照片或沒填花費不能完成', () => {
    const c = report(), m = u('mg-A02-t'), v = { resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [] }; R.acceptCase(s, m, T0, c.id)
    expect(() => R.completeCase(s, m, T0, c.id, { ...v, ...FIX, photos: [] })).toThrow('修好後的照片')
    expect(() => R.completeCase(s, m, T0, c.id, { ...v, photos: ['x'] })).toThrow('工錢')
  })
  it('修的人不能驗收；報修人、另一位主管、上級主管可以，別館和維修專員不行', () => {
    const c = done(); expect(c.status).toBe('待驗收')
    expect(() => R.verifyCase(s, u('mg-A02-t'), T0, c.id)).toThrow('修的人')
    expect(['st-A02', 'mg-A02-s', 'boss', 'fix', 'st-A01', 'mg-A01-t', 'st-A02-2'].map((x) => R.canVerify(u(x), c))).toEqual([true, true, true, false, false, false, false])
    expect(() => R.setWaiting(s, u('mg-A02-t'), T0, c.id, '待料', '2026-12-30', '')).toThrow('等驗收')
    const own = done({}, 'mg-A02-t', 'mg-A02-t'); expect(R.canVerify(u('mg-A02-t'), own)).toBe(false); expect(() => R.answerByToken(s, T0, own.token, true)).toThrow('修的人')
  })
  it('一般案件 7 天自動結案並註明；緊急案件不自動結案，改為提醒', () => {
    const c = done(), e = done({ urgent: true })
    R.runRules(s, T0.add(6, 'day')); expect(c.status).toBe('待驗收')
    const n = s.mails.length; R.runRules(s, T0.add(7, 'day')); R.runRules(s, T0.add(8, 'day')); expect([c.status, c.autoClosed, e.status]).toEqual(['已結案', true, '待驗收'])
    expect(s.mails.length).toBe(n + 1); expect(s.mails[0].subject).toContain('還沒驗收')
  })
  it('進度連結可確認修好或退回，亂猜的碼無效', () => {
    const c = done(), x = done(); expect(c.token).not.toBe(x.token); expect(R.caseByToken(s, 'abc')).toBeUndefined(); expect(R.caseByToken(s, '')).toBeUndefined()
    expect(() => R.answerByToken(s, T0, c.token, false, '')).toThrow('還有什麼問題')
    R.answerByToken(s, T0, c.token, false, '還在漏'); expect(c.status).toBe('處理中'); expect(x.status).toBe('待驗收')
    R.answerByToken(s, T0, x.token, true); expect([x.status, x.verifiedBy]).toEqual(['已結案', '北屯老師'])
  })
})

describe('主管複查', () => {
  const closed = (by = 'mg-A02-t', reporter = 'st-A02') => { const c = report({}, reporter); R.acceptCase(s, u(by), T0, c.id); R.completeCase(s, u(by), T0, c.id, { ...FIX, resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [] }); R.answerByToken(s, T0, c.token, true); return c }
  it('報修人驗收後直接結案，另一位主管或上級主管可以複查一次；修的人、別館、員工、維修專員不行', () => {
    const c = closed(); expect(c.status).toBe('已結案')
    expect(['mg-A02-s', 'boss', 'mg-A02-t', 'mg-A01-t', 'st-A02', 'fix'].map((x) => R.canRecheck(u(x), c, T0))).toEqual([true, true, false, false, false, false])
    expect(() => R.recheckCase(s, u('mg-A02-t'), T0, c.id)).toThrow('修的人'); expect(R.canRecheck(u('mg-A02-s'), c, T0.add(8, 'day'))).toBe(false)
    R.recheckCase(s, u('mg-A02-s'), T0, c.id); expect([c.status, c.recheckedBy]).toEqual(['已結案', '北屯門市主管']); expect(() => R.recheckCase(s, u('boss'), T0, c.id)).toThrow('複查一次')
  })
  it('複查沒過就退回處理，修好後重新驗收；主管自己驗收的不用再複查', () => {
    const c = closed(); R.reopenCase(s, u('mg-A02-s'), T0, c.id, '還在滴'); expect([c.status, c.reporterClosed]).toEqual(['處理中', undefined])
    R.completeCase(s, u('mg-A02-t'), T0, c.id, { ...FIX, resolution: 'y', category: '衛浴', completedOn: '2026-12-21', used: [] }); R.verifyCase(s, u('mg-A02-s'), T0, c.id); expect(R.canRecheck(u('boss'), c, T0)).toBe(false)
    expect(R.canRecheck(u('boss'), closed('mg-A02-t', 'mg-A02-s'), T0)).toBe(false)
  })
})

describe('保固、花費、修改紀錄', () => {
  it('保固 60、30 天各提醒一次，過期和報廢不提醒；報修信會提示找原廠', () => {
    const e = s.equipment.find((x) => x.id === 'e29')!; e.warrantyUntil = '2027-03-01'
    R.runRules(s, dayjs('2026-12-30')); expect(s.mails).toHaveLength(0)
    R.runRules(s, dayjs('2026-12-31')); R.runRules(s, dayjs('2027-01-10')); expect(s.mails).toHaveLength(1)
    R.runRules(s, dayjs('2027-01-30')); R.runRules(s, dayjs('2027-03-20')); expect(s.mails).toHaveLength(2)
    report({ item: '脫水機', locationId: 'A02_淋浴更衣區' }); expect(s.mails[0].body).toContain('原廠')
    e.status = '報廢'; expect(report({ item: '脫水機', locationId: 'A02_淋浴更衣區' }).equipmentId).toBeUndefined()
  })
  it('花費把手填和已開單相加，簽核中與退回不算', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    const buy = (price: number) => R.createPurchase(s, m, T0, { kind: '核銷單', site: 'A02', caseId: c.id, lines: [{ name: 'a', spec: '', qty: 2, price }], vendor: '', reason: 'x', invoice: 'data:,' })
    buy(100); buy(50).status = '已退回'
    R.completeCase(s, m, T0, c.id, { resolution: 'x', category: '衛浴', completedOn: '2026-12-21', used: [], photos: ['x'], labor: 500, material: 30 }); expect(R.caseCost(s, c.id)).toBe(730)
    R.updateCost(s, m, T0, c.id, 600, 30); expect(R.caseCost(s, c.id)).toBe(830); expect(s.audits[0].changes).toEqual([{ key: 'labor', before: 500, after: 600 }])
    expect(c.events.some((e) => e.text.includes('600'))).toBe(false)
  })
  it('改標準值會留下前後內容並可復原，之後又改過就不能直接復原', () => {
    const m = u('mg-A02-t'), e = s.equipment.find((x) => x.id === 'e21')!, old = structuredClone(e.standards)
    R.saveValues(s, m, T0, 'e21', [{ item: '壓力', range: '9' }], []); const a = s.audits[0]; expect(a.by).toBe(m.name)
    R.saveValues(s, m, T0, 'e21', [{ item: '壓力', range: '9' }], []); expect(s.audits).toHaveLength(1)
    expect(R.canRestore(s, u('mg-A01-t'), a.id)).toBe(false)
    R.saveValues(s, m, T0, 'e21', [{ item: '壓力', range: '8' }], []); expect(() => R.restoreChange(s, m, T0, a.id)).toThrow('又改過')
    R.restoreChange(s, m, T0, s.audits[0].id); R.restoreChange(s, m, T0, a.id); expect(e.standards).toEqual(old)
  })
  it('保養逾期超過 7 天才副本上級；停用設備不提醒', () => {
    s.tasks = [{ id: 'T', site: 'A02', title: 't', everyMonths: 1, nextDue: '2026-11-01', equipmentIds: ['e29'], logs: [] }]
    R.runRules(s, dayjs('2026-12-01')); expect(s.mails).toHaveLength(1); R.runRules(s, dayjs('2026-12-07')); expect(s.mails[0].cc).toEqual([]); R.runRules(s, dayjs('2026-12-08')); expect(s.mails[0].cc).toEqual(['boss'])
    s.mails = []; s.equipment.find((x) => x.id === 'e29')!.status = '停用'; R.runRules(s, dayjs('2027-01-20')); expect(s.mails).toHaveLength(0)
  })
  it('舊版資料升級後保留內容', () => {
    const old = seed(T0) as any; old.version = 4; delete old.audits; old.equipment = old.equipment.filter((e: any) => e.id !== 'e90'); old.cases = old.cases.filter((c: any) => c.equipmentId !== 'e90')
    for (const c of old.cases) { delete c.token; delete c.afterPhotos; delete c.closedAt; if (c.status === '已結案') c.status = '已完成' }
    for (const e of old.equipment) { delete e.status; delete e.photos; delete e.boughtOn }
    old.equipment[0].note = '我填的'; const n = migrate(old, T0)!
    expect(n.equipment.find((e) => e.id === old.equipment[0].id)!.note).toBe('我填的'); expect(n.cases.every((c) => c.token && c.afterPhotos && (c.status as string) !== '已完成')).toBe(true)
    expect(new Set(n.cases.map((c) => c.id)).size).toBe(n.cases.length); expect(n.equipment.every((e) => e.status && e.photos)).toBe(true); expect(migrate({ ...old, version: 3 }, T0)).toBeUndefined()
  })
})

describe('暫緩與季末檢討', () => {
  const m = () => u('mg-A02-t')
  const defer = (o: Partial<R.NewCase> = {}) => { const c = report(o); R.acceptCase(s, m(), T0, c.id); R.deferCase(s, m(), T0, c.id, { reason: '只是外觀', safe: true, estimate: 9999 }); return c }
  it('季別可自訂；季休要在季內；重疊、同名、非管理者會被擋', () => {
    expect(R.currentTerm(s, T0)!.name).toBe('2026 秋 S3'); expect(R.currentTerm(s, dayjs('2027-02-05'))!.name).toBe('2026 秋 S3'); expect(R.termFrom(s, s.terms.find((t) => t.id === 'T27S1')!)).toBe('2027-02-22')
    const f = u('fix'); expect(() => R.saveTerm(s, m(), undefined, { name: 'x', start: '2029-01-01', end: '2029-02-01' })).toThrow('只有維修專員')
    expect(() => R.saveTerm(s, f, undefined, { name: 'x', start: '2027-01-15', end: '2027-02-10' })).toThrow('重疊'); expect(() => R.saveTerm(s, f, undefined, { name: '2027 春 S1', start: '2029-01-01', end: '2029-02-01' })).toThrow('已經有'); expect(() => R.saveTerm(s, f, undefined, { name: 'x', start: '2029-02-01', end: '2029-01-01' })).toThrow('晚於')
    expect(() => R.saveTerm(s, f, undefined, { name: 'x', start: '2029-01-01', end: '2029-02-01', offStart: '2029-01-20' })).toThrow('一起填'); expect(() => R.saveTerm(s, f, undefined, { name: 'x', start: '2029-01-01', end: '2029-02-01', offStart: '2029-01-20', offEnd: '2029-02-05' })).toThrow('之間')
    const c = defer(); expect(c.reviewOn).toBe('2027-02-01'); R.saveTerm(s, f, 'T26S3', { name: '2026 秋 S3', start: '2026-11-09', end: '2027-01-24' }); expect(c.reviewOn).toBe('2027-01-24'); expect(s.terms.find((t) => t.id === 'T26S3')!.draft).toBeUndefined()
    expect(() => R.deleteTermDate(s, f, 'T26S3')).toThrow('暫緩案件'); R.deleteTermDate(s, f, 'T27S2'); expect(s.terms).toHaveLength(3)
  })
  it('沒有設定下一季時會提醒，也不能排到下一季', () => {
    const c = defer(); s.terms = s.terms.filter((t) => t.id === 'T26S3'); s.mails = []; expect(() => R.reviewDeferred(s, m(), T0, c.id, '再放一季')).toThrow('下一季')
    R.runRules(s, dayjs('2027-01-25')); R.runRules(s, dayjs('2027-01-26')); expect(s.mails.filter((x) => x.subject.includes('設定下一季'))).toHaveLength(1)
  })
  it('退件：待受理就能退，報修人可再反映，過 7 天不行', () => {
    const c = report(), n = s.mails.length; expect(() => R.returnCase(s, u('st-A02'), T0, c.id, 'x')).toThrow('權限'); expect(() => R.returnCase(s, m(), T0, c.id, ' ')).toThrow('退件說明')
    R.returnCase(s, m(), T0, c.id, '水珠是正常的'); expect([c.status, R.isOpen(c), R.outcome(c)]).toEqual(['已退件', false, '退件：水珠是正常的']); expect(s.mails).toHaveLength(n + 1); expect(R.mailLink(s, s.mails[0], 'st-A02')?.path).toBe(R.trackLink(c))
    expect(() => R.answerByToken(s, T0.add(8, 'day'), c.token, false, 'x')).toThrow('不能回報'); R.answerByToken(s, T0.add(1, 'day'), c.token, false, '滴到地上'); expect([c.status, c.assigneeId, c.resolution]).toEqual(['處理中', 'mg-A02-t', undefined])
  })
  it('不用填日期；緊急或沒確認安全不能暫緩；金額不進紀錄和信件', () => {
    const c = defer(); expect([c.status, c.reviewOn, R.isOpen(c), R.overdueReason(c, T0)]).toEqual(['暫緩', '2027-02-01', true, undefined])
    expect(JSON.stringify([c.events, s.mails])).not.toContain('9999')
    const e = report({ urgent: true }), n = report(); for (const x of [e, n]) R.acceptCase(s, m(), T0, x.id)
    expect(() => R.deferCase(s, m(), T0, e.id, { reason: 'x', safe: true })).toThrow('緊急'); expect(() => R.deferCase(s, m(), T0, n.id, { reason: 'x', safe: false })).toThrow('安全疑慮')
    expect(() => R.deferCase(s, u('mg-A01-t'), T0, n.id, { reason: 'x', safe: true })).toThrow('權限')
  })
  it('再放一季會順延並累計；下一季處理自動帶季末日期', () => {
    const c = defer(), x = defer(); R.reviewDeferred(s, m(), T0, c.id, '再放一季'); expect([c.reviewOn, c.deferTimes, c.status]).toEqual(['2027-06-14', 1, '暫緩'])
    R.reviewDeferred(s, m(), dayjs('2027-08-01'), c.id, '再放一季'); expect(c.reviewOn).toBe('2027-10-17')
    R.reviewDeferred(s, m(), T0, x.id, '下一季處理'); expect([x.status, x.plannedDate]).toEqual(['處理中', '2027-06-20']); expect(() => R.reviewDeferred(s, m(), T0, x.id, '再放一季')).toThrow('不在暫緩')
  })
  it('可以排在這次季休處理；季休過了就不行，季休開始後才暫緩的算下一季', () => {
    const c = defer(), x = defer(); R.reviewDeferred(s, m(), dayjs('2027-01-20'), c.id, '這次季休處理'); expect([c.status, c.plannedDate]).toEqual(['處理中', '2027-02-01'])
    expect(() => R.reviewDeferred(s, m(), dayjs('2027-02-13'), x.id, '這次季休處理')).toThrow('季休已經結束')
    const y = report(); R.acceptCase(s, m(), T0, y.id); R.deferCase(s, m(), dayjs('2027-02-03'), y.id, { reason: 'x', safe: true }); expect(y.reviewOn).toBe('2027-06-14')
  })
  it('正逆洗依行事曆排 16 週，季休的週不排', () => {
    const t = (id: string) => { const x = s.terms.find((y) => y.id === id)!; return R.termWeeks(x.start, R.offWeeks(x)) }
    expect(R.offWeeks(s.terms.find((x) => x.id === 'T26S3')!)).toEqual(['2027-02-01', '2027-02-08']); expect([t('T26S3').length, t('T26S3')[15], t('T27S1')[15], t('T26S2')[15]]).toEqual([16, '2027-02-15', '2027-06-07', '2026-10-12'])
  })
  it('季末前 14 天每館寄一封，過了沒檢討每週再提醒', () => {
    const c = defer(); defer(); for (const x of s.cases) x.reviewOn = '2027-03-31'; s.mails = []
    R.runRules(s, dayjs('2027-03-16')); expect(s.mails).toHaveLength(0)
    R.runRules(s, dayjs('2027-03-17')); R.runRules(s, dayjs('2027-03-30')); expect(s.mails).toHaveLength(1); expect(s.mails[0].subject).toContain('2 件'); expect(s.mails[0].cc).toEqual(['boss'])
    R.runRules(s, dayjs('2027-04-01')); expect(s.mails).toHaveLength(2); expect(R.overdueReason(c, dayjs('2027-04-01'))).toBe('季末未檢討')
  })
  it('退件依物品統計，不含別館與別季', () => {
    for (const item of ['冷氣', '冷氣', '燈']) { const c = report({ item }); R.acceptCase(s, m(), T0, c.id); if (item === '燈') R.closeUnfixable(s, m(), T0, c.id, '不值得修', 'x'); else R.returnCase(s, m(), T0, c.id, '少量水珠是正常的') }
    const [, now, next] = R.sortedTerms(s)
    expect(R.returnStats(s, m(), now)).toMatchObject([{ item: '冷氣', count: 2, notes: ['少量水珠是正常的'] }]); expect(R.returnStats(s, m(), next)).toEqual([]); expect(R.returnStats(s, u('mg-A01-t'), now)).toEqual([])
  })
  it('第 5 版升級：行政改門市，使用者資料不變', () => {
    const o = structuredClone(seed(T0)); o.version = 5; o.cases = o.cases.filter((c) => !['示範置物櫃', '示範冷氣'].includes(c.item)); o.users.find((x) => x.id === 'st-A02-2')!.name = '北屯行政'; o.cases[0].reporterName = '北屯行政'; o.equipment[1].note = '我填的'
    const n = migrate(o, T0)!; expect(JSON.stringify(n)).not.toContain('屯行政'); expect(n.users.find((x) => x.id === 'st-A02-2')!.name).toBe('北屯門市'); expect(n.equipment[1].note).toBe('我填的'); expect(n.equipment).toHaveLength(o.equipment.length); expect(n.cases).toHaveLength(o.cases.length + 2)
  })
})

describe('請購與核銷', () => {
  const line = { name: '軟管', spec: '', qty: 2, price: 150, partId: 'hose' }
  it('採購流程連動案件；多張單要全部到貨才繼續', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    const mk = () => R.createPurchase(s, m, T0, { kind: '採購單', site: 'A02', caseId: c.id, lines: [line], vendor: '', reason: '更換', followUp: '2026-12-23' })
    const a = mk(), b = mk(); expect(c.status).toBe('採購簽核中')
    for (const p of [a, b]) { R.setPurchaseNo(s, m, T0, p.id, 'N1'); R.decidePurchase(s, m, T0, p.id, true, '2026-12-28') }
    expect(c.status).toBe('待料')
    R.receivePurchase(s, m, T0, a.id); expect(c.status).toBe('待料')
    R.receivePurchase(s, m, T0, b.id); expect(c.status).toBe('處理中')
  })
  it('退回時案件回到處理中並通知維修專員', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    const p = R.createPurchase(s, m, T0, { kind: '採購單', site: 'A02', caseId: c.id, lines: [line], vendor: '', reason: '更換', followUp: '2026-12-23' })
    R.setPurchaseNo(s, m, T0, p.id, 'N1'); R.decidePurchase(s, m, T0, p.id, false, '', '太貴')
    expect(c.status).toBe('處理中'); expect(s.mails.some((x) => x.to.includes('fix') && x.subject.includes('退回'))).toBe(true)
  })
  it('核銷必附發票，且不影響案件狀態', () => {
    const c = report(), m = u('mg-A02-t'); R.acceptCase(s, m, T0, c.id)
    const base = { kind: '核銷單' as const, site: 'A02' as const, caseId: c.id, lines: [line], vendor: '', reason: '更換' }
    expect(() => R.createPurchase(s, m, T0, base)).toThrow('發票')
    expect(R.createPurchase(s, m, T0, { ...base, invoice: 'data:,' }).status).toBe('待核銷'); expect(c.status).toBe('處理中')
  })
  it('員工不能請購', () => { expect(() => R.createPurchase(s, u('st-A02'), T0, { kind: '採購單', site: 'A02', lines: [line], vendor: '', reason: 'x' })).toThrow('只有現場主管') })
})

describe('耗材規格、保養與合約', () => {
  it('耗材規格和用在哪裡一起存，別館的位置不受影響，修改有紀錄', () => {
    const mine = () => s.specs.filter((x) => x.partId === 'led12'), before = mine(), place = { site: 'A02' as const, locationIds: ['A02_大廳櫃台'], place: '', spec: '', verified: true }
    R.savePart(s, u('mg-A02-t'), T0, 'led12', { name: '12cm LED 崁燈', spec: '12W', buyFrom: '' }, [place]); expect(mine()).toHaveLength(before.length + 1); expect(s.parts.find((p) => p.id === 'led12')!.spec).toBe('12W')
    R.savePart(s, u('mg-A02-t'), T0, 'led12', { name: '12cm LED 崁燈', spec: '12W', buyFrom: '' }, []); expect(mine()).toEqual(before)
    expect(s.audits.map((a) => [a.entity, a.action])).toEqual([['specs', '移除'], ['specs', '新增'], ['parts', '修改']])
    expect(() => R.savePart(s, u('mg-A02-t'), T0, undefined, { name: 'x', spec: '', buyFrom: '' }, [{ ...place, site: 'A01' }])).toThrow('權限'); expect(() => R.savePart(s, u('st-A02'), T0, 'led12', { name: 'x', spec: '', buyFrom: '' }, [])).toThrow('權限')
    expect(() => R.savePart(s, u('fix'), T0, undefined, { name: '蓮蓬頭', spec: '', buyFrom: '' }, [])).toThrow('已經有')
  })
  it('月份過了還沒填施作日期才提醒，填了就不提醒；完成後回到既定月份', () => {
    s.tasks = [{ id: 'T', site: 'A02', title: '飲用水檢測', everyMonths: 3, nextDue: '2027-01-01', logs: [] }]
    const n = () => s.mails.length, t = s.tasks[0], st = (d: string) => R.taskState(t, dayjs(d)).text
    expect([st('2026-12-31'), st('2027-01-05'), st('2027-02-01')]).toEqual(['月份未到', '本月要做', '請填施作日期'])
    R.runRules(s, dayjs('2027-01-31')); expect(n()).toBe(0)
    R.runRules(s, dayjs('2027-02-01')); R.runRules(s, dayjs('2027-02-07')); expect(n()).toBe(1); expect(s.mails[0].subject).toContain('請填施作日期')
    expect(() => R.setVisit(s, u('mg-A01-t'), T0, 'T', '2027-02-20')).toThrow('權限'); R.setVisit(s, u('fix'), T0, 'T', '2027-02-20'); expect(s.audits[0].action).toBe('填施作日期')
    R.runRules(s, dayjs('2027-02-10')); R.runRules(s, dayjs('2027-03-10')); expect(n()).toBe(1); expect([st('2027-02-10'), st('2027-02-20')]).toEqual(['已約好', '請登錄完成'])
    R.setVisit(s, u('fix'), T0, 'T'); R.runRules(s, dayjs('2027-02-10')); expect(n()).toBe(2)
    expect(() => R.completeTask(s, u('fix'), dayjs('2027-02-20'), 'T', '2027-02-20', '')).toThrow('附上')
    R.completeTask(s, u('fix'), dayjs('2027-02-20'), 'T', '2027-02-20', '', file); expect([t.nextDue, t.visitOn]).toEqual(['2027-04-01', undefined])
  })
  it('飲用水不合格：立刻通知，每 7 天提醒到約好複驗；複驗合格才結束，每季排程不受影響', () => {
    const f = seed(T0), t = f.tasks.find((x) => x.id === 't12')!, p = f.tasks.find((x) => x.id === 't11')!; Object.assign(f, { tasks: [t], cases: [], washes: [], contracts: [], equipment: [], terms: [], mails: [] }); s = f
    const D = (d: string) => dayjs(d), fix = u('fix'), n = () => f.mails.length, go = (on: string, r?: '合格' | '不合格', note = '') => R.completeTask(f, fix, D(on), 't12', on, note, file, r); t.nextDue = '2027-03-01'; expect([t.recheck, p.recheck]).toEqual([true, undefined])
    expect(() => go('2027-03-10')).toThrow('合格或不合格'); expect(() => go('2027-03-10', '不合格', ' ')).toThrow('哪一台'); expect(t.logs).toHaveLength(0)
    go('2027-03-10', '不合格', '1F 茶水間 RO'); expect([n(), t.nextDue, t.redo]).toEqual([1, '2027-06-01', { at: '2027-03-10', note: '1F 茶水間 RO' }]); expect(f.mails[0]).toMatchObject({ to: ['mg-A02-t', 'mg-A02-s', 'fix'] }); expect(f.mails[0].subject).toContain('不合格，請安排複驗')
    R.runRules(f, D('2027-03-16')); expect(n()).toBe(1); R.runRules(f, D('2027-03-17')); R.runRules(f, D('2027-03-18')); expect([n(), f.mails[0].cc]).toEqual([2, []]); R.runRules(f, D('2027-03-24')); expect([n(), f.mails[0].cc]).toEqual([3, ['boss']])
    expect(() => R.setRedoOn(f, u('mg-A01-t'), T0, 't12', '2027-04-02')).toThrow('權限'); R.setRedoOn(f, fix, D('2027-03-25'), 't12', '2027-04-02'); expect(f.audits[0].action).toBe('填複驗日期'); expect(R.redoState(t, D('2027-04-01')).text).toBe('不合格，已約複驗')
    R.runRules(f, D('2027-04-02')); expect(n()).toBe(3); R.runRules(f, D('2027-04-03')); expect(n()).toBe(4); expect(f.mails[0].subject).toContain('請登錄複驗結果')
    R.saveRow(f, fix, T0, 'tasks', 't', 't12', t.title, 'A02', { note: 'x' } as never); expect(f.tasks[0].redo?.on).toBe('2027-04-02')
    const re = (on: string, r: '合格' | '不合格' | undefined, note = '') => R.completeRedo(f, fix, D(on), 't12', on, r, note, file); expect(() => re('2027-04-03', undefined)).toThrow('合格或不合格'); expect(() => re('2027-04-03', '不合格')).toThrow('哪一台')
    re('2027-04-03', '不合格', '同一台'); const g = () => f.tasks[0]; expect([n(), g().redo]).toEqual([5, { at: '2027-04-03', note: '同一台' }]); R.runRules(f, D('2027-04-10')); expect(n()).toBe(6)
    re('2027-04-12', '合格'); expect([g().redo, g().nextDue, g().logs[0].redo, g().logs[0].result]).toEqual([undefined, '2027-06-01', true, '合格']); R.runRules(f, D('2027-05-20')); expect(n()).toBe(6); expect(() => re('2027-04-12', '合格')).toThrow('沒有等待中')
  })
  it('北屯飲用水從 2027 年 3 月開始驗：3 月前不提醒；第 13 版升級時已登錄或約好的不動', () => {
    const mk = () => { const o = seed(T0); o.version = 13; const t = o.tasks.find((x) => x.id === 't12')!; t.nextDue = '2026-12-01'; return { o, t } }, due = (o: State, id = 't12') => migrate(o, T0)!.tasks.find((x) => x.id === id)!.nextDue
    expect(seed(T0).tasks.find((x) => x.id === 't12')!.nextDue).toBe('2027-03-01'); expect([due(mk().o), due(mk().o, 't02')]).toEqual(['2027-03-01', '2026-12-01'])
    const b = mk(); b.t.visitOn = '2026-12-30'; expect(due(b.o)).toBe('2026-12-01')
    const f = seed(T0); f.tasks = f.tasks.filter((x) => x.id === 't12'); const n = () => f.mails.filter((m) => m.subject.includes('飲用水檢驗')).length; R.runRules(f, dayjs('2027-03-31')); expect(n()).toBe(0); R.runRules(f, dayjs('2027-04-01')); expect(n()).toBe(1)
  })
  it('第 12 版升級：飲用水檢驗改成要登錄合格或不合格，其他項目和自己寫的說明不動', () => {
    const o = seed(T0); o.version = 12; for (const t of o.tasks) delete t.recheck; const g = (x: State, id: string) => x.tasks.find((t) => t.id === id)!
    g(o, 't02').note = '驗大腸桿菌群，每季抽 1 台飲水機。採樣避開星期一。'; g(o, 't12').note = '我寫的'; const n = migrate(o, T0)!
    expect(n.version).toBe(16); expect(n.tasks.filter((t) => t.recheck).map((t) => t.id).sort()).toEqual(['t02', 't12']); expect(g(n, 't02').note).toContain('6 以下'); expect(g(n, 't12').note).toBe('我寫的')
  })
  it('每月的保養晚一個月才做，不會跳過下一個月', () => {
    s.tasks = [{ id: 'T', site: 'A02', title: 't', everyMonths: 1, nextDue: '2027-01-01', logs: [] }]
    R.completeTask(s, u('fix'), dayjs('2027-02-03'), 'T', '2027-02-03', '', file); expect(s.tasks[0].nextDue).toBe('2027-02-01')
  })
  it('次氯酸設備一年一次、過年前做：1 月起每週提醒，填日期就停；做完排到隔年 1 月', () => {
    const f = seed(T0), t = f.tasks.find((x) => x.id === 't16')!; f.tasks = [t]; f.cases = []; f.washes = []; f.contracts = []; f.equipment = f.equipment.filter((e) => e.id !== 'e90'); s = f
    expect([t.everyMonths, t.nextDue]).toEqual([12, '2027-01-01']); const n = () => f.mails.filter((m) => m.subject.includes('次氯酸')).length
    R.runRules(f, dayjs('2026-12-31')); expect(n()).toBe(0); R.runRules(f, dayjs('2027-01-01')); R.runRules(f, dayjs('2027-01-07')); expect(n()).toBe(1); R.runRules(f, dayjs('2027-01-08')); expect(n()).toBe(2)
    R.setVisit(f, u('fix'), T0, 't16', '2027-01-20'); R.runRules(f, dayjs('2027-01-16')); expect(n()).toBe(2)
    R.completeTask(f, u('fix'), dayjs('2027-01-20'), 't16', '2027-01-20', '', file); expect(t.nextDue).toBe('2028-01-01')
  })
  it('第 9 版升級：次氯酸改成一年一次，自己改過的不動；報修人驗收過的案件可以複查', () => {
    const o = seed(T0); o.version = 9; o.cases.forEach((c) => { delete c.reporterClosed })
    for (const id of ['t06', 't16']) Object.assign(o.tasks.find((t) => t.id === id)!, { title: '次氯酸設備保養（月份待確認）', everyMonths: 6, nextDue: '2027-02-01', early: undefined })
    R.saveRow(o, o.users.find((x) => x.id === 'fix')!, T0, 'tasks', 't', 't16', 'x', 'A02', { nextDue: '2027-03-01' } as never)
    const n = migrate(o, T0)!, g = (id: string) => { const t = n.tasks.find((x) => x.id === id)!; return [t.everyMonths, t.nextDue] }
    expect([g('t06'), g('t16')]).toEqual([[12, '2027-01-01'], [6, '2027-03-01']]); expect(n.version).toBe(16); expect(n.cases.some((c) => c.reporterClosed)).toBe(true)
  })
  it('飲水機位置：西屯 3M 兩台、北屯六台、兩館各一台 RO；玻璃屋啟用後才列入', () => {
    const f = seed(T0), at = (id: string, x = f) => R.taskEqs(x, x.tasks.find((t) => t.id === id)!).map((e) => `${e.site}${e.place}`)
    expect(at('t04')).toHaveLength(2); expect(at('t14')).toHaveLength(5); expect(at('t14')).not.toContain('A021F 玻璃屋'); f.equipment.find((e) => e.id === 'e65')!.status = '使用中'; expect(at('t14').sort()).toEqual(['A021F 派對區', 'A021F 玻璃屋', 'A022F 廚房', 'A022F 總部辦公室', 'A02池區內', 'A02門市大廳']); expect([at('t07'), at('t17')]).toEqual([['A011F 茶水間'], ['A02茶水間']]); expect(R.taskActive(f, f.tasks.find((t) => t.id === 't14')!)).toBe(true)
  })
  it('第 11 版升級：保養分大品項、改名稱；自己新增的和約好的日期都保留', () => {
    const o = seed(T0) as any; o.version = 11; for (const t of o.tasks) { delete t.group; delete t.note }
    Object.assign(o.tasks.find((t: any) => t.id === 't04'), { title: '樹脂濾材更換', visitOn: '2027-01-08' }); o.tasks.find((t: any) => t.id === 't01').title = '泳池水質檢測'; o.tasks.push({ id: 'mine', site: 'A01', title: '我的保養', everyMonths: 1, nextDue: '2027-01-01', logs: [] })
    const n = migrate(o, T0)!, g = (id: string) => n.tasks.find((t) => t.id === id)!
    expect(g('t04')).toMatchObject({ title: '3M 樹脂濾心更換', group: '飲水機濾心', visitOn: '2027-01-08' }); expect(g('t01')).toMatchObject({ title: '泳池水檢驗', group: '水質檢測' }); expect(R.taskGroup(g('mine'))).toBe('我的保養')
    expect(new Set(n.tasks.map(R.taskGroup))).toEqual(new Set(['水質檢測', '清潔用品', '飲水機濾心', '次氯酸設備', '我的保養']))
  })
  it('第 10 版升級：玻璃屋停用、西屯 RO 補樓層；使用者改過的不動', () => {
    const mk = () => { const o = seed(T0); o.version = 10; const g = (id: string) => o.equipment.find((e) => e.id === id)!; g('e60').place = '茶水間'; g('e65').status = '使用中'; return o }
    const a = migrate(mk(), T0)!, o = mk(); R.saveRow(o, o.users.find((x) => x.id === 'fix')!, T0, 'equipment', 'e', 'e65', '飲水機', 'A02', { note: '已啟用' } as never); const b = migrate(o, T0)!
    const g = (s: State, id: string) => s.equipment.find((e) => e.id === id)!; expect([g(a, 'e60').place, g(a, 'e65').status, g(b, 'e65').status, g(b, 'e65').note]).toEqual(['1F 茶水間', '停用', '使用中', '已啟用'])
  })
  it('第 8 版升級：填過施作日期的保養也會帶入新的飲水機', () => {
    const o = seed(T0) as any; o.version = 8; o.equipment = o.equipment.filter((e: any) => e.id !== 'e63'); for (const t of o.tasks) { t.equipmentId = t.equipmentIds?.[0]; delete t.equipmentIds }
    R.setVisit(o, o.users.find((x: any) => x.id === 'fix'), T0, 't04', '2027-01-08'); const t = migrate(o, T0)!.tasks.find((x) => x.id === 't04')!; expect([t.visitOn, t.equipmentIds]).toEqual(['2027-01-08', ['e9', 'e63']])
  })
  it('既定月份照年度廠商週期表；第 7 版升級保留使用者改過的保養', () => {
    const f = seed(T0), due = (id: string, x = f) => x.tasks.find((t) => t.id === id)!.nextDue.slice(0, 7)
    expect(['t02', 't04', 't05', 't07', 't15', 't17'].map((x) => due(x))).toEqual(['2026-12', '2027-01', '2027-01', '2027-07', '2027-04', '2027-10'])
    const o = seed(T0); o.version = 7; o.tasks = o.tasks.filter((t) => !t.title.startsWith('RO')); o.equipment = o.equipment.filter((e) => !['e60', 'e61', 'e62'].includes(e.id)); o.equipment.forEach((e) => { delete e.filter })
    o.tasks.find((t) => t.id === 't04')!.nextDue = '2026-12-30'; R.saveRow(o, o.users.find((x) => x.id === 'fix')!, T0, 'tasks', 't', 't05', '我改的', 'A01', { title: '我改的', nextDue: '2027-03-15' } as never)
    o.tasks.push({ id: 'mine', site: 'A01', title: '自己加的', everyMonths: 2, nextDue: '2027-02-10', logs: [] }); o.washes = [{ id: 'z', site: 'A02', term: '我的季', no: 1, start: '2026-12-14', tanks: ['A'] }]
    const n = migrate(o, T0)!; expect([due('t04', n), due('t05', n), due('mine', n), due('t07', n)]).toEqual(['2027-01', '2027-03', '2027-02', '2027-07']); expect(n.tasks.find((t) => t.id === 't05')!.title).toBe('我改的')
    expect(n.equipment.filter((e) => e.filter === 'RO 逆滲透').map((e) => e.site).sort()).toEqual(['A01', 'A02']); expect(n.washes.filter((w) => w.site === 'A02')).toHaveLength(1)
    expect(n.cases.filter((c) => c.status === '暫緩').every((c) => n.terms.some((t) => t.id === c.reviewTerm))).toBe(true)
  })
  it('合約 60、30 天各提醒一次，續約後停止', () => {
    s.contracts = [{ id: 'C', site: 'A02', title: '水質檢測', vendorId: 'v1', start: '2026-07-01', end: '2027-03-01' }]
    R.runRules(s, dayjs('2027-01-01')); R.runRules(s, dayjs('2027-01-02')); expect(s.mails).toHaveLength(1)
    R.runRules(s, dayjs('2027-01-31')); expect(s.mails).toHaveLength(2)
    R.renewContract(s, u('fix'), T0, 'C', '2027-03-02', '2028-03-01', file); R.runRules(s, dayjs('2027-03-10')); expect(s.mails).toHaveLength(2)
  })
})

describe('廠商聯絡方式、檢驗報告、報價單、信件連結', () => {
  const V = (contacts: any[]) => ({ name: 'X', trade: '水電', note: '', contacts })
  it('聯絡方式可以多筆，空白的不存，格式錯誤擋下', () => {
    const save = (c: any[]) => R.saveVendor(s, u('fix'), T0, undefined, V(c))
    save([{ kind: 'Line', value: ' abc ' }, { kind: '電話', value: '04-1234-5678#12', who: '窗口' }, { kind: 'E-mail', value: '' }]); const v = s.vendors.at(-1)!
    expect(v.contacts).toEqual([{ kind: 'Line', value: 'abc' }, { kind: '電話', value: '04-1234-5678#12', who: '窗口' }]); expect(v.contacts.map(R.contactHref)).toEqual([undefined, 'tel:0412345678'])
    expect(() => save([{ kind: 'E-mail', value: 'abc' }])).toThrow('E-mail'); expect(() => save([{ kind: '手機', value: '09' }])).toThrow('不完整'); expect(() => R.saveVendor(s, u('st-A02'), T0, undefined, V([]))).toThrow('權限')
    expect(R.contactHref({ kind: 'Line', value: 'javascript:alert(1)' })).toBeUndefined(); expect(R.contactHref({ kind: 'Line', value: 'https://line.me/ti/p/x' })).toBe('https://line.me/ti/p/x')
  })
  it('第 14 版升級：原本填的聯絡方式和修改紀錄都保留', () => {
    const o = seed(T0) as any; o.version = 14; delete o.quotes; delete o.inspections; for (const v of o.vendors) { delete v.contacts; v.contact = '' }; o.vendors[1].contact = '找小美'
    o.audits = [{ id: 'A', at: '', by: 'x', entity: 'vendors', targetId: 'v2', name: '', action: '修改', changes: [{ key: 'contact', before: '', after: '找小美' }] }]; o.tasks.find((t: any) => t.id === 't12').nextDue = '2027-01-01'
    const n = migrate(o, T0)!; expect([n.version, n.vendors[0].contacts, n.vendors[1].contacts, n.quotes, n.inspections]).toEqual([16, [], [{ kind: '其他', value: '找小美' }], [], []]); expect(n.tasks.find((t) => t.id === 't12')!.nextDue).toBe('2027-01-01')
    R.restoreChange(n, n.users.find((x) => x.id === 'fix')!, T0, 'A'); expect(n.vendors[1].contacts).toEqual([])
  })
  it('第 15 版升級：烘焙據點改成波淘，自己改過的名稱不動', () => {
    const mk = (site: string) => { const o = seed(T0); o.version = 15; o.sites.find((x) => x.id === 'BK')!.name = site; o.users.find((x) => x.id === 'st-BK')!.name = '烘焙據點同仁'; const n = migrate(o, T0)!; return [n.version, n.sites.find((x) => x.id === 'BK')!.name, n.users.find((x) => x.id === 'st-BK')!.name] }
    expect(mk('烘焙據點')).toEqual([16, '波淘', '波淘同仁']); expect(mk('我的名稱')[1]).toBe('我的名稱')
  })
  it('已採樣等報告；補登舊報告不動排程、不寄信，複驗提醒也不會重寄', () => {
    const f = seed(T0); f.tasks = f.tasks.filter((t) => t.id === 't02'); f.mails = []; const t = f.tasks[0], fix = u('fix'), D = dayjs
    R.setVisit(f, fix, T0, 't02', '2026-12-22'); expect(R.taskState(t, D('2026-12-21')).text).toBe('已約好'); expect(R.taskState(t, D('2026-12-28')).text).toBe('已採樣，等報告')
    expect([R.guessReport(t, '2026-09-17'), R.guessReport(t, '2026-12-22')]).toEqual(['past', 'next'])
    R.addPastReport(f, fix, T0, 't02', '2026-03-27', '不合格', 'x', file); R.addPastReport(f, fix, T0, 't02', '2026-09-17', '合格', '', file); expect([t.nextDue, t.visitOn, t.redo, f.mails.length, t.logs.map((l) => l.doneOn)]).toEqual(['2026-12-01', '2026-12-22', undefined, 0, ['2026-09-17', '2026-03-27']])
    expect(() => R.addPastReport(f, fix, T0, 't02', '2026-06-30', undefined, '', file)).toThrow('合格或不合格'); expect(() => R.addPastReport(f, u('mg-A02-t'), T0, 't02', '2026-06-30', '合格', '', file)).toThrow('權限')
    R.completeTask(f, fix, D('2026-12-28'), 't02', '2026-12-22', '茶水間', file, '不合格'); expect([t.nextDue, R.guessReport(t, '2026-12-29')]).toEqual(['2027-03-01', 'redo']); const n = () => f.mails.filter((m) => m.subject.includes('複驗')).length
    R.runRules(f, D('2027-01-05')); const k = n(); R.addPastReport(f, fix, D('2027-01-05'), 't02', '2026-06-30', '合格', '', file); R.runRules(f, D('2027-01-05')); expect(n()).toBe(k)
  })
  it('泳池水填不合格只留紀錄，不會要求複驗', () => {
    const f = seed(T0), t = f.tasks.find((x) => x.id === 't01')!; f.mails = []; R.completeTask(f, u('fix'), T0, 't01', '2026-12-20', '總菌落數過高', file, '不合格'); expect([t.redo, f.mails.length, t.logs[0].result]).toEqual([undefined, 0, '不合格'])
    R.saveInspection(f, u('mg-A01-t'), T0, undefined, { site: 'A01', title: '水塔', doneOn: '2026-12-21', note: '', file }); expect(R.allReports(f).map((x) => x.title)).toEqual(['水塔', '泳池水檢驗'])
    expect(() => R.saveInspection(f, u('mg-A01-t'), T0, undefined, { site: 'A02', title: '水塔', doneOn: '2026-12-21', note: '', file })).toThrow('權限')
  })
  it('報價單：可跨館，只有管得到所有館的人能改；別館主管看不到', () => {
    const q = (o: any = {}, by = 'fix', id?: string) => R.saveQuote(s, u(by), T0, id, { sites: ['A01', 'A02'], title: '水質', vendorId: 'v1', quotedOn: '2026-12-01', status: '待簽回', note: '', ...o }); s.quotes = []; q(); const x = s.quotes[0]
    expect([R.canSeeQuote(u('mg-A01-t'), x), R.canEditQuote(u('mg-A01-t'), x), R.canSeeQuote(u('st-A01'), x)]).toEqual([true, false, false]); expect(() => q({ sites: ['A01'] }, 'mg-A01-t', x.id)).toThrow('權限')
    expect(() => q({ status: '已簽回' }, 'fix', x.id)).toThrow('簽回日'); q({ status: '已簽回', signedOn: '2026-12-20' }, 'fix', x.id); expect(s.quotes).toHaveLength(1); expect(x.signedOn).toBe('2026-12-20'); expect(() => q({ validUntil: '2026-11-01' })).toThrow('有效期限')
    const a = s.audits[0]; expect([a.sites, R.canRestore(s, u('mg-A01-t'), a.id), R.canRestore(s, u('fix'), a.id)]).toEqual([['A01', 'A02'], false, true])
    const c = report(); expect(() => q({ sites: ['A01'], caseId: c.id })).toThrow('據點不同')
  })
  it('信件連結：受理和處理的人直接進維修單，報修員工進進度頁；沒有案件的信沒有按鈕', () => {
    const c = report(), m = s.mails[0]; for (const id of m.to) expect(R.mailLink(s, m, id)?.path).toBe(`/cases/${c.id}`)
    R.acceptCase(s, u('mg-A02-t'), T0, c.id); const a = s.mails[0]; expect(a.to).toContain('st-A02'); expect(R.mailLink(s, a, 'st-A02')?.path).toBe(R.trackLink(c)); expect(R.mailLink(s, a, 'mg-A02-s')?.path).toBe(`/cases/${c.id}`)
    R.escalateCase(s, u('mg-A02-t'), T0, c.id, 'x', 'y'); expect(s.mails[0].to).toEqual(['fix']); expect(R.mailLink(s, s.mails[0], 'fix')?.path).toBe(`/cases/${c.id}`); expect(R.mailLink(s, { ...m, caseId: undefined }, 'fix')).toBeUndefined()
  })
})

describe('維修單進度條', () => {
  const st = (c: any) => R.caseSteps(s, c).map((x) => `${x.title}:${x.state}`), fix = () => u('fix'), mg = () => u('mg-A02-t')
  const done = (by: User, id: string) => R.completeCase(s, by, T0, id, { resolution: 'x', completedOn: '2026-12-21', category: '衛浴', used: [], ...FIX })
  it('主管自己處理是 5 關，人和日期正確', () => {
    const c = report(); expect(st(c)).toEqual(['報修:done', '主管受理:now', '維修:wait', '驗收:wait', '結案:wait']); R.acceptCase(s, mg(), T0, c.id); expect(R.caseSteps(s, c)[1]).toMatchObject({ who: '北屯教學主管', when: '12/21' }); expect(st(c)[2]).toBe('維修中:now')
    done(mg(), c.id); expect(R.caseSteps(s, c)[3]).toMatchObject({ state: 'now', when: '12/28 前' }); R.verifyCase(s, u('st-A02'), T0, c.id); expect(st(c)).toEqual(['報修:done', '主管受理:done', '維修:done', '驗收:done', '結案:done'])
    R.reopenCase(s, u('st-A02'), T0, c.id, '還漏'); expect(st(c)).toEqual(['報修:done', '主管受理:done', '維修中:now', '驗收:wait', '結案:wait'])
  })
  it('轉專員、請購才多出那兩關；轉單後受理的人不會變成專員', () => {
    const c = report(); R.acceptCase(s, mg(), T0, c.id); R.escalateCase(s, mg(), T0, c.id, 'x', 'y'); expect(st(c)[2]).toBe('專員評估:now'); expect(R.caseSteps(s, c)[1].who).toBe('北屯教學主管')
    R.assessCase(s, fix(), T0, c.id, 'x', '2026-12-25'); const p = R.createPurchase(s, fix(), T0, { kind: '採購單', site: 'A02', caseId: c.id, lines: [{ name: 'a', spec: '', qty: 1, price: 1 }], vendor: '', reason: 'x', followUp: '2026-12-24' }); expect(st(c)).toEqual(['報修:done', '主管受理:done', '專員評估:done', '採購簽核:now', '維修:wait', '驗收:wait', '結案:wait'])
    R.setPurchaseNo(s, fix(), T0, p.id, 'N1'); R.decidePurchase(s, fix(), T0, p.id, true, '2026-12-28'); expect(R.caseSteps(s, c).slice(3, 5)).toMatchObject([{ state: 'done', when: '12/21' }, { title: '維修中', state: 'now', who: '待料', when: '12/28 追蹤' }])
  })
  it('退件、不修、暫緩、沒人受理、逾期自動結案都寫明；目前這一關最多一個', () => {
    const a = report(); R.returnCase(s, mg(), T0, a.id, '正常'); expect(R.caseSteps(s, a).at(-1)).toMatchObject({ title: '退件', state: 'stop', who: '北屯教學主管' }); expect(st(a)).toHaveLength(3)
    const b = report(); R.acceptCase(s, mg(), T0, b.id); R.closeUnfixable(s, mg(), T0, b.id, '不值得修', 'x'); expect(R.caseSteps(s, b).at(-1)).toMatchObject({ title: '不修，結案', state: 'stop', who: '北屯教學主管' })
    const d = report({ urgent: true }); R.runRules(s, T0.add(25, 'hour')); expect(st(d).slice(1, 3)).toEqual(['主管受理:skip', '專員評估:now'])
    const e = report(); R.acceptCase(s, mg(), T0, e.id); done(mg(), e.id); R.runRules(s, T0.add(8, 'day')); expect(st(e).slice(3)).toEqual(['驗收:skip', '結案:done'])
    const f = seed(T0); for (const c of f.cases) { const l = R.caseSteps(f, c); expect(l.filter((x) => x.state === 'now').length).toBe(R.isOpen(c) ? 1 : 0); expect(JSON.stringify(l)).not.toMatch(/undefined|Invalid/) }
    expect(R.caseSteps(f, f.cases.find((c) => c.status === '暫緩')!).some((x) => x.title === '暫緩' && x.state === 'now')).toBe(true)
  })
})

describe('免登入進度頁的進度條', () => {
  it('關卡和維修單一樣，但不帶處理人姓名和採購單號', () => {
    s.users.forEach((x, i) => { if (x.role !== 'staff') x.name = `機密${i}` })
    const mg = u('mg-A02-t'), fix = u('fix'), c = report(), who = () => R.publicSteps(s, c).map((x) => x.who)
    const safe = () => { expect(JSON.stringify(R.publicSteps(s, c))).not.toMatch(/機密|ME-777/); expect(R.publicSteps(s, c).map((x) => [x.key, x.state])).toEqual(R.caseSteps(s, c).map((x) => [x.key, x.state])) }
    safe(); R.acceptCase(s, mg, T0, c.id); safe(); expect(who().slice(1, 3)).toEqual(['現場主管', '現場主管'])
    R.escalateCase(s, mg, T0, c.id, 'x', 'y'); safe(); expect(who().slice(1, 3)).toEqual(['現場主管', '等維修專員']); R.assessCase(s, fix, T0, c.id, 'x', '2026-12-25'); safe()
    const p = R.createPurchase(s, fix, T0, { kind: '採購單', site: 'A02', caseId: c.id, lines: [{ name: 'a', spec: '', qty: 1, price: 1 }], vendor: '', reason: 'x', followUp: '2026-12-24' }); R.setPurchaseNo(s, fix, T0, p.id, 'ME-777'); expect(JSON.stringify(R.caseSteps(s, c))).toMatch('ME-777'); safe()
    R.decidePurchase(s, fix, T0, p.id, true, '2026-12-28'); R.receivePurchase(s, fix, T0, p.id); safe()
    R.completeCase(s, fix, T0, c.id, { resolution: 'x', completedOn: '2026-12-21', category: '衛浴', used: [], ...FIX }); safe(); expect(who()[5]).toBe('等你確認')
    R.verifyCase(s, mg, T0, c.id); safe(); expect(who()[5]).toBe('現場主管')
    const d = report(); R.returnCase(s, mg, T0, d.id, '正常'); expect(R.publicSteps(s, d).at(-1)!.who).toBe('現場主管'); d.events = []; expect(R.publicSteps(s, d).at(-1)!.who).toBeUndefined()
  })
})

describe('報修表匯入', () => {
  const row = (o: Partial<SheetRow> = {}): SheetRow => ({ no: 279, at: '2026-12-15T18:48:11+08:00', date: '2026-12-15', who: 'AA', site: '北屯館', place: '淋浴間', item: '木棧道', desc: '木板破裂(緊急)', fixer: '', state: '', how: '', plan: '', kind: '', ...o }), sheet = (rows: SheetRow[], at = 't1') => ({ at, rows })
  it('展示案件換成實際資料，自己新增的保留；重複編號不會互相蓋掉', () => {
    const mine = report(); s = applySheet(s, sheet([row(), row({ no: 50, date: '2025-08-02', at: undefined, state: '已修復', fixer: 'LE', how: '好了' }), row({ no: 50, date: '2025-08-02', at: undefined, state: '待木工', fixer: 'JK' }), row({ site: '不明' })]))
    expect(s.cases.map((c) => c.id).sort()).toEqual([mine.id, 'A02-2612-F279', 'A02-2508-F50', 'A02-2508-F50-2'].sort()); expect(s.purchases).toHaveLength(0); expect(s.equipment.some((e) => e.id === 'e90')).toBe(false); expect(s.washes.some((w) => w.done)).toBe(false)
    const [a, b, w] = ['A02-2612-F279', 'A02-2508-F50', 'A02-2508-F50-2'].map((id) => s.cases.find((c) => c.id === id)!)
    expect(a).toMatchObject({ status: '待受理', urgent: true, reporterName: 'AA' }); expect(b).toMatchObject({ status: '已結案', resolution: '好了' }); expect(w.status).toBe('待廠商'); expect(R.placeOf(s, a)).toBe('淋浴間')
    expect(R.caseSteps(s, b).map((x) => [x.title, x.state, x.who])).toEqual([['報修', 'done', 'AA'], ['主管受理', 'skip', '原表單沒有紀錄'], ['維修', 'done', 'LE'], ['驗收', 'skip', '原表單沒有紀錄'], ['結案', 'done', undefined]])
    expect(R.canReopen(u('boss'), b, T0)).toBe(false); expect(R.caseCost(s, b.id)).toBe(0)
  })
  it('沒處理過的不催辦也不自動轉單；Excel 沒變保留本機處理，變了以 Excel 為準', () => {
    s = applySheet(s, sheet([row()])); const id = 'A02-2612-F279', n = s.mails.length; R.runRules(s, T0.add(20, 'day')); expect(s.cases[0].status).toBe('待受理'); expect(s.mails.slice(0, s.mails.length - n).some((m) => m.caseId === id)).toBe(false); expect(R.overdueReason(s.cases[0], T0.add(20, 'day'))).toBe('逾時未受理')
    expect(applySheet(s, sheet([row()]))).toBe(s)
    R.acceptCase(s, u('mg-A02-t'), T0, id); s = applySheet(s, sheet([row(), row({ no: 280 })], 't2')); expect(s.cases.find((c) => c.id === id)!.status).toBe('處理中'); expect(s.cases).toHaveLength(2)
    s = applySheet(s, sheet([row({ state: '已修復', fixer: 'LE' })], 't3')); expect(s.cases.map((c) => [c.id, c.status])).toEqual([[id, '已結案']])
    expect(applySheet(s, sheet([], 't4'))).toBe(s)
  })
})
