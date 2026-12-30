import { Button } from 'antd'
import dayjs from 'dayjs'
import { canManageSite, canRecheck, canSeeSite, isDeferred, isOpen, LIMITS, isWaiting, overdueReason, placeOf, siteOf, canVerify, inWarranty, isWeekly, taskActive, taskDue, taskGroup, taskSoon, waitingReport, washEnd, washMissed } from '../rules'
import { go, useStore } from '../store'
import { RepairCase } from '../types'
import { CaseTags, Empty, fmtDay, Head, openCase, Pill } from '../ui'

export function CaseList({ list, empty }: { list: RepairCase[]; empty: string }) {
  const { state } = useStore()
  return list.length ? <ul className="list cases">{list.map((c) => <li key={c.id}><button className="item" onClick={() => openCase(c.id)}><span><b>{c.item}</b>：{c.desc}<br /><span className="muted small">{c.id}　{siteOf(state, c.site).name}　{placeOf(state, c)}　{fmtDay(c.createdAt)}</span></span><CaseTags c={c} /></button></li>)}</ul> : <Empty>{empty}</Empty>
}
export function HomePage() {
  const { state: s, user, now } = useStore()
  const cases = s.cases.filter((c) => canSeeSite(user, c.site)), open = cases.filter(isOpen), late = open.filter((c) => overdueReason(c, now))
  const rank = (c: RepairCase) => (c.urgent ? 0 : 2) + (overdueReason(c, now) ? 0 : 1)
  const manage = user.role !== 'staff'
  const mine = open.filter((c) => user.role === 'staff' ? c.reporterId === user.id : user.role === 'director' ? !!overdueReason(c, now) || c.urgent || (canVerify(user, c) && !siteOf(s, c.site).managerIds.length)
    : canVerify(user, c) || (c.assigneeId === user.id && c.status !== '待驗收' && !isDeferred(c)) || (c.status === '待受理' && (user.role === 'siteManager' || c.urgent))).sort((a, b) => rank(a) - rank(b))
  const recheck = cases.filter((c) => canRecheck(user, c, now) && (user.role === 'siteManager' || !siteOf(s, c.site).managerIds.length))
  const left = (d: string) => dayjs(d).diff(dayjs(now.format('YYYY-MM-DD')), 'day')
  const when = (d: string) => { const n = left(d); return <Pill tone={n < 0 ? 'err' : 'warn'}>{n < 0 ? `逾期 ${-n} 天` : n === 0 ? '今天' : `還有 ${n} 天`}</Pill> }
  const review = open.filter((c) => isDeferred(c) && canManageSite(user, c.site) && left(c.reviewOn!) <= LIMITS.reviewLeadDays)
  const due = [
    ...s.sites.flatMap((x) => { const l = review.filter((c) => c.site === x.id); return l.length ? [{ id: `review-${x.id}`, site: x.id, title: `季末檢討：${l.length} 件暫緩案件`, date: l.map((c) => c.reviewOn!).sort()[0], to: '/review' }] : [] }),
    ...s.tasks.filter((t) => t.redo && canManageSite(user, t.site)).map((t) => ({ id: `redo-${t.id}`, site: t.site, title: t.redo!.on ? `${t.title}不合格，複驗` : `${t.title}不合格，請安排複驗`, date: t.redo!.on ?? t.redo!.at, to: `/maintenance?g=${encodeURIComponent(taskGroup(t))}` })),
    ...s.tasks.filter((t) => taskActive(s, t) && canManageSite(user, t.site) && taskSoon(t, now)).map((t) => ({ id: t.id, site: t.site, wait: waitingReport(t, now), title: waitingReport(t, now) ? `${t.title}（等報告）` : isWeekly(t) || t.visitOn ? t.title : `${t.title}（${dayjs(t.nextDue).format('M 月')}，日期未定）`, date: taskDue(t), to: `/maintenance?g=${encodeURIComponent(taskGroup(t))}` })),
    ...(user.role === 'siteManager' ? s.washes.filter((w) => w.site === user.site && washMissed(w, now)).map((w) => ({ id: w.id, site: w.site, title: `正逆洗第 ${w.no} 週沒有紀錄`, date: washEnd(w), to: '/equipment?tab=wash' })) : []),
    ...s.equipment.filter((e) => e.status !== '報廢' && canManageSite(user, e.site) && inWarranty(e, now) && left(e.warrantyUntil) <= 60).map((e) => ({ id: e.id, site: e.site, title: `${e.name}保固到期`, date: e.warrantyUntil, to: `/equipment/${e.id}` })),
    ...s.contracts.filter((c) => !c.renewedBy && canManageSite(user, c.site) && left(c.end) <= 60).map((c) => ({ id: c.id, site: c.site, title: `${c.title}到期`, date: c.end, to: '/vendors' })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  /** 同一件事、同一天到期的各館合成一筆 */
  const merged = due.filter((d, i) => due.findIndex((x) => x.title === d.title && x.date === d.date && x.to === d.to) === i).map((d) => ({ ...d, where: [...new Set(due.filter((x) => x.title === d.title && x.date === d.date && x.to === d.to).map((x) => siteOf(s, x.site).name))].join('、') }))
  const stats: [string, number, string, boolean?][] = [['待受理', open.filter((c) => c.status === '待受理').length, 'status=待受理'], ['處理中', open.filter((c) => c.status === '處理中').length, 'status=處理中'], ['等待中', open.filter(isWaiting).length, 'status=waiting'], ['暫緩', open.filter(isDeferred).length, 'status=暫緩'], ['待驗收', open.filter((c) => c.status === '待驗收').length, 'status=待驗收'], ['逾時', late.length, 'late=1', late.length > 0]]
  return <>
    <Head title="總覽" sub={`${user.name}，今天是 ${now.format('M 月 D 日 dddd')}`}><Button type="primary" onClick={() => go('/report')}>我要報修</Button></Head>
    <div className="stats">{stats.map(([l, n, q, bad]) => <button key={l} className={`stat ${bad ? 'bad' : ''}`} onClick={() => go(`/cases?${q}`)}><span>{l}</span><b>{n}</b></button>)}</div>
    <div className={manage ? 'two' : ''}>
      <div><section className="card"><h2>{user.role === 'staff' ? '我報修的案件' : user.role === 'director' ? '緊急與逾時案件' : '等我處理'}</h2><CaseList list={mine} empty={user.role === 'staff' ? '目前沒有未結案的報修。' : '目前沒有需要處理的案件。'} /></section>
        {!!recheck.length && <section className="card"><h2>可以複查</h2><p className="mid" style={{ marginTop: 0 }}>報修人已經驗收結案。結案後 {LIMITS.reopenDays} 天內可以複查，沒修好就退回處理。</p><CaseList list={recheck} empty="" /></section>}</div>
      {manage && <div>
        <section className="card"><h2>快到期</h2>{merged.length ? <ul className="list">{merged.map((d) => <li key={d.id}><button className="item" onClick={() => go(d.to)}><span><b>{d.title}</b><br /><span className="muted small">{d.where}　{fmtDay(d.date)}</span></span>{'wait' in d && d.wait ? <Pill tone="info">已採樣</Pill> : when(d.date)}</button></li>)}</ul> : <Empty>近期沒有到期的保養、保固、合約或季末檢討。</Empty>}</section>
      </div>}
    </div>
  </>
}
