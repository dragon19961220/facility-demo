import { Button, Form, Input, Modal, Steps } from 'antd'
import { useState } from 'react'
import { answerByToken, canReject, caseByToken, isDeferred, isWaiting, LIMITS, placeOf, siteOf } from '../rules'
import { useStore } from '../store'
import { fmt, fmtDay, Photos, Pill } from '../ui'

/** 報修人的免登入進度頁：只顯示自己這一件，不顯示金額、內部留言或其他案件 */
export function Track({ token }: { token?: string }) {
  const { state: s, now, act } = useStore(); const [ask, setAsk] = useState(false); const [form] = Form.useForm()
  const c = caseByToken(s, token)
  const top = <header className="topbar"><span className="title">報修進度</span></header>
  if (!c) return <>{top}<main className="public"><section className="card"><h1>找不到這筆案件</h1><p>連結可能不完整。展示版的資料只存在報修的那台裝置，換裝置會看不到。</p></section></main></>
  const step = c.status === '待受理' ? 0 : c.status === '待驗收' ? 2 : c.status === '已結案' ? 3 : 1, stopped = c.status === '無法修復／不處理' || c.status === '已退件'
  const send = async () => { const v = await form.validateFields().catch(() => null); if (v && act((d, _u, t) => answerByToken(d, t, c.token, false, v.note), '已通知負責的人').ok) setAsk(false) }
  return <>{top}<main className="public">
    <section className="card"><h1 style={{ marginTop: 0 }}>{c.item}</h1><p className="muted mid">維修單號 {c.id}　{siteOf(s, c.site).name}　{placeOf(s, c)}<br />{c.reporterName}於 {fmt(c.createdAt)} 報修</p>
      {stopped ? <p><Pill tone={c.status === '已退件' ? 'ok' : 'off'}>{c.status === '已退件' ? '退件，確認沒有壞' : c.closeKind ?? '無法修復／不處理'}</Pill><br />說明：{c.resolution}</p> : <Steps direction="vertical" size="small" current={step} status={c.status === '已結案' ? 'finish' : 'process'} items={[
        { title: '已送出', description: step === 0 ? '等主管受理' : undefined }, { title: '處理中', description: step === 1 ? (isDeferred(c) ? '目前不影響營運，季末會一起檢討。如果變嚴重，請再報修一次' : isWaiting(c) ? `${c.status}，預計 ${fmtDay(c.followUp)} 追蹤` : c.plannedDate ? `預計 ${fmtDay(c.plannedDate)} 維修` : '已有人負責') : undefined },
        { title: '等你確認', description: step === 2 ? c.resolution : undefined }, { title: '已結案', description: step === 3 ? (c.autoClosed ? '超過 7 天沒有回覆，自動結案' : fmt(c.closedAt)) : undefined }]} />}
      {c.status === '待驗收' && <><Button type="primary" onClick={() => act((d, _u, t) => answerByToken(d, t, c.token, true), '謝謝，已結案')}>已修好</Button>{!c.urgent && <p className="muted small">{LIMITS.verifyDays} 天內沒有回覆會自動結案。</p>}</>}
      {canReject(c, now) && <Button style={{ width: '100%', marginTop: 8 }} onClick={() => { form.resetFields(); setAsk(true) }}>{c.status === '已退件' ? '我還是覺得有問題' : '還有問題'}</Button>}</section>
    <section className="card"><h2>報修時</h2><p>{c.desc}</p><Photos list={c.photos} />{!!c.afterPhotos.length && <><h2 style={{ marginTop: 24 }}>修好後</h2><Photos list={c.afterPhotos} /></>}</section>
    <p className="muted small">有這個連結的人都能看到這筆案件，請不要轉傳到公開的地方。</p></main>
    {ask && <Modal open title="還有問題" okText="送出" cancelText="取消" onOk={send} onCancel={() => setAsk(false)}><Form form={form} layout="vertical" requiredMark={false}><Form.Item name="note" label="還有什麼問題" rules={[{ required: true, whitespace: true, message: '請說明還有什麼問題' }]}><Input.TextArea rows={3} maxLength={300} /></Form.Item></Form></Modal>}
  </>
}
