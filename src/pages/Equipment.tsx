import { Button, Checkbox, Form, Input, InputNumber, Modal, QRCode, Select, Table, Tabs } from 'antd'
import { useState } from 'react'
import { canManageSite, canSeeSite, LIMITS, Place, placeOf, placesOf, savePart, saveRow, siteOf, WASH_SITES } from '../rules'
import { go, useRoute, useStore } from '../store'
import { CATEGORIES, Equipment, FILTERS, Part, SiteId } from '../types'
import { DayInput, Head, PhotoInput, Pill, SiteSelect, useLocationOptions } from '../ui'
import { Wash } from './Wash'
const link = (site: string, loc?: string) => `${location.origin}${location.pathname}#/r/${site}${loc ? `?loc=${encodeURIComponent(loc)}` : ''}`
const req = (message: string) => [{ required: true, message }]
export const Check = ({ ok }: { ok: boolean }) => <Pill tone={ok ? 'ok' : 'warn'}>{ok ? '已確認' : '待確認'}</Pill>

export function EquipmentPage() {
  const { state: s, user } = useStore(); const { query } = useRoute(); const [site, setSite] = useState<SiteId>(), [q, setQ] = useState(''), [todo, setTodo] = useState(false), [gone, setGone] = useState(false)
  const [eq, setEq] = useState<Partial<Equipment>>(), [part, setPart] = useState<Partial<Part>>()
  const ok = (x: SiteId) => canSeeSite(user, x) && (!site || x === site), hit = (t: string) => t.toLowerCase().includes(q.toLowerCase()), edit = user.role !== 'staff'
  const list = s.equipment.filter((e) => ok(e.site) && (gone || e.status !== '報廢') && (!todo || !e.verified) && hit(`${e.name}${e.brand}${e.model}${e.category}${e.filter ?? ''}${placeOf(s, e)}`))
  const uses = (p: Part) => s.specs.filter((x) => x.partId === p.id && ok(x.site)), fits = (p: Part) => s.equipment.filter((e) => ok(e.site) && e.status !== '報廢' && e.partIds.includes(p.id))
  const parts = s.parts.filter((p) => { const a = uses(p), b = fits(p); return hit(`${p.name}${p.spec}${a.map((x) => x.spec + placesOf(s, x)).join('')}${b.map((e) => e.name + e.model).join('')}`) && (!site || a.length + b.length > 0) && (!todo || !p.spec || a.some((x) => !x.verified)) })
  const qrSite = site ?? user.site ?? 'A02'
  const filters = (eq: boolean) => <div className="filters noprint"><Input allowClear aria-label="搜尋" placeholder="搜尋名稱、型號、位置" value={q} onChange={(e) => setQ(e.target.value)} /><SiteSelect all value={site} onChange={setSite} /><Checkbox checked={todo} onChange={(e) => setTodo(e.target.checked)} style={{ alignSelf: 'center' }}>只看待確認</Checkbox>{eq && <Checkbox checked={gone} onChange={(e) => setGone(e.target.checked)} style={{ alignSelf: 'center' }}>顯示已報廢</Checkbox>}</div>
  return <>
    <Head title="設備資料" sub={`點設備名稱可看標準值、SOP 和季節設定。目前是${s.season}。`}>{edit && <div className="row"><Button onClick={() => setPart({})}>新增耗材規格</Button><Button type="primary" onClick={() => setEq({ site: user.site })}>新增設備</Button></div>}</Head>
    <section className="card"><Tabs key={query.get('tab')} defaultActiveKey={query.get('tab') ?? 'eq'} items={[
      { key: 'eq', label: `設備（${list.length}）`, children: <>{filters(true)}<Table<Equipment> rowKey="id" dataSource={list} scroll={{ x: 900 }} pagination={{ pageSize: 15, hideOnSinglePage: true, showSizeChanger: false }} locale={{ emptyText: '沒有符合條件的設備' }} columns={[
        { title: '設備', fixed: 'left', width: 170, render: (_, e) => <Button type="link" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => go(`/equipment/${e.id}`)}>{e.name}</Button> }, { title: '品牌型號', render: (_, e) => <>{[e.brand, e.model].filter(Boolean).join(' ') || '—'}{e.filter && <><br /><span className="muted small">過濾系統：{e.filter}</span></>}</> }, { title: '類別', dataIndex: 'category' },
        { title: '位置', render: (_, e) => <>{siteOf(s, e.site).name}<br /><span className="muted small">{placeOf(s, e)}</span></> }, { title: '標準值', align: 'right', render: (_, e) => e.standards.length || '—' }, { title: 'SOP', align: 'right', render: (_, e) => e.sops.length || '—' }, { title: '狀態', render: (_, e) => <span className="row"><Check ok={e.verified} />{e.status !== '使用中' && <Pill tone="off">{e.status}</Pill>}</span> }]} /></> },
      { key: 'part', label: `耗材規格（${parts.length}）`, children: <>{filters(false)}<Table<Part> rowKey="id" dataSource={parts} scroll={{ x: 860 }} pagination={{ pageSize: 15, hideOnSinglePage: true, showSizeChanger: false }} locale={{ emptyText: '沒有符合條件的耗材' }} columns={[
        { title: '耗材', fixed: 'left', width: 160, render: (_, p) => edit ? <Button type="link" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setPart(p)}>{p.name}</Button> : p.name },
        { title: '規格、型號', width: 220, render: (_, p) => p.spec || <span className="muted">待補</span> },
        { title: '用在哪裡', render: (_, p) => { const a = uses(p), b = fits(p); return a.length + b.length ? <>{a.map((x) => <div key={x.id}>{siteOf(s, x.site).name}　{placesOf(s, x)}{!x.verified && <span className="muted small">（待確認）</span>}{x.spec && x.spec !== p.spec && <div className="muted small">{x.spec}</div>}</div>)}{b.map((e) => <div key={e.id}>{siteOf(s, e.site).name}　<a href={`#/equipment/${e.id}`}>{e.name}</a></div>)}</> : <span className="muted">—</span> } },
        { title: '購買處', width: 140, render: (_, p) => p.buyFrom || '—' }]} /></> },
      ...(!user.site || WASH_SITES.includes(user.site) ? [{ key: 'wash', label: '正逆洗紀錄', children: <Wash /> }] : []),
      { key: 'qr', label: '報修 QR code', children: <><div className="filters noprint"><SiteSelect value={qrSite} onChange={setSite} /><Button onClick={() => print()}>列印 QR code</Button><Button onClick={() => go(`/r/${qrSite}`)}>開啟報修頁</Button></div><p className="muted mid noprint">掃描後不用登入，直接填寫。一個據點貼一張就夠；也可以在各區域貼專用的，會先選好區域。正式網址確定後再列印。</p>
        <div className="qr"><div className="big"><QRCode value={link(qrSite)} size={240} bordered={false} color="#333333" /><h2>{siteOf(s, qrSite).name}設備報修</h2><span className="mid muted">掃描後選姓名、拍照、送出</span></div>
          {s.locations.filter((l) => l.site === qrSite && l.name !== '其他').map((l) => <div key={l.id}><QRCode value={link(qrSite, l.id)} size={140} bordered={false} color="#333333" errorLevel="L" /><b>{l.name}</b><span className="small muted">{siteOf(s, l.site).name}　掃描報修</span></div>)}</div></> },
    ]} /></section>
    {eq && <EqModal init={eq} onClose={() => setEq(undefined)} />}{part && <PartModal init={part} onClose={() => setPart(undefined)} />}
  </>
}
export function EqModal({ init, onClose }: { init: Partial<Equipment>; onClose: () => void }) {
  const { state: s, act } = useStore(); const [form] = Form.useForm(); const site = Form.useWatch('site', form) as SiteId | undefined; const locs = useLocationOptions(site ?? init.site)
  const water = /飲水|淨水|濾水/.test((Form.useWatch('name', form) as string | undefined) ?? init.name ?? '')
  const ok = async () => { const v = await form.validateFields().catch(() => null); if (!v) return
    const row = { site: v.site as SiteId, locationId: v.locationId as string, category: v.category as string, name: v.name as string, brand: '', model: '', serial: '', refrigerant: '', note: '', place: '', ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)), photos: v.photos ?? [], status: v.status ?? '使用中', filter: water ? v.filter : undefined, boughtOn: v.boughtOn ?? '', price: v.price ?? undefined, warrantyUntil: v.warrantyUntil ?? '', partIds: v.partIds ?? [], vendorId: v.vendorId, verified: !!v.verified }
    if (act((d, u, t) => saveRow<Equipment>(d, u, t, 'equipment', 'e', init.id, row.name, row.site, (init.id ? row : { standards: [], settings: [], sops: [], ...row }) as Equipment), '已儲存設備').ok) onClose() }
  return <Modal open title={init.id ? '編輯設備' : '新增設備'} okText="儲存設備" cancelText="取消" onOk={ok} onCancel={onClose}><Form form={form} layout="vertical" requiredMark={false} initialValues={{ status: '使用中', ...init }}>
    <Form.Item name="site" label="據點" rules={req('請選擇據點')}><SiteSelect manage onChange={() => form.setFieldValue('locationId', undefined)} /></Form.Item><Form.Item name="locationId" label="區域" rules={req('請選擇區域')}><Select options={locs} /></Form.Item><Form.Item name="place" label="細部位置"><Input placeholder="例如：靠近脫水機" /></Form.Item>
    <Form.Item name="name" label="設備名稱" rules={req('請填寫設備名稱')}><Input /></Form.Item><Form.Item name="category" label="類別" rules={req('請選擇類別')}><Select options={[...CATEGORIES, '自動門', '地暖'].map((x) => ({ value: x, label: x }))} /></Form.Item>
    {water && <Form.Item name="filter" label="過濾系統" rules={req('請選擇過濾系統')}><Select options={FILTERS.map((x) => ({ value: x, label: x }))} /></Form.Item>}
    <Form.Item name="brand" label="品牌"><Input /></Form.Item><Form.Item name="model" label="型號"><Input /></Form.Item><Form.Item name="serial" label="序號"><Input /></Form.Item><Form.Item name="refrigerant" label="冷媒（空調、熱泵）"><Input placeholder="依銘牌填寫，例如 R410A" /></Form.Item>
    <Form.Item name="status" label="使用狀態" extra="停用或報廢後不再提醒保養；報廢的設備預設不顯示。"><Select options={['使用中', '停用', '報廢'].map((x) => ({ value: x, label: x }))} /></Form.Item><Form.Item name="photos" label="銘牌或設備照片"><PhotoInput max={LIMITS.maxPhotos} /></Form.Item><Form.Item name="boughtOn" label="購入日"><DayInput past /></Form.Item><Form.Item name="price" label="購入價格（元，員工看不到）"><InputNumber min={0} precision={0} style={{ width: '100%' }} /></Form.Item>
    <Form.Item name="warrantyUntil" label="保固到期日" extra="到期前 60 天和 30 天會提醒。"><DayInput /></Form.Item><Form.Item name="vendorId" label="維修廠商"><Select allowClear options={s.vendors.map((x) => ({ value: x.id, label: x.name }))} /></Form.Item><Form.Item name="partIds" label="適用耗材"><Select mode="multiple" optionFilterProp="label" options={s.parts.map((p) => ({ value: p.id, label: p.name }))} /></Form.Item>
    <Form.Item name="note" label="備註"><Input.TextArea rows={2} /></Form.Item><Form.Item name="verified" valuePropName="checked"><Checkbox>已到現場確認資料</Checkbox></Form.Item></Form></Modal>
}
function PartModal({ init, onClose }: { init: Partial<Part>; onClose: () => void }) {
  const { state: s, user, act } = useStore(); const [form] = Form.useForm(); const places = Form.useWatch('places', form) as Place[] | undefined
  const mine = init.id ? s.specs.filter((x) => x.partId === init.id && canManageSite(user, x.site)) : [], other = init.id ? s.specs.filter((x) => x.partId === init.id && !canManageSite(user, x.site)).length : 0
  const ok = async () => { const v = await form.validateFields().catch(() => null); if (!v) return
    if (act((d, u, t) => savePart(d, u, t, init.id, { name: v.name, spec: v.spec ?? '', buyFrom: v.buyFrom ?? '' }, (v.places ?? []).map((p: Place, i: number) => ({ ...p, id: form.getFieldValue(['places', i, 'id']) }))), '已儲存耗材規格').ok) onClose() }
  return <Modal open width={640} title={init.id ? '編輯耗材規格' : '新增耗材規格'} okText="儲存規格" cancelText="取消" onOk={ok} onCancel={onClose}><Form form={form} layout="vertical" requiredMark={false} initialValues={{ ...init, places: mine }}>
    <Form.Item name="name" label="耗材名稱" rules={req('請填寫耗材名稱')}><Input placeholder="例如：12cm LED 崁燈" /></Form.Item><Form.Item name="spec" label="品牌、型號、規格"><Input.TextArea rows={2} /></Form.Item><Form.Item name="buyFrom" label="購買處（選填）"><Input /></Form.Item>
    <h3 style={{ marginBottom: 4 }}>用在哪裡</h3><p className="muted small" style={{ marginTop: 0 }}>設備專用的耗材，請到那台設備的「適用耗材」選擇。{other > 0 && `另有 ${other} 個其他據點的位置，不會受影響。`}</p>
    <Form.List name="places">{(fs, { add, remove }) => <>{fs.map((f) => { const site = places?.[f.name]?.site; return <div className="card" key={f.key} style={{ marginBottom: 12, padding: 16 }}>
      <Form.Item name={[f.name, 'site']} label="據點" rules={req('請選擇據點')}><SiteSelect manage onChange={() => form.setFieldValue(['places', f.name, 'locationIds'], [])} /></Form.Item><Form.Item name={[f.name, 'locationIds']} label="區域（可多選）" rules={req('請選擇區域')}><Select mode="multiple" optionFilterProp="label" options={s.locations.filter((l) => l.site === site).map((l) => ({ value: l.id, label: l.name }))} /></Form.Item>
      <Form.Item name={[f.name, 'place']} label="細部位置（選填）"><Input placeholder="例如：各淋浴間" /></Form.Item><Form.Item name={[f.name, 'spec']} label="這裡的規格（和上面不同才填）"><Input /></Form.Item>
      <div className="row" style={{ justifyContent: 'space-between' }}><Form.Item name={[f.name, 'verified']} valuePropName="checked" style={{ margin: 0 }}><Checkbox>已到現場確認</Checkbox></Form.Item><Button onClick={() => remove(f.name)}>移除這個位置</Button></div></div> })}<Button onClick={() => add({ site: user.site, locationIds: [] })}>新增位置</Button></>}</Form.List></Form></Modal>
}
