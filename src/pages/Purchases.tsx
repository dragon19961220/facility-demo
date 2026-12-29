import { App, Button, Form, Input, Modal, Select, Table, Tabs } from 'antd'
import { useState } from 'react'
import * as R from '../rules'
import { useStore } from '../store'
import { Purchase, PurchaseKind, PurchaseLine, SiteId } from '../types'
import { DayInput, downloadCsv, fmtDay, Head, LinesInput, money, openCase, PhotoInput, Photos, Pill, SiteSelect } from '../ui'

export function PurchaseModal({ kind, site, caseId, reason, lines, onClose }: { kind: PurchaseKind; site?: SiteId; caseId?: string; reason?: string; lines?: PurchaseLine[]; onClose: () => void }) {
  const { act } = useStore(); const [form] = Form.useForm(); const buy = kind === '採購單'
  const { state, user } = useStore(), at = Form.useWatch('site', form) as SiteId | undefined, picked = Form.useWatch('caseId', form) as string | undefined, linked = caseId ?? picked
  const choices = state.cases.filter((c) => c.site === (at ?? site) && R.canHandle(user, c) && (!buy || (R.isOpen(c) && c.status !== '待受理' && c.status !== '待驗收')))
  const ok = async () => {
    const v = await form.validateFields().catch(() => null); if (!v) return
    const r = act((s, u, t) => R.createPurchase(s, u, t, { kind, caseId: linked, site: v.site ?? site, lines: v.lines, vendor: v.vendor ?? '', reason: v.reason, invoice: v.invoice?.[0], followUp: v.followUp }), `已建立${kind}內容，請到「請購與核銷」複製`)
    if (r.ok) onClose()
  }
  return <Modal open width={760} title={buy ? '需要採購（購買前先簽核）' : '需要核銷（已先墊付）'} okText={`建立${kind}內容`} cancelText="取消" onOk={ok} onCancel={onClose}>
    <Form form={form} layout="vertical" requiredMark={false} initialValues={{ site, reason, lines: lines ?? [{ name: '', spec: '', qty: 1, price: 0 }], invoice: [] }}>
      {!caseId && <Form.Item name="site" label="據點" extra="每個據點是不同公司，請確認開立對象。" rules={[{ required: true, message: '請選擇據點' }]}><SiteSelect manage onChange={() => form.setFieldValue('caseId', undefined)} /></Form.Item>}
      {!caseId && <Form.Item name="caseId" label="維修單號（選填）" extra={buy ? '只列出已受理、還沒修好的維修單。' : undefined}><Select allowClear showSearch optionFilterProp="label" placeholder="和維修無關可以不選" options={choices.map((c) => ({ value: c.id, label: `${c.id} ${c.item}` }))} /></Form.Item>}
      <Form.Item name="lines" label="品項（品名、規格、數量、單價）"><LinesInput /></Form.Item>
      <Form.Item name="vendor" label="廠商（選填）"><Input /></Form.Item>
      <Form.Item name="reason" label="用途" rules={[{ required: true, whitespace: true, message: '請填寫用途' }]}><Input /></Form.Item>
      {buy && linked && <Form.Item name="followUp" label="下次追蹤日" extra="案件會改為「採購簽核中」，當天提醒你確認簽核結果。" rules={[{ required: true, message: '請選擇下次追蹤日' }]}><DayInput future /></Form.Item>}
      {!buy && <Form.Item name="invoice" label="發票照片" rules={[{ validator: (_, v) => v?.length ? Promise.resolve() : Promise.reject(new Error('核銷必須附上發票照片')) }]}><PhotoInput max={1} /></Form.Item>}
    </Form></Modal>
}
const DONE = ['已到貨', '已核銷', '已退回']
export function Purchases() {
  const { state: s, user, act } = useStore(); const { message } = App.useApp(); const [form] = Form.useForm()
  const [tab, setTab] = useState('open'), [add, setAdd] = useState<PurchaseKind>(), [view, setView] = useState<string>(), [site, setSite] = useState<SiteId>(), [reject, setReject] = useState(false)
  const all = s.purchases.filter((p) => R.canManageSite(user, p.site) && (!site || p.site === site)), list = all.filter((p) => (tab === 'open') !== DONE.includes(p.status)), p = s.purchases.find((x) => x.id === view)
  const copy = async (x: Purchase) => { try { await navigator.clipboard.writeText(R.purchaseText(s, x)); message.success('已複製，可以貼到 Me 開單') } catch { message.warning('瀏覽器不允許自動複製，請手動選取文字') } }
  const shut = () => { setView(undefined); setReject(false); form.resetFields() }
  const save = async (fn: (v: Record<string, string>) => void) => { const v = await form.validateFields().catch(() => null); if (v) fn(v) }
  const c = p?.caseId ? s.cases.find((x) => x.id === p.caseId) : undefined
  return <>
    <Head title="請購與核銷" sub="簽核在 Me 進行。這裡先整理好內容，你開單後把單號填回來。"><div className="row"><Button onClick={() => setAdd('採購單')}>新增採購</Button><Button onClick={() => setAdd('核銷單')}>新增核銷</Button></div></Head>
    <section className="card"><Tabs activeKey={tab} onChange={setTab} items={[{ key: 'open', label: '進行中' }, { key: 'done', label: '已結束' }]} />
      <div className="filters"><SiteSelect all value={site} onChange={setSite} /><Button onClick={() => downloadCsv('請購與核銷', [['編號', '類型', '據點', '品項', '金額', '廠商', '採購／核銷單號', '狀態', '建立日', '維修單號'], ...list.map((x) => [x.id, x.kind, R.siteOf(s, x.site).name, x.lines.map((l) => `${l.name}×${l.qty}`).join('、'), R.purchaseTotal(x), x.vendor, x.meNo ?? '', x.status, fmtDay(x.createdAt), x.caseId ?? ''])])}>匯出清單</Button></div>
      <Table<Purchase> rowKey="id" dataSource={list} scroll={{ x: 1080 }} pagination={{ hideOnSinglePage: true }} locale={{ emptyText: '目前沒有單據' }} columns={[
        { title: '品項', fixed: 'left', width: 180, render: (_, x) => <Button type="link" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setView(x.id)}>{x.lines.map((l) => l.name).join('、')}</Button> },
        { title: '類型', dataIndex: 'kind' }, { title: '狀態', render: (_, x) => <Pill tone={x.status === '已退回' ? 'err' : DONE.includes(x.status) ? 'ok' : 'warn'}>{x.status}</Pill> }, { title: '據點', render: (_, x) => R.siteOf(s, x.site).name },
        { title: '金額', align: 'right', render: (_, x) => <span className="num">{money(R.purchaseTotal(x))}</span> }, { title: '採購／核銷單號', render: (_, x) => x.meNo ?? '尚未填寫' }, { title: '維修單號', render: (_, x) => x.caseId ? <a style={{ whiteSpace: 'nowrap' }} href={`#/cases/${x.caseId}`}>{x.caseId}</a> : '—' }, { title: '建立日', render: (_, x) => fmtDay(x.createdAt) }]} />
    </section>
    {add && <PurchaseModal kind={add} site={user.site} onClose={() => setAdd(undefined)} />}
    {p && <Modal open title={`${p.kind} ${p.id}`} footer={null} onCancel={shut} width={640}>
      <div className="row" style={{ marginBottom: 12 }}><Pill tone={p.status === '已退回' ? 'err' : DONE.includes(p.status) ? 'ok' : 'warn'}>{p.status}</Pill>{p.meNo && <span className="mid">{p.kind}號 {p.meNo}</span>}{c && <Button size="small" type="link" onClick={() => openCase(c.id)}>維修單號 {c.id}</Button>}</div>
      <pre className="card mid pre" style={{ fontFamily: 'inherit', margin: '0 0 12px' }}>{R.purchaseText(s, p)}</pre>{p.invoice && <Photos list={[p.invoice]} />}
      <Form form={form} layout="vertical" requiredMark={false} style={{ marginTop: 16 }}>
        {(p.status === '待開單' || p.status === '待核銷') && <><Button type="primary" onClick={() => copy(p)} style={{ marginBottom: 16 }}>複製內容</Button><Form.Item name="no" label={`Me 的${p.kind}號`} rules={[{ required: true, whitespace: true, message: '請填寫單號' }]}><Input /></Form.Item><Button onClick={() => save((v) => { if (act((d, u, t) => R.setPurchaseNo(d, u, t, p.id, v.no), '已填入單號').ok) shut() })}>儲存單號</Button></>}
        {p.status === '簽核中' && !reject && <>{c?.status === '採購簽核中' && <Form.Item name="eta" label="預計到貨日" rules={[{ required: true, message: '請選擇預計到貨日' }]}><DayInput future /></Form.Item>}<div className="row"><Button type="primary" onClick={() => save((v) => { if (act((d, u, t) => R.decidePurchase(d, u, t, p.id, true, v.eta ?? ''), '已登錄核准').ok) shut() })}>登錄核准</Button><Button onClick={() => { form.resetFields(); setReject(true) }}>登錄退回</Button></div></>}
        {p.status === '簽核中' && reject && <><Form.Item name="why" label="退回原因" rules={[{ required: true, whitespace: true, message: '請填寫退回原因' }]}><Input.TextArea rows={2} /></Form.Item><div className="row"><Button danger type="primary" onClick={() => save((v) => { if (act((d, u, t) => R.decidePurchase(d, u, t, p.id, false, '', v.why), '已登錄退回').ok) shut() })}>確認退回</Button><Button onClick={() => { form.resetFields(); setReject(false) }}>返回</Button></div></>}
        {p.status === '待到貨' && <Button type="primary" onClick={() => { if (act((d, u, t) => R.receivePurchase(d, u, t, p.id), '已登錄到貨').ok) shut() }}>登錄到貨</Button>}
      </Form></Modal>}
  </>
}
