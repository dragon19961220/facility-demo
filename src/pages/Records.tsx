import { App, Button, Select, Table, Tabs } from 'antd'
import { useState } from 'react'
import * as R from '../rules'
import { useStore } from '../store'
import { Audit, AuditEntity, SeasonSetting, SiteId, Sop, Standard, State, VendorContact } from '../types'
import { DayInput, downloadCsv, Empty, fmt, fmtDay, Head, money, openCase, Pill, SiteSelect } from '../ui'
import dayjs from 'dayjs'

const ENTITY: Record<AuditEntity, string> = { equipment: '設備', specs: '耗材位置', parts: '耗材規格', vendors: '廠商', contracts: '合約', tasks: '保養項目', cases: '案件花費', quotes: '報價單', inspections: '檢驗報告' }
const FIELD: Record<string, string> = { name: '名稱', site: '據點', locationId: '區域', locationIds: '區域', place: '細部位置', category: '類別', brand: '品牌', model: '型號', serial: '序號', refrigerant: '冷媒', warrantyUntil: '保固到期日', vendorId: '廠商', equipmentIds: '對應設備', group: '大品項', equipmentId: '對應設備', partIds: '適用耗材', partId: '對應耗材', note: '備註', verified: '已確認', status: '使用狀態', boughtOn: '購入日', price: '購入價格', photos: '照片', standards: '標準值', settings: '季節設定', sops: 'SOP', kind: '項目', buyFrom: '購買處', spec: '規格', trade: '類別', contacts: '聯絡方式', sites: '據點', quotedOn: '報價日', validUntil: '有效期限', amount: '金額', signedOn: '簽回日', caseId: '維修單', file: '檔案', doneOn: '採樣日', result: '結果', by: '登錄人', title: '名稱', everyMonths: '週期', unit: '週期單位', nextDue: '既定月份／下次日期', visitOn: '施作日期', early: '當月就提醒', recheck: '要登錄合格或不合格', redo: '複驗', filter: '過濾系統', labor: '工錢', material: '材料費' }
function show(s: State, key: string, v: unknown): string {
  if (v === undefined || v === null || v === '') return '（空白）'
  if (key === 'standards') return (v as Standard[]).map((x) => `${x.item}：${x.range}`).join('\n') || '（空白）'
  if (key === 'settings') return (v as SeasonSetting[]).map((x) => `${x.item}：夏 ${x.summer || '—'}／冬 ${x.winter || '—'}`).join('\n') || '（空白）'
  if (key === 'sops') return (v as Sop[]).map((x) => `【${x.title}】\n${x.steps.map((t, i) => `${i + 1}. ${t}`).join('\n')}${x.caution ? `\n注意：${x.caution}` : ''}`).join('\n') || '（空白）'
  if (key === 'redo') { const x = v as { note: string; on?: string }; return x.on ? `${fmtDay(x.on)} 複驗` : '還沒約日期' }
  if (key === 'contacts') return (v as VendorContact[]).map((x) => `${x.kind}：${x.value}${x.who ? `（${x.who}）` : ''}`).join('\n') || '（空白）'
  if (key === 'sites') return (v as SiteId[]).map((x) => R.siteOf(s, x).name).join('、')
  if (key === 'file') return (v as { name: string }).name
  if (key === 'photos') return `${(v as string[]).length} 張`
  if (key === 'partIds') return (v as string[]).map((x) => R.partName(s, x)).join('、') || '（空白）'
  if (key === 'locationIds') return (v as string[]).map((x) => R.locName(s, x)).join('、')
  if (key === 'partId') return R.partName(s, v as string)
  if (key === 'locationId') return R.locName(s, v as string)
  if (key === 'site') return R.siteOf(s, v as SiteId)?.name ?? String(v)
  if (key === 'vendorId') return s.vendors.find((x) => x.id === v)?.name ?? String(v)
  if (key === 'equipmentIds') return (v as string[]).map((x) => { const e = s.equipment.find((q) => q.id === x); return e ? `${e.name}（${R.placeOf(s, e)}）` : x }).join('、') || '（空白）'
  if (key === 'equipmentId') return s.equipment.find((x) => x.id === v)?.name ?? String(v)
  return typeof v === 'boolean' ? (v ? '是' : '否') : String(v)
}
/** SOP 整份很長，只列有變動的那幾份 */
const trim = (c: Audit['changes'][number]) => {
  if (c.key !== 'sops') return c
  const b = (c.before ?? []) as Sop[], a = (c.after ?? []) as Sop[], eq = (x: Sop, l: Sop[]) => l.some((y) => JSON.stringify(y) === JSON.stringify(x))
  return { ...c, before: b.filter((x) => !eq(x, a)), after: a.filter((x) => !eq(x, b)) }
}
const changeText = (s: State, a: Audit) => a.changes.map(trim).map((c) => `${FIELD[c.key] ?? c.key}：${show(s, c.key, c.before)} → ${show(s, c.key, c.after)}`).join('\n')

