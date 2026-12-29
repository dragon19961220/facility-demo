import { CloseOutlined, EditOutlined } from '@ant-design/icons'
import { App, Button, Collapse, Form, Input, Modal } from 'antd'
import { useState } from 'react'
import * as R from '../rules'
import { go, useStore } from '../store'
import { SeasonSetting, Sop, Standard } from '../types'
import { Empty, fmtDay, Head, money, openCase, PhotoInput, Photos, Pill } from '../ui'
import { Check, EqModal } from './Equipment'
import { TaskPill, taskWhen } from './Maintenance'

export function EquipmentDetail({ id }: { id: string }) {
  const { state: s, user, now, act } = useStore(); const { modal } = App.useApp(); const [form] = Form.useForm(), [vf] = Form.useForm()
  const [edit, setEdit] = useState(false), [vals, setVals] = useState(false), [sop, setSop] = useState<Partial<Sop>>()
  const e = s.equipment.find((x) => x.id === id)
  if (!e || !R.canSeeSite(user, e.site)) return <><Head title="找不到設備" /><Button onClick={() => go('/equipment')}>回到設備清單</Button></>
  const can = R.canManageSite(user, e.site), hist = s.cases.filter((c) => c.equipmentId === id), tasks = s.tasks.filter((t) => t.equipmentIds?.includes(id)), summer = s.season === '夏令', letter = e.category === '過濾桶' ? e.name.slice(-1) : '', wash = s.washes.filter((w) => letter && w.site === e.site && !w.done && w.tanks.includes(letter)).sort((a, b) => a.start.localeCompare(b.start))[0]
  const openSop = (x: Partial<Sop>) => { form.resetFields(); form.setFieldsValue({ title: x.title, steps: x.steps?.join('\n'), caution: x.steps?.length ? x.caution : '', photos: x.photos ?? [] }); setSop(x) }
  const saveSop = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, u, t) => R.saveSop(d, u, t, id, { ...v, id: sop!.id }), '已儲存 SOP').ok) setSop(undefined) }
  const openVals = () => { vf.setFieldsValue({ standards: e.standards, settings: e.settings }); setVals(true) }
  const saveVals = async () => { const v = await vf.validateFields().catch(() => null); if (v && act((d, u, t) => R.saveValues(d, u, t, id, (v.standards ?? []) as Standard[], (v.settings ?? []) as SeasonSetting[]), '已儲存設定值').ok) setVals(false) }
  const need = (message: string) => [{ required: true, whitespace: true, message }]
  return <>
    <Head title={e.name} sub={`${R.siteOf(s, e.site).name}　${R.placeOf(s, e)}`}><div className="row"><Button onClick={() => go('/equipment')}>回到設備清單</Button>{can && <Button onClick={() => setEdit(true)}>編輯基本資料</Button>}</div></Head>
    <div className="two"><div>
      <section className="card"><div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}><h2>標準值</h2>{can && <Button icon={<EditOutlined />} onClick={openVals}>編輯標準值與季節設定</Button>}</div>
        {e.standards.length ? <table className="vals"><thead><tr><th>項目</th><th>正常範圍</th></tr></thead><tbody>{e.standards.map((x, i) => <tr key={i}><td>{x.item}</td><td className="num">{x.range}</td></tr>)}</tbody></table> : <Empty>還沒有標準值。</Empty>}</section>
      <section className="card"><h2>夏令與冬令設定</h2>
        {e.settings.length ? <table className="vals"><thead><tr><th>項目</th><th>夏令{summer && '（目前）'}</th><th>冬令{!summer && '（目前）'}</th></tr></thead><tbody>{e.settings.map((x, i) => <tr key={i}><td>{x.item}</td><td className={summer ? 'now' : ''}>{x.summer || '—'}</td><td className={summer ? '' : 'now'}>{x.winter || '—'}</td></tr>)}</tbody></table> : <Empty>這台設備沒有季節設定。</Empty>}</section>
      <section className="card"><div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}><h2>保養與操作 SOP</h2>{can && <Button type="primary" onClick={() => openSop({})}>新增 SOP</Button>}</div>
        {e.sops.length ? <Collapse items={e.sops.map((x) => ({ key: x.id, label: <span className="row"><b>{x.title}</b>{!x.steps.length && <Pill tone="warn">內容待補</Pill>}</span>, children: <>
          {x.caution && <p style={{ margin: 0 }}><Pill tone="warn">注意</Pill>　{x.caution}</p>}<ol className="steps">{x.steps.map((t, i) => <li key={i}>{t}</li>)}</ol>{!!x.photos.length && <Photos list={x.photos} />}
          <div className="row" style={{ marginTop: 12 }}><span className="muted small">{fmtDay(x.updatedAt)} 由{x.updatedBy}更新</span>{can && <><Button size="small" onClick={() => openSop(x)}>編輯</Button><Button size="small" type="text" onClick={() => modal.confirm({ title: `要刪除「${x.title}」嗎？`, content: '刪除後可以到「花費與稽核」的修改紀錄復原。', okText: '刪除 SOP', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { act((d, u, t) => R.deleteSop(d, u, t, id, x.id), '已刪除 SOP') } })}>刪除</Button></>}</div></> }))} /> : <Empty>還沒有 SOP。可以新增正逆洗、清潔或開關機步驟。</Empty>}</section>
    </div><div>
      <section className="card"><h2>基本資料</h2>{!!e.photos.length && <div style={{ marginBottom: 12 }}><Photos list={e.photos} /></div>}<dl className="kv"><dt>資料</dt><dd><Check ok={e.verified} /></dd><dt>使用狀態</dt><dd>{e.status}</dd><dt>購入日</dt><dd>{fmtDay(e.boughtOn)}</dd>{R.canSeeMoney(user) && <><dt>購入價格</dt><dd>{e.price != null ? `${money(e.price)} 元` : '—'}</dd><dt>累計維修</dt><dd>{money(R.costEntries(s).filter((x) => x.equipmentId === id).reduce((n, x) => n + x.amount, 0))} 元</dd></>}<dt>品牌型號</dt><dd>{[e.brand, e.model].filter(Boolean).join(' ') || '待確認'}</dd>{e.filter && <><dt>過濾系統</dt><dd>{e.filter}</dd></>}<dt>序號</dt><dd>{e.serial || '待確認'}</dd>{(e.refrigerant || e.category === '熱泵空調') && <><dt>冷媒</dt><dd>{e.refrigerant || '待確認'}</dd></>}<dt>保固到期</dt><dd>{fmtDay(e.warrantyUntil)}{e.warrantyUntil && (R.inWarranty(e, now) ? '（保固內）' : '（已過保固）')}</dd><dt>維修廠商</dt><dd>{s.vendors.find((x) => x.id === e.vendorId)?.name ?? '—'}</dd><dt>適用耗材</dt><dd>{e.partIds.map((p) => R.partName(s, p)).join('、') || '—'}</dd><dt>備註</dt><dd>{e.note || '—'}</dd></dl></section>
      <section className="card"><h2>定期保養</h2>{letter && <p style={{ marginTop: 0 }}>正逆洗排程：{wash ? `${fmtDay(wash.start)} 那週` : '還沒排定'}　<Button size="small" onClick={() => go('/equipment?tab=wash')}>查看正逆洗紀錄</Button></p>}{letter && !tasks.length ? null : tasks.length ? <ul className="list">{tasks.map((t) => <li key={t.id} className="row" style={{ justifyContent: 'space-between' }}><span>{t.title}<br /><span className="muted small">{taskWhen(t)}</span></span><TaskPill t={t} /></li>)}</ul> : <Empty>還沒有排定。可以到「定期保養」新增並選擇這台設備。</Empty>}</section>
      <section className="card"><h2>維修史</h2>{hist.length ? <ul className="list">{hist.map((c) => <li key={c.id}><button className="item" onClick={() => openCase(c.id)}><span><b>{c.desc}</b><br /><span className="muted small">{fmtDay(c.createdAt)}　{c.resolution ?? c.status}</span></span></button></li>)}</ul> : <Empty>還沒有維修紀錄。</Empty>}</section>
    </div></div>
    {edit && <EqModal init={e} onClose={() => setEdit(false)} />}
    {sop && <Modal open width={640} title={sop.id ? '編輯 SOP' : '新增 SOP'} okText="儲存 SOP" cancelText="取消" onOk={saveSop} onCancel={() => setSop(undefined)}><Form form={form} layout="vertical" requiredMark={false}>
      <Form.Item name="title" label="名稱" rules={need('請填寫 SOP 名稱')}><Input placeholder="例如：正逆洗" /></Form.Item><Form.Item name="steps" label="步驟" extra="一行一個步驟，會自動編號。" rules={need('請至少填寫一個步驟')}><Input.TextArea autoSize={{ minRows: 6, maxRows: 16 }} /></Form.Item><Form.Item name="caution" label="注意事項（選填）"><Input.TextArea rows={2} /></Form.Item><Form.Item name="photos" label="照片（選填）"><PhotoInput max={5} /></Form.Item></Form></Modal>}
    {vals && <Modal open width={760} title="標準值與季節設定" okText="儲存設定值" cancelText="取消" onOk={saveVals} onCancel={() => setVals(false)}><Form form={vf} layout="vertical" requiredMark={false}>
      <h3 style={{ marginBottom: 8 }}>標準值</h3><Form.List name="standards">{(fs, { add, remove }) => <>{fs.map((f) => <div className="fl s2" key={f.key}><Form.Item name={[f.name, 'item']}><Input aria-label="項目" placeholder="項目，例如：壓力" /></Form.Item><Form.Item name={[f.name, 'range']}><Input aria-label="正常範圍" placeholder="正常範圍，例如：1.0～1.5 kg/cm²" /></Form.Item><Button aria-label="移除" icon={<CloseOutlined />} onClick={() => remove(f.name)} /></div>)}<Button onClick={() => add({ item: '', range: '' })}>新增標準值</Button></>}</Form.List>
      <h3 style={{ margin: '24px 0 8px' }}>夏令與冬令設定</h3><Form.List name="settings">{(fs, { add, remove }) => <>{fs.map((f) => <div className="fl s3" key={f.key}><Form.Item name={[f.name, 'item']}><Input aria-label="項目" placeholder="項目，例如：開啟時間" /></Form.Item><Form.Item name={[f.name, 'summer']}><Input.TextArea autoSize aria-label="夏令" placeholder="夏令" /></Form.Item><Form.Item name={[f.name, 'winter']}><Input.TextArea autoSize aria-label="冬令" placeholder="冬令" /></Form.Item><Button aria-label="移除" icon={<CloseOutlined />} onClick={() => remove(f.name)} /></div>)}<Button onClick={() => add({ item: '', summer: '', winter: '' })}>新增季節設定</Button></>}</Form.List></Form></Modal>}
  </>
}
