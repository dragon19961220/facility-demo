import { Button, Form, Input, InputNumber, Modal, Radio, Select, Table, Tabs } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import * as R from '../rules'
import { go, useRoute, useStore } from '../store'
import { Inspection, Quote, QUOTE_STATUSES, SiteId } from '../types'
import { BySite, DayInput, Empty, FileInput, FileLink, fmtDay, Head, money, Pill, SiteSelect } from '../ui'
import { Due } from './Maintenance'

const req = (message: string) => [{ required: true, message }]
const month = (d: string) => dayjs(d).format('YYYY 年 M 月')

export function Docs() {
  const quote = useRoute().query.get('t') === 'quote'
  return <><Head title="報告與報價" sub="檢驗報告和廠商報價單都在這裡建立、查詢。" />
    <section className="card"><Tabs activeKey={quote ? 'quote' : 'report'} onChange={(k) => go(`/docs?t=${k}`)} items={[{ key: 'report', label: '檢驗報告', children: <Reports /> }, { key: 'quote', label: '報價單', children: <Quotes /> }]} /></section></>
}

function Reports() {
  const { state: s, user, now, act } = useStore(); const [form] = Form.useForm(); const today = now.format('YYYY-MM-DD')
  const [site, setSite] = useState<SiteId>(), [year, setYear] = useState(''), [title, setTitle] = useState(''), [dlg, setDlg] = useState<{ own?: Inspection }>()
  const mine = R.allReports(s).filter((x) => R.canManageSite(user, x.site)), tests = s.tasks.filter((t) => R.isTest(t) && R.canManageSite(user, t.site)), wait = tests.filter((t) => R.waitingReport(t, now) && (!site || t.site === site))
  const list = mine.filter((x) => (!site || x.site === site) && (!year || x.doneOn.startsWith(year)) && (!title || x.title === title)).map((x) => ({ ...x, item: x.title, title: month(x.doneOn) }))
  const pick = Form.useWatch('task', form) as string | undefined, kind = Form.useWatch('kind', form) as string | undefined, bad = Form.useWatch('result', form) === '不合格'
  const task = s.tasks.find((t) => t.id === pick), other = pick === 'other', must = !!task?.recheck || (!!task && kind === 'redo')
  const guess = (id?: string, on?: string) => { const t = s.tasks.find((x) => x.id === id); if (t && on) form.setFieldValue('kind', R.guessReport(t, on)) }
  const open = (id?: string, on?: string) => { form.resetFields(); form.setFieldsValue({ task: id, doneOn: on, site: user.site }); guess(id, on); setDlg({}) }
  const edit = (x: Inspection) => { form.resetFields(); form.setFieldsValue({ ...x, task: 'other' }); setDlg({ own: x }) }
  const save = async () => {
    const v = await form.validateFields().catch(() => null); if (!v) return
    const note = v.note ?? '', isBad = v.result === '不合格' && !!task?.recheck && v.kind !== 'past'
    if (act((d, u, t) => {
      if (v.task === 'other') R.saveInspection(d, u, t, dlg!.own?.id, { site: v.site, title: v.title, vendorId: v.vendorId, doneOn: v.doneOn, result: v.result, note, file: v.file })
      else if (v.kind === 'next') R.completeTask(d, u, t, v.task, v.doneOn, note, v.file, v.result)
      else if (v.kind === 'redo') R.completeRedo(d, u, t, v.task, v.doneOn, v.result, note, v.file)
      else R.addPastReport(d, u, t, v.task, v.doneOn, v.result, note, v.file)
    }, isBad ? '已儲存報告，並通知主管安排複驗' : v.kind === 'next' ? '已儲存報告，並排好下一次' : '已儲存報告').ok) setDlg(undefined)
  }
  const where = (x: SiteId) => R.siteOf(s, x).name
  return <>
    {!!wait.length && <div className="note"><h3>已採樣，等報告</h3><ul className="list">{wait.map((t) => <li key={t.id} className="row" style={{ justifyContent: 'space-between' }}><span className="mid"><b>{where(t.site)} {t.title}</b><br /><span className="muted num">{fmtDay(t.visitOn)} 採樣，已等 {dayjs(today).diff(dayjs(t.visitOn), 'day')} 天</span></span><Button size="small" onClick={() => open(t.id, t.visitOn)}>登錄報告</Button></li>)}</ul></div>}
    <div className="filters"><SiteSelect all manage value={site} onChange={setSite} />
      <Select aria-label="年度" value={year} onChange={setYear} options={[{ value: '', label: '全部年度' }, ...[...new Set(mine.map((x) => x.doneOn.slice(0, 4)))].sort().reverse().map((value) => ({ value, label: `${value} 年` }))]} />
      <Select aria-label="檢驗項目" value={title} onChange={setTitle} options={[{ value: '', label: '全部項目' }, ...[...new Set(mine.map((x) => x.title))].map((value) => ({ value, label: value }))]} />
      <Button type="primary" onClick={() => open()}>新增檢驗報告</Button></div>
    <BySite label="採樣月份" items={list} none="沒有報告" empty="還沒有檢驗報告。按「新增檢驗報告」建立第一筆。" cell={(x) => <>
      <span className="row">{x.result && <Pill tone={x.result === '合格' ? 'ok' : 'err'}>{x.result}</Pill>}<b className="mid">{x.item}{x.redo && '（複驗）'}</b><span className="mid num muted">{fmtDay(x.doneOn)}</span></span>
      {x.note && <span className="small pre">{x.note}</span>}<span className="row"><FileLink file={x.file} />{x.own && <Button size="small" type="text" onClick={() => edit(x.own!)}>編輯</Button>}</span></>} />
    <p className="muted small">在「定期保養」登錄的檢驗報告也會自動出現在這裡，不用填兩次。</p>
    {dlg && <Modal open title={dlg.own ? '編輯檢驗報告' : '新增檢驗報告'} okText="儲存報告" cancelText="取消" onOk={save} onCancel={() => setDlg(undefined)}>
      <Form form={form} layout="vertical" requiredMark={false} onValuesChange={(c, v) => { if ('task' in c || 'doneOn' in c) guess(v.task, v.doneOn) }}>
        <Form.Item name="task" label="哪一項檢驗" hidden={!!dlg.own} rules={req('請選擇檢驗項目')}><Select placeholder="選擇館別和項目" options={[...tests.map((t) => ({ value: t.id, label: `${where(t.site)} ${t.title}` })), { value: 'other', label: '其他檢驗（不在排程裡）' }]} /></Form.Item>
        {other && <><Form.Item name="title" label="檢驗名稱" rules={req('請填寫檢驗名稱')}><Input placeholder="例如：水塔水質檢驗" /></Form.Item><Form.Item name="site" label="據點" rules={req('請選擇據點')}><SiteSelect manage /></Form.Item><Form.Item name="vendorId" label="廠商（選填）"><Select allowClear options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} /></Form.Item></>}
        <Form.Item name="doneOn" label="採樣日" rules={req('請選擇採樣日')}><DayInput past /></Form.Item>
        {task && <Form.Item name="kind" label="這份報告是" extra={kind === 'past' ? '只留紀錄，不影響排程，也不會寄通知。' : undefined} rules={req('請選擇這份報告是哪一次的')}><Radio.Group className="vert" options={[{ value: 'next', label: `${R.isWeekly(task) ? fmtDay(task.nextDue) : month(task.nextDue)}這一次的，儲存後排下一次` }, ...(task.redo ? [{ value: 'redo', label: '不合格之後的複驗' }] : []), { value: 'past', label: '補登以前的報告' }]} /></Form.Item>}
        <Form.Item name="file" label="報告檔案" extra="展示版請先用測試檔案。" rules={req('請附上報告')}><FileInput /></Form.Item>
        <Form.Item name="result" label={must ? '檢驗結果' : '檢驗結果（選填）'} rules={must ? req('請選擇合格或不合格') : []}><Radio.Group options={['合格', '不合格']} /></Form.Item>
        <Form.Item name="note" label={bad ? '哪一台、哪一項不合格' : '說明（選填）'} rules={bad ? [{ required: true, whitespace: true, message: '請寫明哪一台、哪一項不合格' }] : []}><Input.TextArea rows={2} placeholder="例如：抽驗 1F 茶水間 RO" /></Form.Item>
      </Form></Modal>}
  </>
}

