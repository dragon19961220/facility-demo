import { Button, Form, Input, Modal, Select, Table } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import * as R from '../rules'
import { go, useStore } from '../store'
import { CLOSE_KINDS, RepairCase, SiteId } from '../types'
import { downloadCsv, Empty, fmtDay, Head, money, openCase, Pill, SiteSelect } from '../ui'

/** 每季末一起決定：暫緩的案件要不要修、哪些報修其實是正常狀況 */
export function Review() {
  const { state: s, user, now, act } = useStore(); const [site, setSite] = useState<SiteId>(), [stop, setStop] = useState<RepairCase>(); const [form] = Form.useForm()
  const cur = R.currentTerm(s, now), today = now.format('YYYY-MM-DD'), left = cur ? dayjs(R.reviewDay(cur)).diff(dayjs(today), 'day') : 0
  const terms = R.sortedTerms(s).filter((t) => R.termFrom(s, t) <= today).reverse().slice(0, 6), [q, setQ] = useState<string>(), term = terms.find((t) => t.id === q) ?? terms[0]
  const list = s.cases.filter((c) => R.isDeferred(c) && R.canManageSite(user, c.site) && (!site || c.site === site)).sort((a, b) => a.reviewOn!.localeCompare(b.reviewOn!) || a.createdAt.localeCompare(b.createdAt))
  const now_ = list.filter((c) => !cur || c.reviewOn! <= cur.end), later = list.filter((c) => !!cur && c.reviewOn! > cur.end), known = now_.filter((c) => c.estimate != null), wrong = term ? R.returnStats(s, user, term, site) : []
  const decide = (c: RepairCase, d: '這次季休處理' | '下一季處理' | '再放一季') => act((x, u, t) => R.reviewDeferred(x, u, t, c.id, d), d === '再放一季' ? '已放到下一季末再看' : `已排到${d.replace('處理', '')}處理`)
  const close = async () => { const v = await form.validateFields().catch(() => null); if (v && act((x, u, t) => R.closeUnfixable(x, u, t, stop!.id, v.kind, v.reason), '已結案').ok) setStop(undefined) }
  const table = (rows: RepairCase[], ask: boolean) => <Table<RepairCase> rowKey="id" dataSource={rows} pagination={false} scroll={{ x: 1080 }} columns={[
    { title: '物品', fixed: 'left', width: 150, render: (_, c) => <a href={`#/cases/${c.id}`}>{c.item}</a> },
    { title: '維修單號', render: (_, c) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{c.id}</span> },
    { title: '位置', render: (_, c) => <>{R.siteOf(s, c.site).name}<br /><span className="muted small">{R.placeOf(s, c)}</span></> },
    { title: '暫緩原因', render: (_, c) => <>{c.deferReason}<br /><span className="muted small">{fmtDay(c.createdAt)} 報修{c.deferTimes ? `，已延 ${c.deferTimes} 季` : ''}</span></> },
    { title: '預估（元）', align: 'right', render: (_, c) => c.estimate != null ? money(c.estimate) : '未估' },
    ask ? { title: '決定', width: 400, render: (_, c) => R.canHandle(user, c) ? <span className="row" style={{ flexWrap: 'nowrap' }}>{R.reviewBreak(s, now, c) && <Button size="small" onClick={() => decide(c, '這次季休處理')}>這次季休處理</Button>}<Button size="small" onClick={() => decide(c, '下一季處理')}>下一季處理</Button><Button size="small" onClick={() => decide(c, '再放一季')}>再放一季</Button><Button size="small" type="text" onClick={() => { form.resetFields(); setStop(c) }}>不修了</Button></span> : <span className="muted small">由維修專員決定</span> }
      : { title: '下次檢討', render: (_, c) => `${R.termName(s, c)}季末` }]} />
  const csv = () => downloadCsv('季末檢討', [['【暫緩案件】'], ['維修單號', '據點', '位置', '物品', '狀況', '暫緩原因', '報修日', '已延幾季', '預估花費', '檢討季別'], ...list.map((c) => [c.id, R.siteOf(s, c.site).name, R.placeOf(s, c), c.item, c.desc, c.deferReason ?? '', fmtDay(c.createdAt), c.deferTimes ?? 0, c.estimate ?? '未估', R.termName(s, c)]),
    [], [`【退件統計】${term?.name ?? ''}`], ['據點', '物品', '次數', '說明'], ...wrong.map((g) => [R.siteOf(s, g.site).name, g.item, g.count, g.notes.join('；')])])
  return <>
    <Head title="季末檢討" sub={cur ? `${cur.name}，${fmtDay(cur.start)}～${fmtDay(cur.end)}${cur.offStart ? `，季休 ${fmtDay(cur.offStart)}～${fmtDay(cur.offEnd)}` : ''}${left >= 0 ? `，離${cur.offStart ? '季休' : '季末'}還有 ${left} 天` : ''}` : '還沒有設定這一季的日期'}><Button onClick={csv}>匯出 Excel 可開的清單</Button></Head>
    {(!cur || cur.draft) && <section className="card"><div className="row" style={{ justifyContent: 'space-between' }}><span><Pill tone="warn">{cur ? '日期待確認' : '還沒設定季別'}</Pill>　{cur ? '季別日期是預估的，請到設定改成正式日期。' : '請先設定每一季的開始和結束日。'}</span>{R.seesAllSites(user) && <Button onClick={() => go('/settings')}>設定季別</Button>}</div></section>}
    <div className="filters"><SiteSelect all manage value={site} onChange={setSite} /></div>
    <section className="card"><h2>這一季要決定的（{now_.length}）</h2>
      {now_.length ? <><p className="mid" style={{ marginTop: 0 }}>全部修大約要 <b className="num">{money(known.reduce((n, c) => n + c.estimate!, 0))}</b> 元{known.length < now_.length && `，另有 ${now_.length - known.length} 件還沒估價`}。</p>{table(now_, true)}</> : <Empty>沒有要決定的案件。在案件頁按「不急，季末再檢討」，就會列到這裡。</Empty>}</section>
    {!!later.length && <section className="card"><h2>之後再看的（{later.length}）</h2>{table(later, false)}</section>}
    <section className="card"><h2>退件統計</h2><p className="mid" style={{ marginTop: 0 }}>報修後確認沒有壞的。同一樣東西常出現，可以拿來宣導。這裡不列報修人。</p>
      <div className="filters"><Select aria-label="季別" value={term?.id} onChange={setQ} options={terms.map((x) => ({ value: x.id, label: x.name }))} /></div>
      {wrong.length ? <ul className="list">{wrong.map((g) => <li key={g.site + g.item}><div className="row" style={{ justifyContent: 'space-between' }}><span><b>{g.item}</b>　<span className="muted small">{R.siteOf(s, g.site).name}</span></span><Pill tone={g.count > 1 ? 'warn' : 'info'}>{g.count} 次</Pill></div>{g.notes.map((n) => <div className="mid" key={n}>{n}</div>)}<div className="row">{g.ids.map((id) => <Button key={id} size="small" type="link" style={{ padding: 0 }} onClick={() => openCase(id)}>{id}</Button>)}</div></li>)}</ul> : <Empty>這一季沒有退件。</Empty>}</section>
    {stop && <Modal open title={`不修了：${stop.item}`} okText="結案" cancelText="取消" okButtonProps={{ danger: true }} onOk={close} onCancel={() => setStop(undefined)}><Form form={form} layout="vertical" requiredMark={false}><Form.Item name="kind" label="結案原因" rules={[{ required: true, message: '請選擇結案原因' }]}><Select options={CLOSE_KINDS.map((x) => ({ value: x, label: x }))} /></Form.Item><Form.Item name="reason" label="說明" extra="報修人會看到這段。" rules={[{ required: true, whitespace: true, message: '請填寫說明' }]}><Input.TextArea rows={3} /></Form.Item></Form></Modal>}
  </>
}
