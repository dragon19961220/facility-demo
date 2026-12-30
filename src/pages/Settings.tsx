import { App, Button, Form, Input, Modal, Radio, Select } from 'antd'
import { useState } from 'react'
import { isOpen, newId, seesAllSites } from '../rules'
import { useStore } from '../store'
import { Role, ROLE_NAME, Season, SiteId, State, User } from '../types'
import { TermCard } from './Terms'
import { Head, SiteSelect, useUserOptions } from '../ui'
const req = (message: string) => [{ required: true, message }]
export function Settings() {
  const { state: s, act, reset } = useStore(); const { modal, message } = App.useApp(); const [form] = Form.useForm(); const [add, setAdd] = useState<'user' | 'loc'>(); const fixers = useUserOptions(['maintainer']); const role = Form.useWatch('role', form) as Role | undefined
  const set = (fn: (d: State) => void) => act((d, u) => { if (!seesAllSites(u)) throw new Error('你沒有修改設定的權限'); fn(d) }, '已儲存設定')
  const save = async () => { const v = await form.validateFields().catch(() => null); if (!v) return
    const r = set((d) => { if (add === 'loc') d.locations.push({ id: newId(d, 'loc'), site: v.site, name: v.name.trim() }); else { const u: User = { id: newId(d, 'u'), name: v.name.trim(), role: v.role, site: v.role === 'staff' || v.role === 'siteManager' ? v.site : undefined }; d.users.push(u); if (u.role === 'siteManager') d.sites.find((x) => x.id === u.site)!.managerIds.push(u.id) } }); if (r.ok) setAdd(undefined) }
  return <>
    <Head title="設定" sub="換人時在這裡調整，不需要改程式。" />
    <section className="card"><h2>設備用夏令或冬令</h2><p className="muted mid" style={{ marginTop: 0 }}>設備資料會標出目前該用的設定值。冬令表定到 4/30，5 月起為夏令；提前或延後時在這裡切換。</p>
      <Radio.Group optionType="button" value={s.season} options={['夏令', '冬令']} onChange={(e) => set((d) => { d.season = e.target.value as Season })} /></section>
    <TermCard />
    <section className="card"><h2>維修專員</h2><p className="muted mid" style={{ marginTop: 0 }}>轉單、逾時案件和沒有現場主管的據點，都會派給這個人。更換後，未結案件會一併移交。</p>
      <Select aria-label="維修專員" style={{ width: 260 }} value={s.maintainerId} options={fixers} onChange={(v) => set((d) => { d.cases.forEach((c) => { if (c.assigneeId === d.maintainerId && isOpen(c)) c.assigneeId = v }); d.maintainerId = v })} /></section>
    <section className="card"><h2>據點與現場主管</h2><div className="grid" style={{ margin: 0 }}>{s.sites.map((x) => <div key={x.id}><h3>{x.name}</h3>
      <Form layout="vertical"><Form.Item label="現場主管" extra={x.managerIds.length ? undefined : '沒有設定主管，新案件會直接派給維修專員。'}><Select mode="multiple" value={x.managerIds} options={s.users.filter((u) => u.role === 'siteManager' && u.site === x.id).map((u) => ({ value: u.id, label: u.name }))} onChange={(v) => set((d) => { d.sites.find((y) => y.id === x.id)!.managerIds = v })} /></Form.Item>
        <Form.Item label="公司全名（用於請購內容）"><Input defaultValue={x.company} placeholder="{{COMPANY_NAME}}" onBlur={(e) => { const v = e.target.value.trim(); if (v !== x.company) set((d) => { d.sites.find((y) => y.id === x.id)!.company = v }) }} /></Form.Item></Form></div>)}</div></section>
    <section className="card"><h2>人員與區域</h2><div className="row"><Button onClick={() => { form.resetFields(); setAdd('user') }}>新增人員</Button><Button onClick={() => { form.resetFields(); setAdd('loc') }}>新增區域</Button></div></section>
    <section className="card"><h2>展示資料</h2><p className="muted mid" style={{ marginTop: 0 }}>清除這台裝置上的所有操作，回到一開始的內容。報修表的案件會重新讀取。</p><Button danger onClick={() => modal.confirm({ title: '要重設展示資料嗎？', content: '這台裝置上新增和修改的內容都會消失，無法復原。', okText: '重設資料', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { reset(); message.success('已重設展示資料') } })}>重設展示資料</Button></section>
    {add && <Modal open title={add === 'user' ? '新增人員' : '新增區域'} okText="新增" cancelText="取消" onOk={save} onCancel={() => setAdd(undefined)}><Form form={form} layout="vertical" requiredMark={false}>
      {add === 'user' && <><Form.Item name="name" label="顯示名稱" extra="展示版請用職稱，不要填真實姓名。" rules={req('請填寫名稱')}><Input /></Form.Item><Form.Item name="role" label="角色" rules={req('請選擇角色')}><Select options={(Object.keys(ROLE_NAME) as Role[]).map((r) => ({ value: r, label: ROLE_NAME[r] }))} /></Form.Item></>}
      {(add === 'loc' || role === 'staff' || role === 'siteManager') && <Form.Item<{ site: SiteId }> name="site" label="據點" rules={req('請選擇據點')}><SiteSelect any /></Form.Item>}
      {add === 'loc' && <><Form.Item name="name" label="區域名稱" extra="用統稱就好，細部位置由報修人自己輸入。" rules={req('請填寫區域名稱')}><Input placeholder="例如：淋浴更衣區" /></Form.Item></>}</Form></Modal>}
  </>
}
