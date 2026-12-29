import { App, Button, Form, Input, Modal } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import * as R from '../rules'
import { useStore } from '../store'
import { Term } from '../types'
import { DayInput, Empty, fmtDay, Pill } from '../ui'

const req = (message: string) => [{ required: true, message }]
/** 設定頁的季別：每季日期不同，由使用者自己填 */
export function TermCard() {
  const { state: s, now, act } = useStore(); const { modal } = App.useApp(); const [form] = Form.useForm(); const [edit, setEdit] = useState<Partial<Term>>()
  const today = now.format('YYYY-MM-DD'), list = R.sortedTerms(s)
  const show = (t: Partial<Term>) => { form.resetFields(); form.setFieldsValue({ name: t.name, start: t.start, end: t.end, offStart: t.offStart, offEnd: t.offEnd }); setEdit(t) }
  const save = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, u) => R.saveTerm(d, u, edit!.id, v), '已儲存季別').ok) setEdit(undefined) }
  return <section className="card"><div className="row" style={{ justifyContent: 'space-between' }}><h2>季別</h2><Button onClick={() => show({})}>新增一季</Button></div>
    <p className="muted mid">日期取自學院行事曆內部版。季休開始前 14 天會提醒做季末檢討，才來得及排施工。改日期後，已經暫緩的案件會跟著更新。</p>
    {list.length ? <ul className="list">{list.map((t) => <li key={t.id} className="row" style={{ justifyContent: 'space-between' }}><span><b>{t.name}</b>　{t.start <= today && today <= t.end && <Pill tone="info">目前</Pill>}{t.draft && <Pill tone="warn">日期待確認</Pill>}<br /><span className="muted small">{fmtDay(t.start)}～{fmtDay(t.end)}，約 {Math.round((dayjs(t.end).diff(dayjs(t.start), 'day') + 1) / 7)} 週<br />{t.offStart ? `季休 ${fmtDay(t.offStart)}～${fmtDay(t.offEnd)}` : '季休日期未填'}</span></span>
      <span className="row"><Button size="small" aria-label={`編輯 ${t.name}`} onClick={() => show(t)}>編輯</Button><Button size="small" type="text" aria-label={`刪除 ${t.name}`} onClick={() => modal.confirm({ title: `要刪除「${t.name}」嗎？`, content: '只會刪除季別日期，不會刪除案件。', okText: '刪除季別', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { act((d, u) => R.deleteTermDate(d, u, t.id), '已刪除季別') } })}>刪除</Button></span></li>)}</ul> : <Empty>還沒有季別。</Empty>}
    {edit && <Modal open title={edit.id ? '編輯季別' : '新增一季'} okText="儲存季別" cancelText="取消" onOk={save} onCancel={() => setEdit(undefined)}><Form form={form} layout="vertical" requiredMark={false}>
      <Form.Item name="name" label="季別名稱" rules={req('請填寫季別名稱')}><Input placeholder="例如：2028 春 S1" /></Form.Item><Form.Item name="start" label="開始日" rules={req('請選擇開始日')}><DayInput /></Form.Item>
      <Form.Item name="end" label="結束日" rules={req('請選擇結束日')}><DayInput /></Form.Item>
      <Form.Item name="offStart" label="季休開始日（選填）" extra="連續停課的那幾天，可以安排施工。"><DayInput /></Form.Item><Form.Item name="offEnd" label="季休結束日（選填）"><DayInput /></Form.Item></Form></Modal>}
  </section>
}