export function Records() {
  const { state: s, user, now, act } = useStore(); const { modal } = App.useApp()
  const [site, setSite] = useState<SiteId>(), [range, setRange] = useState('year'), [a, setA] = useState<string>(), [b, setB] = useState<string>(), [by, setBy] = useState('equipment')
  const y = now.year(), today = now.format('YYYY-MM-DD')
  const [from, to] = range === 'year' ? [`${y}-01-01`, today] : range === 'last' ? [`${y - 1}-01-01`, `${y - 1}-12-31`] : range === 'm12' ? [now.subtract(1, 'year').add(1, 'day').format('YYYY-MM-DD'), today] : [a ?? '0000', b ?? '9999']
  const day = (iso: string) => dayjs(iso).format('YYYY-MM-DD'), inR = (d: string) => d >= from && d <= to, ok = (x?: SiteId) => !x ? !site : R.canManageSite(user, x) && (!site || x === site), nm = (x: SiteId) => R.siteOf(s, x).name
  const label = range === 'custom' ? `${a ? fmtDay(a) : '最早'}～${b ? fmtDay(b) : '最新'}` : `${fmtDay(from)}～${fmtDay(to)}`

  const costs = R.costEntries(s).filter((x) => ok(x.site) && inR(x.date)), total = costs.reduce((n, x) => n + x.amount, 0)
  const keyOf = (x: R.Cost) => by === 'site' ? x.site : by === 'vendor' ? x.vendor : by === 'month' ? x.date.slice(0, 7) : x.equipmentId ?? ''
  const groups = [...costs.reduce((m, x) => m.set(keyOf(x), [...(m.get(keyOf(x)) ?? []), x]), new Map<string, R.Cost[]>())].map(([k, l]) => {
    const e = by === 'equipment' ? s.equipment.find((q) => q.id === k) : undefined
    const life = e ? R.costEntries(s).filter((x) => x.equipmentId === e.id).reduce((n, x) => n + x.amount, 0) : 0
    return { k: k || 'none', name: by === 'site' ? nm(k as SiteId) : by === 'equipment' ? (e ? `${nm(e.site)} ${e.name}` : '沒有對應設備') : k, count: new Set(l.map((x) => x.caseId ?? x)).size, amount: l.reduce((n, x) => n + x.amount, 0), price: e?.price, life }
  }).sort((p, q) => by === 'month' ? q.k.localeCompare(p.k) : q.amount - p.amount)

  const cases = s.cases.filter((c) => ok(c.site) && inR(day(c.createdAt))), audits = s.audits.filter((x) => (x.sites ? x.sites.some(ok) : x.site ? ok(x.site) : true) && inR(day(x.at)))
  const sections: { title: string; head: string[]; rows: (string | number)[][] }[] = [
    { title: '維修案件', head: ['維修單號', '據點', '位置', '物品', '狀況', '報修人', '報修日', '負責人', '狀態', '處理方式', '完成日', '驗收', '主管複查', '花費'], rows: cases.map((c) => [c.id, nm(c.site), R.placeOf(s, c), c.item, c.desc, c.reporterName, fmtDay(c.createdAt), c.assigneeId ? R.userName(s, c.assigneeId) : '', c.status, R.outcome(c), c.completedOn ? fmtDay(c.completedOn) : '', c.autoClosed ? '逾期自動結案' : c.verifiedBy ?? '', c.recheckedBy ?? '', R.caseCost(s, c.id)]) },
    { title: '定期保養完成紀錄', head: ['據點', '項目', '完成日', '結果', '登錄人', '說明', '附件'], rows: s.tasks.filter((t) => ok(t.site)).flatMap((t) => t.logs.filter((l) => inR(l.doneOn)).map((l) => [nm(t.site), `${t.title}${l.redo ? '（複驗）' : ''}`, fmtDay(l.doneOn), l.result ?? '', l.by, l.note, l.file.name])) },
    { title: '目前逾期的保養', head: ['據點', '項目', '應完成日'], rows: s.tasks.filter((t) => ok(t.site) && R.taskActive(s, t) && R.taskDue(t) < today).map((t) => [nm(t.site), t.title, fmtDay(R.taskDue(t))]) },
    { title: '正逆洗紀錄', head: ['據點', '季別', '週次', '過濾桶', '完成日', '登錄人', 'pH', '檸檬酸（g）'], rows: s.washes.filter((w) => ok(w.site) && w.done && inR(w.done.on)).map((w) => [nm(w.site), w.term, w.no, w.tanks.join('、'), fmtDay(w.done!.on), w.done!.by, w.done!.ph ?? '', w.done!.acid ?? '']) },
    { title: '合約', head: ['據點', '合約', '廠商', '起始日', '到期日', '檔案'], rows: s.contracts.filter((c) => ok(c.site) && c.start <= to && c.end >= from).map((c) => [nm(c.site), c.title, s.vendors.find((v) => v.id === c.vendorId)?.name ?? '', fmtDay(c.start), fmtDay(c.end), c.file?.name ?? '未上傳']) },
    { title: '其他檢驗報告', head: ['據點', '檢驗名稱', '採樣日', '結果', '登錄人', '說明', '附件'], rows: s.inspections.filter((x) => ok(x.site) && inR(x.doneOn)).map((x) => [nm(x.site), x.title, fmtDay(x.doneOn), x.result ?? '', x.by, x.note, x.file.name]) },
    { title: '報價單', head: ['據點', '報價內容', '廠商', '報價日', '有效期限', '金額', '狀態', '簽回日', '維修單號', '檔案'], rows: s.quotes.filter((q) => q.sites.some(ok) && inR(q.quotedOn)).map((q) => [q.sites.map(nm).join('、'), q.title, s.vendors.find((v) => v.id === q.vendorId)?.name ?? '', fmtDay(q.quotedOn), q.validUntil ? fmtDay(q.validUntil) : '', q.amount ?? '', q.status, q.signedOn ? fmtDay(q.signedOn) : '', q.caseId ?? '', q.file?.name ?? '未上傳']) },
    { title: '請購與核銷', head: ['編號', '類型', '據點', '日期', '品項', '廠商', '採購／核銷單號', '維修單號', '狀態', '金額'], rows: s.purchases.filter((p) => ok(p.site) && inR(day(p.createdAt))).map((p) => [p.id, p.kind, nm(p.site), fmtDay(p.createdAt), p.lines.map((l) => l.name).join('、'), p.vendor, p.meNo ?? '', p.caseId ?? '', p.status, R.purchaseTotal(p)]) },
    { title: '設備清單（今日現況）', head: ['據點', '位置', '設備', '品牌型號', '序號', '狀態', '購入日', '保固到期', '資料'], rows: s.equipment.filter((e) => ok(e.site)).map((e) => [nm(e.site), R.placeOf(s, e), e.name, [e.brand, e.model].filter(Boolean).join(' '), e.serial, e.status, e.boughtOn ? fmtDay(e.boughtOn) : '', e.warrantyUntil ? fmtDay(e.warrantyUntil) : '', e.verified ? '已確認' : '待確認']) },
    { title: '資料修改紀錄', head: ['時間', '修改人', '類別', '對象', '動作', '內容'], rows: audits.map((x) => [fmt(x.at), x.by, ENTITY[x.entity], x.name, x.action, changeText(s, x)]) },
  ]
  const csv = () => downloadCsv('稽核資料', [['期間', label], ['據點', site ? nm(site) : '全部可查看的據點'], ['匯出人', user.name], ['匯出時間', fmt(now.toISOString())], ...sections.flatMap((x) => [[], [`【${x.title}】共 ${x.rows.length} 筆`], x.head, ...x.rows])])
  const undo = (x: Audit) => modal.confirm({ title: `要把「${x.name}」改回修改前的內容嗎？`, content: '復原這個動作也會留下紀錄。', okText: '復原', cancelText: '取消', onOk: () => { act((d, u, t) => R.restoreChange(d, u, t, x.id), '已復原') } })

  return <>
    <Head title="花費與稽核" sub="查維修花費、匯出稽核資料、看誰改過什麼。" />
    <section className="card"><div className="filters noprint"><SiteSelect all manage value={site} onChange={setSite} /><Select aria-label="期間" value={range} onChange={setRange} options={[{ value: 'year', label: '今年' }, { value: 'last', label: '去年' }, { value: 'm12', label: '最近 12 個月' }, { value: 'custom', label: '自訂期間' }]} />{range === 'custom' && <><label>從<DayInput value={a} onChange={setA} /></label><label>到<DayInput value={b} onChange={setB} /></label></>}</div>
      <Tabs items={[
        { key: 'cost', label: '維修花費', children: <><p style={{ marginTop: 0 }}>{label}，合計 <b style={{ fontSize: 24 }} className="num">{money(total)}</b> 元</p>
          <div className="filters"><Select aria-label="統計方式" value={by} onChange={setBy} options={[{ value: 'equipment', label: '依設備' }, { value: 'site', label: '依據點' }, { value: 'vendor', label: '依廠商' }, { value: 'month', label: '依月份' }]} /><Button disabled={!groups.length} onClick={() => downloadCsv('維修花費', [['項目', '筆數', '金額'], ...groups.map((g) => [g.name, g.count, g.amount])])}>匯出這張表</Button></div>
          <Table rowKey="k" dataSource={groups} pagination={false} scroll={{ x: 640 }} locale={{ emptyText: '這段期間沒有花費' }} columns={[{ title: '項目', dataIndex: 'name' }, { title: '筆數', align: 'right', dataIndex: 'count' }, { title: '金額（元）', align: 'right', render: (_, g) => money(g.amount) }, { title: '占比', align: 'right', render: (_, g) => `${Math.round(g.amount / total * 100)}%` },
            ...(by === 'equipment' ? [{ title: '歷年累計和購入價相比', render: (_: unknown, g: (typeof groups)[number]) => g.price ? <span className="row">{Math.round(g.life / g.price * 100)}%{g.life >= g.price && <Pill tone="warn">已超過購入價</Pill>}</span> : '沒有購入價' }] : [])]} />
          <p className="muted small">包含結案時填的工錢和材料，以及已到貨或核銷的單據。定期合約費用沒有開單就不會算進來。</p></> },
        { key: 'report', label: '稽核資料', children: <><div className="filters noprint"><Button type="primary" onClick={csv}>匯出 Excel 可開的檔案</Button><Button onClick={() => print()}>列印或存成 PDF</Button></div><p className="muted small noprint">匯出內容只有附件檔名，報告和照片請到各筆紀錄查看。</p>
          <div className="report"><p style={{ marginTop: 0 }}>{site ? nm(site) : '全部可查看的據點'}　{label}　{user.name}於 {fmt(now.toISOString())} 產生</p>{sections.map((x) => <div key={x.title}><h2>{x.title}（{x.rows.length}）</h2>{x.rows.length ? <div className="scroll"><table className="vals"><thead><tr>{x.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{x.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{typeof v === 'number' ? money(v) : v || '—'}</td>)}</tr>)}</tbody></table></div> : <Empty>這段期間沒有資料。</Empty>}</div>)}</div></> },
        { key: 'log', label: `修改紀錄（${audits.length}）`, children: audits.length ? <ul className="list">{audits.map((x) => <li key={x.id}><div className="row" style={{ justifyContent: 'space-between' }}><span><b>{x.name}</b>　{ENTITY[x.entity]}　{x.action}</span>{R.canRestore(s, user, x.id) && <Button size="small" onClick={() => undo(x)}>復原</Button>}</div><div className="muted small">{fmt(x.at)}　{x.by}{x.site && `　${nm(x.site)}`}</div>{!!x.changes.length && <details className="mid"><summary>看改前和改後</summary><div className="scroll"><table className="vals"><thead><tr><th>欄位</th><th>改前</th><th>改後</th></tr></thead><tbody>{x.changes.map(trim).map((c) => <tr key={c.key}><td>{FIELD[c.key] ?? c.key}</td><td>{show(s, c.key, c.before)}</td><td>{show(s, c.key, c.after)}</td></tr>)}</tbody></table></div></details>}{x.entity === 'cases' && <Button size="small" type="link" onClick={() => openCase(x.targetId)}>查看案件</Button>}</li>)}</ul> : <Empty>這段期間沒有修改紀錄。修改設備、標準值、SOP、廠商或合約後會出現在這裡。</Empty> },
      ]} /></section>
  </>
}
