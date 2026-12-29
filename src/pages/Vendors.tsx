import { CloseOutlined } from '@ant-design/icons'
import { Button, Form, Input, Modal, Select, Table, Tabs } from 'antd'
import { useState } from 'react'
import { canManageSite, contactError, renewContract, saveRow, saveVendor, seesAllSites, siteOf } from '../rules'
import { useStore } from '../store'
import { CONTACT_KINDS, Contract, Vendor, VendorContact } from '../types'
import { BySite, Contacts, DayInput, FileInput, FileLink, fmtDay, Head, Pill, SiteSelect } from '../ui'
import { Due } from './Maintenance'
const req = (message: string) => [{ required: true, message }]
const HINT: Record<VendorContact['kind'], string> = { Line: 'Line ID 或加好友網址', 'E-mail': 'name@example.com', 電話: '04-0000-0000#12', 手機: '0900-000-000', 傳真: '04-0000-0000', 其他: '例如：官網表單網址' }
/** 可以加很多筆；先選方式，再填內容。空白的那筆不會儲存 */
const ContactFields = () => <Form.Item label="聯絡方式" style={{ marginBottom: 24 }}><Form.List name="contacts">{(rows, { add, remove }) => <>
  {rows.map(({ key, name }) => <div className="ct" key={key}>
    <Form.Item name={[name, 'kind']}><Select aria-label="聯絡方式種類" options={CONTACT_KINDS.map((value) => ({ value, label: value }))} /></Form.Item>
    <Form.Item noStyle shouldUpdate>{({ getFieldValue }) => <Form.Item name={[name, 'value']} dependencies={[['contacts', name, 'kind']]} rules={[{ validator: (_, value) => { const e = contactError({ kind: getFieldValue(['contacts', name, 'kind']), value }); return e ? Promise.reject(new Error(e)) : Promise.resolve() } }]}><Input aria-label="聯絡內容" placeholder={HINT[getFieldValue(['contacts', name, 'kind']) as VendorContact['kind']]} /></Form.Item>}</Form.Item>
    <Form.Item name={[name, 'who']}><Input aria-label="聯絡人（選填）" placeholder="聯絡人（選填）" /></Form.Item>
    <Button aria-label="移除這筆聯絡方式" icon={<CloseOutlined />} onClick={() => remove(name)} /></div>)}
  <Button onClick={() => add({ kind: '電話', value: '' })}>再加一種聯絡方式</Button></>}</Form.List></Form.Item>