const TONE = { 待簽回: 'warn', 已簽回: 'ok', 不採用: 'off' } as const
export const QuotePill = ({ q }: { q: Quote }) => <Pill tone={TONE[q.status]}>{q.status}</Pill>
function Quotes() {
  const { state: s, user, act } = useStore(); const [form] = Form.useForm(); const [site, setSite] = useState<SiteId>(), [status, setStatus] = useState(''), [edit, setEdit] = useState<Partial<Quote>>()
  const list = s.quotes.filter((q) => R.canSeeQuote(user, q) && (!site || q.sites.includes(site)) && (!status || q.status === status)).sort((a, b) => Number(b.status === '待簽回') - Number(a.status === '待簽回') || b.quotedOn.localeCompare(a.quotedOn))
  const signed = Form.useWatch('status', form) === '已簽回', sites = (Form.useWatch('sites', form) ?? []) as SiteId[], cases = s.cases.filter((c) => sites.includes(c.site) && (R.isOpen(c) || c.id === edit?.caseId))
  const open = (q: Partial<Quote>) => { form.resetFields(); form.setFieldsValue({ status: '待簽回', sites: user.site ? [user.site] : [], ...q }); setEdit(q) }
  const save = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, u, t) => R.saveQuote(d, u, t, edit!.id, { ...v, amount: v.amount ?? undefined }), '已儲存報價單').ok) setEdit(undefined) }
  const vendor = (id: string) => s.vendors.find((v) => v.id === id)?.name ?? '—'
  return <>
    <div className="filters"><SiteSelect all manage value={site} onChange={setSite} /><Select aria-label="狀態" value={status} onChange={setStatus} options={[{ value: '', label: '全部狀態' }, ...QUOTE_STATUSES.map((value) => ({ value, label: value }))]} /><Button type="primary" onClick={() => open({})}>新增報價單</Button></div>
    {list.length ? <Table<Quote> rowKey="id" dataSource={list} scroll={{ x: 1080 }} pagination={false} columns={[
      { title: '報價內容', fixed: 'left', width: 180, render: (_, q) => <>{q.title}{q.note && <div className="muted small pre">{q.note}</div>}</> }, { title: '據點', render: (_, q) => q.sites.map((x) => R.siteOf(s, x).name).join('、') }, { title: '廠商', render: (_, q) => vendor(q.vendorId) },
      { title: '狀態', render: (_, q) => <><QuotePill q={q} />{q.signedOn && <div className="muted small num">{fmtDay(q.signedOn)}</div>}</> }, { title: '報價日', render: (_, q) => <span className="num">{fmtDay(q.quotedOn)}</span> },
      { title: '有效期限', render: (_, q) => q.validUntil ? <><span className="num">{fmtDay(q.validUntil)}</span>{q.status === '待簽回' && <div><Due date={q.validUntil} lead={14} /></div>}</> : '沒有寫' },
      { title: '金額（元）', align: 'right', render: (_, q) => q.amount == null ? '未填' : <span className="num">{money(q.amount)}</span> }, { title: '維修單', render: (_, q) => q.caseId ? <a href={`#/cases/${q.caseId}`}>{q.caseId}</a> : '—' }, { title: '檔案', render: (_, q) => q.file ? <FileLink file={q.file} /> : '未上傳' },
      { title: '動作', render: (_, q) => R.canEditQuote(user, q) && <Button size="small" onClick={() => open(q)}>編輯</Button> }]} /> : <Empty>沒有符合的報價單。</Empty>}
    {edit && <Modal open title={edit.id ? '編輯報價單' : '新增報價單'} okText="儲存報價單" cancelText="取消" onOk={save} onCancel={() => setEdit(undefined)}>
      <Form form={form} layout="vertical" requiredMark={false} onValuesChange={(c) => { if ('sites' in c) form.setFieldValue('caseId', undefined) }}>
        <Form.Item name="title" label="報價內容" rules={req('請填寫報價內容')}><Input placeholder="例如：2027 上半年水質檢測" /></Form.Item>
        <Form.Item name="sites" label="據點" extra="一份報價包含多個館，就一起選。" rules={req('請選擇據點')}><Select mode="multiple" options={s.sites.filter((x) => R.canManageSite(user, x.id)).map((x) => ({ value: x.id, label: x.name }))} /></Form.Item>
        <Form.Item name="vendorId" label="廠商" rules={req('請選擇廠商')}><Select showSearch optionFilterProp="label" options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} /></Form.Item>
        <Form.Item name="quotedOn" label="報價日" rules={req('請選擇報價日')}><DayInput /></Form.Item><Form.Item name="validUntil" label="有效期限（選填）"><DayInput /></Form.Item>
        <Form.Item name="amount" label="金額（元，選填）"><InputNumber min={0} precision={0} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="status" label="狀態"><Radio.Group options={[...QUOTE_STATUSES]} /></Form.Item>{signed && <Form.Item name="signedOn" label="簽回日" rules={req('請選擇簽回日')}><DayInput past /></Form.Item>}
        <Form.Item name="caseId" label="對應維修單（選填）"><Select allowClear showSearch optionFilterProp="label" notFoundContent="沒有未結案的維修單" options={cases.map((c) => ({ value: c.id, label: `${c.id} ${c.item}` }))} /></Form.Item>
        <Form.Item name="file" label="報價單檔案（選填）" extra="展示版請勿上傳真實報價單。"><FileInput /></Form.Item><Form.Item name="note" label="備註（選填）"><Input.TextArea rows={2} /></Form.Item>
      </Form></Modal>}
  </>
}
