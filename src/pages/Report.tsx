import { CheckCircleOutlined } from '@ant-design/icons'
import { Button, Checkbox, Form, Input, Radio, Select } from 'antd'
import { useEffect, useState } from 'react'
import { reporters } from '../hrm'
import { canSeeSite, caseByToken, createCase, isOpen, LIMITS, NewCase, siteOf, trackLink } from '../rules'
import { go, useRoute, useStore } from '../store'
import { SiteId } from '../types'
import { Head, openCase, PhotoInput, Pill, SiteSelect, useLocationOptions } from '../ui'
import { CaseList } from './Home'

const OTHER = '__other'
const remembered = () => { try { return localStorage.getItem('reporter') ?? undefined } catch { return undefined } }

const mine = (): string[] => { try { return JSON.parse(localStorage.getItem('myReports') ?? '[]') } catch { return [] } }
const keep = (token: string) => { try { localStorage.setItem('myReports', JSON.stringify([token, ...mine()].slice(0, 5))) } catch { /* 無痕模式 */ } }

function ReportForm({ site: fixed, loc, reporter, onDone, onLoc }: { site?: SiteId; loc?: string; reporter?: string; onDone: (id: string, site: SiteId) => void; onLoc?: (v?: string) => void }) {
  const { state, user, act } = useStore(); const [form] = Form.useForm()
  const site = (Form.useWatch('site', form) as SiteId | undefined) ?? fixed, who = Form.useWatch('reporterId', form)
  const areas = useLocationOptions(site)
  const submit = (v: NewCase) => {
    const known = v.reporterId !== OTHER ? v.reporterId : undefined
    const r = act((s, _u, now) => createCase(s, now, { ...v, site: v.site ?? fixed!, place: v.place ?? '', urgent: !!v.urgent, reporterId: known }).id, '已送出報修')
    if (!r.ok) return
    if (known) try { localStorage.setItem('reporter', known) } catch { /* 無痕模式 */ }
    onDone(r.value!, v.site ?? fixed!)
  }
  return <Form form={form} layout="vertical" initialValues={{ site: fixed ?? user.site, locationId: loc, reporterId: state.users.some((u) => u.id === reporter) ? reporter : undefined, photos: [] }} onFinish={submit} requiredMark={false} scrollToFirstError>
    <Form.Item name="reporterId" label="報修人" rules={[{ required: true, message: '請選擇報修人' }]}><Select showSearch optionFilterProp="label" placeholder="選擇你的名字" options={[...reporters(state, site), { label: '找不到名字', options: [{ value: OTHER, label: '名單上沒有我' }] }]} /></Form.Item>
    {who === OTHER && <Form.Item name="reporterName" label="你的名字" rules={[{ required: true, whitespace: true, message: '請填寫你的名字' }]}><Input maxLength={20} /></Form.Item>}
    {!fixed && <Form.Item name="site" label="據點" rules={[{ required: true, message: '請選擇據點' }]}><SiteSelect any onChange={() => { form.setFieldValue('locationId', undefined); onLoc?.(undefined) }} /></Form.Item>}
    {site && <Form.Item name="locationId" label="區域" rules={[{ required: true, message: '請選擇區域' }]}><Radio.Group className="chips" optionType="button" options={areas} onChange={(e) => onLoc?.(e.target.value)} /></Form.Item>}
    <Form.Item name="place" label="細部位置（選填）"><Input maxLength={40} placeholder="例如：淋浴間 E、靠近脫水機" /></Form.Item>
    <Form.Item name="item" label="什麼東西壞了" rules={[{ required: true, whitespace: true, message: '請填寫物品名稱' }]}><Input maxLength={40} placeholder="例如：蓮蓬頭" /></Form.Item>
    <Form.Item name="desc" label="狀況" rules={[{ required: true, whitespace: true, message: '請描述狀況' }]}><Input.TextArea rows={2} maxLength={500} placeholder="例如：關緊還是會漏水" /></Form.Item>
    <Form.Item name="photos" label="照片" extra="至少 1 張。拍不出問題時，請拍設備本身。" rules={[{ validator: (_, v) => v?.length ? Promise.resolve() : Promise.reject(new Error('請至少附上 1 張照片')) }]}><PhotoInput max={LIMITS.maxPhotos} /></Form.Item>
    <Form.Item name="urgent" valuePropName="checked" extra="會讓人受傷、漏水、漏電，或影響上課和水質時勾選。"><Checkbox>這是緊急狀況</Checkbox></Form.Item>
    <Button type="primary" htmlType="submit">送出報修</Button>
  </Form>
}

export function Report() {
  const { state, user } = useStore(); const [loc, setLoc] = useState<string>()
  return <><Head title="我要報修" sub="送出後，現場主管會收到通知。" /><div className="two">
    <section className="card"><ReportForm reporter={user.id} onLoc={setLoc} onDone={(id, site) => canSeeSite(user, site) ? openCase(id) : go('/cases')} /></section>
    <section className="card"><h2>這個區域的未結案件</h2><CaseList list={state.cases.filter((c) => c.locationId === loc && isOpen(c) && canSeeSite(user, c.site))} empty={loc ? '目前沒有未結案件。' : '選擇區域後，會顯示是否已經有人報修。'} /></section></div></>
}

/** QR code 開啟的免登入頁。不顯示其他案件，避免把內部資料公開 */
export function PublicReport({ siteId }: { siteId?: string }) {
  const { state } = useStore(); const { query } = useRoute(); const [done, setDone] = useState<string>(), [fresh, setFresh] = useState<string>()
  const doneCase = state.cases.find((c) => c.id === done), past = mine().flatMap((t) => caseByToken(state, t) ?? [])
  const site = state.sites.find((x) => x.id === siteId)?.id, loc = state.locations.find((l) => l.id === query.get('loc') && l.site === site)?.id
  useEffect(() => { const t = state.cases.find((c) => c.id === fresh)?.token; if (t && !mine().includes(t)) keep(t) }, [fresh, state.cases])
  return <><header className="topbar"><span className="title">{site ? `${siteOf(state, site).name}設備報修` : '設備報修'}</span></header>
    <main className="public">{done
      ? <section className="card" style={{ textAlign: 'center' }}><CheckCircleOutlined style={{ fontSize: 48, color: 'var(--color-success)' }} /><h1 style={{ margin: '12px 0' }}>已送出報修</h1><p style={{ margin: 0 }}>維修單號</p><p className="num" style={{ fontSize: 24, fontWeight: 700, margin: '0 0 12px' }}>{done}</p><p>負責的人會收到通知。修好後請回來確認。</p><Button type="primary" onClick={() => go(trackLink(doneCase!))}>查看這筆的進度</Button><Button style={{ width: '100%', marginTop: 12 }} onClick={() => setDone(undefined)}>再報一筆</Button></section>
      : <section className="card"><ReportForm site={site} loc={loc} reporter={remembered()} onDone={(id) => { setDone(id); setTimeout(() => setFresh(id)); scrollTo(0, 0) }} /></section>}
      {!done && !!past.length && <section className="card"><h2>這支手機報過的案件</h2><ul className="list">{past.map((c) => <li key={c.id}><button className="item" onClick={() => go(trackLink(c))}><span><b>{c.item}</b><br /><span className="muted small">{c.id}　{c.desc}</span></span><Pill tone={c.status === '已結案' ? 'ok' : c.status === '待驗收' ? 'warn' : 'info'}>{c.status === '待驗收' ? '請確認是否修好' : c.status}</Pill></button></li>)}</ul></section>}
      <p className="muted small">展示版：資料只存在這台裝置，不會真的通知。</p></main></>
}