export function Vendors() {
  const { state: s, user, act } = useStore(); const [form] = Form.useForm(); const [vd, setVd] = useState<Partial<Vendor>>(), [ct, setCt] = useState<{ old?: Contract }>()
  const name = (id: string) => s.vendors.find((v) => v.id === id)?.name ?? '—', cs = s.contracts.filter((c) => canManageSite(user, c.site)).sort((a, b) => Number(!!a.renewedBy) - Number(!!b.renewedBy) || a.end.localeCompare(b.end))
  const saveV = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, u, t) => saveVendor(d, u, t, vd!.id, v), '已儲存廠商').ok) setVd(undefined) }
  const saveC = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, u, t) => { if (ct!.old) renewContract(d, u, t, ct!.old.id, v.start, v.end, v.file); else { if (!canManageSite(u, v.site)) throw new Error('你沒有新增這個據點合約的權限'); if (v.end <= v.start) throw new Error('到期日必須晚於起始日'); saveRow<Contract>(d, u, t, 'contracts', 'k', undefined, v.title, v.site, v) } }, '已儲存合約').ok) setCt(undefined) }
  return <>
    <Head title="廠商與合約" sub="合約到期前 60 天和 30 天會提醒，逾期後每週提醒，直到登錄續約。"><div className="row"><Button onClick={() => { form.resetFields(); setVd({ contacts: [{ kind: 'Line', value: '' }] }) }}>新增廠商</Button><Button type="primary" onClick={() => { form.resetFields(); setCt({}) }}>新增合約</Button></div></Head>
    <section className="card"><Tabs items={[
      { key: 'c', label: '合約', children: seesAllSites(user) ? <BySite label="合約" items={cs} note={(l) => [...new Set(l.map((c) => name(c.vendorId)))].join('／')} empty="還沒有合約" cell={(c) => <><span className="row">{c.renewedBy ? <Pill tone="off">已續約</Pill> : <Due date={c.end} lead={60} />}<span className="mid num">{fmtDay(c.end)} 到期</span></span><span className="muted small num">{fmtDay(c.start)}～{fmtDay(c.end)}</span><span className="row">{!c.renewedBy && <Button size="small" onClick={() => { form.resetFields(); setCt({ old: c }) }}>登錄續約</Button>}{c.file ? <FileLink file={c.file} /> : <span className="muted small">檔案未上傳</span>}</span></>} /> : <Table<Contract> rowKey="id" dataSource={cs} scroll={{ x: 880 }} pagination={false} locale={{ emptyText: '還沒有合約' }} columns={[{ title: '合約', fixed: 'left', width: 180, dataIndex: 'title' }, { title: '據點', render: (_, c) => siteOf(s, c.site).name }, { title: '廠商', render: (_, c) => name(c.vendorId) }, { title: '期間', render: (_, c) => `${fmtDay(c.start)}～${fmtDay(c.end)}` }, { title: '狀態', render: (_, c) => c.renewedBy ? <Pill tone="off">已續約</Pill> : <Due date={c.end} lead={60} /> }, { title: '檔案', render: (_, c) => c.file ? <FileLink file={c.file} /> : '未上傳' }, { title: '動作', render: (_, c) => !c.renewedBy && <Button size="small" onClick={() => { form.resetFields(); setCt({ old: c }) }}>登錄續約</Button> }]} /> },
      { key: 'v', label: '廠商', children: <Table<Vendor> rowKey="id" dataSource={s.vendors} scroll={{ x: 760 }} pagination={false} columns={[{ title: '廠商', fixed: 'left', width: 200, dataIndex: 'name' }, { title: '類別', dataIndex: 'trade' }, { title: '聯絡方式', render: (_, v) => v.contacts.length ? <Contacts list={v.contacts} /> : '待補' }, { title: '備註', render: (_, v) => v.note || '—' }, { title: '動作', render: (_, v) => <Button size="small" onClick={() => { form.resetFields(); setVd(v.contacts.length ? v : { ...v, contacts: [{ kind: 'Line', value: '' }] }) }}>編輯</Button> }]} /> },
    ]} /></section>
    {vd && <Modal open title={vd.id ? '編輯廠商' : '新增廠商'} okText="儲存廠商" cancelText="取消" onOk={saveV} onCancel={() => setVd(undefined)}><Form form={form} layout="vertical" requiredMark={false} initialValues={vd}><Form.Item name="name" label="廠商名稱" rules={req('請填寫廠商名稱')}><Input /></Form.Item><Form.Item name="trade" label="類別" rules={req('請填寫類別')}><Input placeholder="木工、油漆、水電" /></Form.Item><ContactFields /><Form.Item name="note" label="備註"><Input.TextArea rows={2} /></Form.Item></Form></Modal>}
    {ct && <Modal open title={ct.old ? `登錄續約：${siteOf(s, ct.old.site).name} ${ct.old.title}` : '新增合約'} okText="儲存合約" cancelText="取消" onOk={saveC} onCancel={() => setCt(undefined)}><Form form={form} layout="vertical" requiredMark={false} initialValues={{ site: user.site }}>
      {!ct.old && <><Form.Item name="title" label="合約名稱" rules={req('請填寫合約名稱')}><Input /></Form.Item><Form.Item name="site" label="據點" rules={req('請選擇據點')}><SiteSelect manage /></Form.Item><Form.Item name="vendorId" label="廠商" rules={req('請選擇廠商')}><Select options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} /></Form.Item></>}
      <Form.Item name="start" label="起始日" rules={req('請選擇起始日')}><DayInput /></Form.Item><Form.Item name="end" label="到期日" rules={req('請選擇到期日')}><DayInput /></Form.Item><Form.Item name="file" label="合約檔案" extra="展示版請勿上傳真實合約。" rules={ct.old ? req('請附上新合約') : []}><FileInput /></Form.Item></Form></Modal>}
  </>
}
