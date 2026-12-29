import { App, AutoComplete, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Table } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import * as R from '../rules'
import { useStore } from '../store'
import { SiteId, WashWeek } from '../types'
import { DayInput, downloadCsv, fmtDay, Pill } from '../ui'

const req = (message: string) => [{ required: true, message }]
const span = (start: string) => `${dayjs(start).format('M/D')}～${dayjs(start).add(6, 'day').format('M/D')}`

/** 正逆洗參考紀錄：放在設備資料裡，只做記錄，不提醒 */
export function Wash() {
  const { state: s, user, now, act } = useStore(); const { modal } = App.useApp(); const [form] = Form.useForm()
  const sites = R.WASH_SITES.filter((x) => R.canSeeSite(user, x)), today = now.format('YYYY-MM-DD')
  const [site, setSite] = useState<SiteId>(sites.at(-1)!), [term, setTerm] = useState<string>(), [add, setAdd] = useState(false), [off, setOff] = useState<string[]>([]), [done, setDone] = useState<WashWeek>(), [edit, setEdit] = useState<WashWeek>()
  const first = Form.useWatch('first', form) as string | undefined, ph = Form.useWatch('ph', form) as number | undefined
  const all = s.washes.filter((w) => w.site === site).sort((a, b) => a.start.localeCompare(b.start)), terms = [...new Set(all.map((w) => w.term))]
  const current = all.find((w) => !w.done)?.term ?? terms.at(-1), shown = term && terms.includes(term) ? term : current
  const list = all.filter((w) => w.term === shown), can = R.canManageSite(user, site)
  const picked = first ? R.termWeeks(first, off) : [], offered = picked.length ? Array.from({ length: dayjs(picked.at(-1)).diff(dayjs(R.mondayOf(dayjs(first))), 'week') + 1 }, (_, i) => dayjs(R.mondayOf(dayjs(first))).add(i, 'week').format('YYYY-MM-DD')) : []
  const ok = async () => form.validateFields().catch(() => null)
  const saveTerm = async () => { const v = await ok(); if (v && act((d, u) => R.createTerm(d, u, site, v.term, v.first, off), '已建立正逆洗排程').ok) { setTerm(v.term.trim()); setAdd(false) } }
  const saveDone = async () => { const v = await ok(); if (v && act((d, u, t) => R.completeWash(d, u, t, done!.id, v), '已儲存正逆洗紀錄').ok) setDone(undefined) }
  const saveEdit = async () => { const v = await ok(); if (v && act((d, u) => R.editWash(d, u, edit!.id, v.start, v.tanks), '已修改週次').ok) setEdit(undefined) }
  const status = (w: WashWeek) => w.done ? <Pill tone="ok">已完成</Pill> : R.washEnd(w) < today ? <Pill tone={R.washMissed(w, now) ? 'err' : 'off'}>沒有紀錄</Pill> : w.start <= today ? <Pill tone="warn">本週</Pill> : <Pill tone="off">未到</Pill>
  return <>
    <p className="mid" style={{ marginTop: 0 }}>過了一週還沒有紀錄，會通知現場主管。一季 16 週，沒上課的週不排；北屯每週洗兩桶、三週一輪，每季從 A、B 桶開始。</p>
    <div className="filters">
      <Select aria-label="據點" value={site} onChange={(v) => { setSite(v); setTerm(undefined) }} options={sites.map((x) => ({ value: x, label: R.siteOf(s, x).name }))} />
      {!!terms.length && <Select aria-label="季別" value={shown} onChange={setTerm} options={terms.map((x) => ({ value: x, label: x }))} />}
      {can && !!list.length && !list.some((w) => w.done) && <Button onClick={() => modal.confirm({ title: `要刪除「${shown}」的排程嗎？`, content: '這一季還沒有完成紀錄。刪除後無法復原。', okText: '刪除這一季', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { act((d, u) => R.deleteTerm(d, u, site, shown!), '已刪除排程') } })}>刪除這一季</Button>}
      <Button disabled={!list.length} onClick={() => downloadCsv(`正逆洗_${shown}`, [['據點', '季別', '週次', '日期', '過濾桶', '完成日', '記錄人', 'pH', '檸檬酸（g）', '備註'], ...list.map((w) => [R.siteOf(s, w.site).name, w.term, w.no, span(w.start), w.tanks.join('、'), w.done ? fmtDay(w.done.on) : '', w.done?.by ?? '', w.done?.ph ?? '', w.done?.acid ?? '', w.done?.note ?? ''])])}>匯出這一季</Button>
      {can && <Button onClick={() => { form.resetFields(); setOff([]); setAdd(true) }}>建立新一季</Button>}
    </div>
      <Table<WashWeek> rowKey="id" dataSource={list} pagination={false} scroll={{ x: 760 }} locale={{ emptyText: '還沒有排程' }} columns={[
        { title: '週次', fixed: 'left', width: 100, render: (_, w) => `第 ${w.no} 週` }, { title: '日期', render: (_, w) => span(w.start) }, { title: '清洗', render: (_, w) => <b>{w.tanks.join('、')} 桶</b> }, { title: '狀態', render: (_, w) => status(w) },
        { title: '紀錄', render: (_, w) => w.done ? <>{fmtDay(w.done.on)}　{w.done.by}{w.done.ph != null && <><br /><span className="muted small">pH {w.done.ph}，{w.done.acid ? `檸檬酸 ${w.done.acid} g` : '沒有加酸'}</span></>}{w.done.note && <><br /><span className="muted small">{w.done.note}</span></>}</> : '—' },
        { title: '動作', width: 180, render: (_, w) => w.done ? null : <span className="row">{w.start <= today && <Button size="small" onClick={() => { form.resetFields(); setDone(w) }}>記錄</Button>}{can && <Button size="small" onClick={() => { form.resetFields(); setEdit(w) }}>調整</Button>}</span> }]} />
    {add && <Modal open width={640} title={`建立新一季：${R.siteOf(s, site).name}`} okText="建立排程" cancelText="取消" onOk={saveTerm} onCancel={() => setAdd(false)}><Form form={form} layout="vertical" requiredMark={false}>
      <Form.Item name="term" label="季別名稱" rules={req('請填寫季別名稱')}><AutoComplete placeholder="選擇或自己輸入" options={R.sortedTerms(s).map((x) => ({ value: x.name }))} onSelect={(v: string) => { const x = s.terms.find((y) => y.name === v); if (x) { form.setFieldValue('first', x.start); setOff(R.offWeeks(x)) } }} /></Form.Item><Form.Item name="first" label="第一週（選那週的任何一天）" rules={req('請選擇第一週')}><DayInput /></Form.Item>
      {!!offered.length && <><p style={{ margin: '0 0 8px' }}>取消勾選沒上課的週，系統會自動往後補滿 16 週。</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: 8 }}>{offered.map((d) => { const n = picked.indexOf(d) + 1; return <Checkbox key={d} checked={n > 0} onChange={() => setOff(n ? [...off, d] : off.filter((x) => x !== d))}>{span(d)}　{n ? `第 ${n} 週 ${R.washTanks(site, n).join('、')}` : '不洗'}</Checkbox> })}</div></>}</Form></Modal>}
    {done && <Modal open title={`記錄第 ${done.no} 週正逆洗：${done.tanks.join('、')} 桶`} okText="儲存紀錄" cancelText="取消" onOk={saveDone} onCancel={() => setDone(undefined)}><Form form={form} layout="vertical" requiredMark={false} initialValues={{ on: today }}>
      <Form.Item name="on" label="完成日" rules={req('請選擇完成日')}><DayInput past /></Form.Item>
      {site === 'A02' && <><Form.Item name="ph" label="加酸前的 pH" rules={req('請填寫 pH')} extra={ph != null ? R.acidAdvice(ph) : undefined}><InputNumber min={0} max={14} step={0.1} /></Form.Item><Form.Item name="acid" label="檸檬酸用量（g，沒加可不填）" extra="檸檬酸不可和含氯藥劑混合或共用水桶。"><InputNumber min={0} max={5000} step={100} /></Form.Item></>}
      <Form.Item name="note" label="備註（選填）"><Input.TextArea rows={2} /></Form.Item></Form></Modal>}
    {edit && <Modal open title={`調整第 ${edit.no} 週`} okText="儲存調整" cancelText="取消" onOk={saveEdit} onCancel={() => setEdit(undefined)}><Form form={form} layout="vertical" requiredMark={false} initialValues={edit}>
      <Form.Item name="start" label="改到哪一週（選那週的任何一天）" rules={req('請選擇日期')}><DayInput /></Form.Item><Form.Item name="tanks" label="清洗的過濾桶" rules={req('請至少選一桶')}><Checkbox.Group options={(site === 'A02' ? ['A', 'B', 'C'] : ['A', 'B']).map((x) => ({ value: x, label: `${x} 桶` }))} /></Form.Item></Form></Modal>}
  </>
}
