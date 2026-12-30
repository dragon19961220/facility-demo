import { CameraOutlined, CheckCircleOutlined, ClockCircleOutlined, CloseOutlined, ExclamationCircleOutlined, MinusCircleOutlined, ToolOutlined, WarningOutlined } from '@ant-design/icons'
import { App, Button, DatePicker, Grid, Image, Input, InputNumber, Select, Table } from 'antd'
import dayjs from 'dayjs'
import { ReactNode, useRef } from 'react'
import { canManageSite, canSeeSite, contactHref, overdueReason } from './rules'
import { go, useStore } from './store'
import { Attachment, CaseStatus, PurchaseLine, RepairCase, SiteId, VendorContact } from './types'

export type Tone = 'ok' | 'warn' | 'err' | 'info' | 'off'
const ICON: Record<Tone, ReactNode> = { ok: <CheckCircleOutlined />, warn: <ClockCircleOutlined />, err: <ExclamationCircleOutlined />, info: <ToolOutlined />, off: <MinusCircleOutlined /> }
export const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`pill ${tone}`}>{ICON[tone]}{children}</span>
const STATUS_TONE = (s: CaseStatus): Tone => s === '已結案' ? 'ok' : s === '處理中' ? 'info' : s === '無法修復／不處理' || s === '暫緩' || s === '已退件' ? 'off' : 'warn'
export function CaseTags({ c }: { c: RepairCase }) {
  const { now } = useStore(); const late = overdueReason(c, now)
  return <span className="row"><Pill tone={STATUS_TONE(c.status)}>{c.status}</Pill>{c.urgent && <span className="pill err"><WarningOutlined />緊急</span>}{late && <Pill tone="err">{late}</Pill>}</span>
}
export const Head = ({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) => <div className="head"><div><h1>{title}</h1>{sub && <div className="muted mid">{sub}</div>}</div>{children}</div>
export const Empty = ({ children }: { children: ReactNode }) => <div className="muted mid">{children}</div>
export const fmt = (iso?: string) => iso ? dayjs(iso).format('YYYY/M/D HH:mm') : '—'
export const fmtDay = (d?: string) => d ? dayjs(d).format('YYYY/M/D') : '—'
/** 報修表沒有填時間的案件只顯示日期 */
export const caseTime = (c: RepairCase) => c.sheet && dayjs(c.createdAt).format('HH:mm') === '00:00' ? fmtDay(c.createdAt) : fmt(c.createdAt)
export const money = (n: number) => n.toLocaleString('zh-TW')
export const openCase = (id: string) => go(`/cases/${encodeURIComponent(id)}`)

export const DayInput = ({ id, value, onChange, future, past }: { id?: string; value?: string; onChange?: (v?: string) => void; future?: boolean; past?: boolean }) =>
  <DatePicker id={id} style={{ width: '100%' }} value={value ? dayjs(value) : null} format="YYYY/M/D" onChange={(d) => onChange?.(d ? d.format('YYYY-MM-DD') : undefined)}
    disabledDate={(d) => (!!future && d.isBefore(dayjs(), 'day')) || (!!past && d.isAfter(dayjs(), 'day'))} />

export const MonthInput = ({ id, value, onChange }: { id?: string; value?: string; onChange?: (v?: string) => void }) =>
  <DatePicker id={id} picker="month" style={{ width: '100%' }} value={value ? dayjs(value) : null} format="YYYY 年 M 月" onChange={(d) => onChange?.(d ? d.format('YYYY-MM-01') : undefined)} />

/** 同名的項目放在同一列，各據點左右並排。給一次看多館的人用；手機改成上下排 */
export function BySite<T extends { id: string; site: SiteId; title: string }>({ label, items, note, cell, empty, more, none = '沒有這項' }: { /** 某一館沒有資料時顯示的字 */ none?: string; label: string; /** 每列標題下方的按鈕 */ more?: (title: string) => ReactNode; items: T[]; note?: (l: T[]) => ReactNode; cell: (x: T) => ReactNode; empty: string }) {
  const { state: s } = useStore(), wide = Grid.useBreakpoint().md
  const rows = [...new Set(items.map((x) => x.title))].map((title) => ({ title, list: items.filter((x) => x.title === title) })), sites = s.sites.filter((x) => items.some((t) => t.site === x.id))
  const at = (l: T[], site: SiteId) => l.filter((x) => x.site === site).map((x) => <div className="cell" key={x.id}>{cell(x)}</div>)
  const head = (r: (typeof rows)[number]) => <><b style={{ fontWeight: 500 }}>{r.title}</b>{note && <div className="muted small">{note(r.list)}</div>}{more && <div style={{ marginTop: 6 }}>{more(r.title)}</div>}</>
  if (!rows.length) return <Empty>{empty}</Empty>
  if (!wide) return <ul className="list">{rows.map((r) => <li key={r.title}>{head(r)}<div className="stack">{sites.filter((x) => r.list.some((t) => t.site === x.id)).map((x) => <section key={x.id}><div className="mid sitename">{x.name}</div>{at(r.list, x.id)}</section>)}</div></li>)}</ul>
  return <Table className="bysite" rowKey="title" dataSource={rows} pagination={false} scroll={{ x: 200 + sites.length * 330 }} columns={[{ title: label, fixed: 'left', width: 200, render: (_, r) => head(r) },
    ...sites.map((x) => ({ title: x.name, key: x.id, width: 330, render: (_: unknown, r: (typeof rows)[number]) => { const l = at(r.list, x.id); return l.length ? l : <span className="muted">{none}</span> } }))]} />
}
export function SiteSelect({ id, value, onChange, all, manage, any }: { id?: string; value?: SiteId; onChange?: (v?: SiteId) => void; all?: boolean; manage?: boolean; any?: boolean }) {
  const { state, user } = useStore()
  const sites = state.sites.filter((s) => any || (manage ? canManageSite(user, s.id) : canSeeSite(user, s.id)))
  return <Select id={id} aria-label="據點" value={value ?? (all ? (sites.length > 1 ? '' : sites[0]?.id) : undefined)} placeholder="選擇據點" onChange={(v) => onChange?.((v || undefined) as SiteId | undefined)}
    options={[...(all && sites.length > 1 ? [{ value: '', label: '全部據點' }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
}
export function useLocationOptions(site?: SiteId) {
  return useStore().state.locations.filter((l) => l.site === site).map((l) => ({ value: l.id, label: l.name }))
}
export const useUserOptions = (roles: string[]) => useStore().state.users.filter((u) => roles.includes(u.role)).map((u) => ({ value: u.id, label: u.name }))

/** 照片縮到長邊 1280px 再存，避免塞爆瀏覽器空間 */
async function shrink(f: File): Promise<string> {
  const bmp = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas')
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close()
  return cv.toDataURL('image/jpeg', 0.8)
}
export function PhotoInput({ value = [], onChange, max }: { value?: string[]; onChange?: (v: string[]) => void; max: number }) {
  const { message } = App.useApp(); const ref = useRef<HTMLInputElement>(null)
  const add = async (files: FileList | null) => {
    const list = [...(files ?? [])]; if (!list.length) return
    if (value.length + list.length > max) message.warning(`最多 ${max} 張，多的不會加入`)
    const out: string[] = []
    for (const f of list.slice(0, max - value.length)) try { out.push(await shrink(f)) } catch { message.error(`「${f.name}」無法讀取，請改用 JPG 或 PNG`) }
    if (out.length) onChange?.([...value, ...out])
  }
  return <div>
    {!!value.length && <div className="photos" style={{ marginBottom: 8 }}>{value.map((p, i) => <div className="photobox" key={i}><img src={p} alt={`照片 ${i + 1}`} /><Button size="small" aria-label={`移除照片 ${i + 1}`} icon={<CloseOutlined />} onClick={() => onChange?.(value.filter((_, j) => j !== i))} /></div>)}</div>}
    <input ref={ref} type="file" accept="image/*" multiple={max > 1} style={{ display: 'none' }} onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    {value.length < max && <Button icon={<CameraOutlined />} onClick={() => ref.current?.click()}>拍照或選擇照片（{value.length}/{max}）</Button>}
  </div>
}
export const Photos = ({ list }: { list: string[] }) => <div className="photos"><Image.PreviewGroup>{list.map((p, i) => <Image key={i} src={p} alt={`照片 ${i + 1}`} />)}</Image.PreviewGroup></div>

export function FileInput({ value, onChange }: { value?: Attachment; onChange?: (v?: Attachment) => void }) {
  const { message } = App.useApp(); const ref = useRef<HTMLInputElement>(null)
  const pick = (f?: File) => {
    if (!f) return
    if (f.size > 5 * 1024 * 1024) { message.error('展示版的附件上限是 5 MB'); return }
    const r = new FileReader(); r.onload = () => onChange?.({ name: f.name, data: r.result as string }); r.readAsDataURL(f)
  }
  return <div className="row"><input ref={ref} type="file" accept="application/pdf,image/*" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} /><Button onClick={() => ref.current?.click()}>選擇 PDF 或照片</Button>{value && <span className="mid">{value.name}</span>}</div>
}
export const Contacts = ({ list }: { list: VendorContact[] }) => <>{list.map((c, i) => { const href = contactHref(c); return <div key={i} className="mid"><span className="muted">{c.kind}　</span>{href ? <a href={href} {...(href.startsWith('https') && { target: '_blank', rel: 'noreferrer' })}>{c.value}</a> : c.value}{c.who && <span className="muted">（{c.who}）</span>}</div> })}</>
export const FileLink = ({ file }: { file: Attachment }) => <a href={file.data} download={file.name}>{file.name}</a>

export function LinesInput({ value = [], onChange }: { value?: PurchaseLine[]; onChange?: (v: PurchaseLine[]) => void }) {
  const { state } = useStore()
  const set = (i: number, o: Partial<PurchaseLine>) => onChange?.(value.map((l, j) => j === i ? { ...l, ...o } : l))
  return <div className="lines">
    {value.map((l, i) => <div className="ln" key={i}>
      <Input aria-label="品名" placeholder="品名" value={l.name} onChange={(e) => set(i, { name: e.target.value })} />
      <Input aria-label="規格" placeholder="規格" value={l.spec} onChange={(e) => set(i, { spec: e.target.value })} />
      <InputNumber aria-label="數量" placeholder="數量" min={1} precision={0} style={{ width: '100%' }} value={l.qty} onChange={(v) => set(i, { qty: v ?? 0 })} />
      <InputNumber aria-label="單價" placeholder="單價" min={0} style={{ width: '100%' }} value={l.price} onChange={(v) => set(i, { price: v ?? 0 })} />
      <Button aria-label="移除品項" icon={<CloseOutlined />} disabled={value.length === 1} onClick={() => onChange?.(value.filter((_, j) => j !== i))} />
    </div>)}
    <div className="row">
      <Button onClick={() => onChange?.([...value, { name: '', spec: '', qty: 1, price: 0 }])}>新增品項</Button>
      <Select style={{ minWidth: 200 }} showSearch optionFilterProp="label" placeholder="從耗材清單加入" value={null} options={state.parts.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(id) => { const p = state.parts.find((x) => x.id === id)!; onChange?.([...value.filter((l) => l.name), { name: p.name, spec: p.spec, qty: 1, price: 0, partId: p.id }]) }} />
      <span className="mid num">合計 {money(value.reduce((n, l) => n + l.qty * l.price, 0))} 元</span>
    </div>
  </div>
}
export function downloadCsv(name: string, rows: (string | number)[][]) {
  // 開頭是公式符號的內容加上單引號，避免用 Excel 開啟時被當成公式執行
  const cell = (v: string | number) => { const t = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v); return `"${t.replace(/"/g, '""')}"` }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  a.download = `${name}_${dayjs().format('YYYYMMDD')}.csv`; a.click(); URL.revokeObjectURL(a.href)
}
