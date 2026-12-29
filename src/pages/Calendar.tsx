import { Button, Grid, Select } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { canSeeSite, isOpen, isWeekly, siteOf, taskActive, taskDue, taskGroup, waitingReport } from '../rules'
import { go, useStore } from '../store'
import { SiteId } from '../types'
import { Empty, fmtDay, Head, openCase, SiteSelect } from '../ui'

export function Calendar() {
  const { state: s, user, now } = useStore(); const [m, setM] = useState(dayjs().startOf('month')), [site, setSite] = useState<SiteId>(), [kind, setKind] = useState('all'); const wide = Grid.useBreakpoint().md
  const ok = (x: SiteId) => canSeeSite(user, x) && (!site || x === site), today = now.format('YYYY-MM-DD')
  const all = [
    ...(kind !== 'maint' ? s.cases.filter((c) => ok(c.site) && isOpen(c)).flatMap((c) => { const d = c.followUp ?? c.plannedDate; return d ? [{ id: c.id, d, site: c.site, cls: '', text: `${c.followUp ? '追蹤' : '維修'}：${c.item}`, open: () => openCase(c.id) }] : [] }) : []),
    ...(kind !== 'case' ? s.tasks.filter((t) => ok(t.site) && t.redo?.on).map((t) => ({ id: `redo-${t.id}`, d: t.redo!.on!, site: t.site, cls: 'maint', text: `複驗：${t.title}`, open: () => go(user.role === 'staff' ? '/calendar' : `/maintenance?g=${encodeURIComponent(taskGroup(t))}`) })) : []),
    ...(kind !== 'case' ? s.tasks.filter((t) => ok(t.site) && taskActive(s, t)).map((t) => ({ id: t.id, d: taskDue(t), site: t.site, wait: waitingReport(t, now), cls: 'maint', text: waitingReport(t, now) ? `已採樣，等報告：${t.title}` : `保養：${t.title}${isWeekly(t) || t.visitOn ? '' : '（日期未定）'}`, open: () => go(user.role === 'staff' ? '/calendar' : `/maintenance?g=${encodeURIComponent(taskGroup(t))}`) })) : []),
  ].sort((a, b) => a.d.localeCompare(b.d))
  /** 同一天、同一項保養的各館合成一格 */
  const same = (a: (typeof all)[number], b: (typeof all)[number]) => a.id === b.id || (a.cls === 'maint' && b.cls === 'maint' && a.d === b.d && a.text === b.text)
  const evs = all.filter((e, i) => all.findIndex((x) => same(x, e)) === i).map((e) => ({ ...e, where: [...new Set(all.filter((x) => same(x, e)).map((x) => siteOf(s, x.site).name))] }))
  const start = m.startOf('month').subtract((m.startOf('month').day() + 6) % 7, 'day'), cells = Array.from({ length: Math.ceil((start.diff(m.endOf('month'), 'day') * -1 + 1) / 7) * 7 }, (_, i) => start.add(i, 'day'))
  const Ev = (e: (typeof evs)[number]) => <button key={e.id} className={`ev ${e.d < today && !('wait' in e && e.wait) ? 'late' : e.cls}`} title={`${e.where.join('、')} ${e.text}`} onClick={e.open}>{e.where.map((x) => x.slice(0, 2)).join('、')}｜{e.text}</button>
  const month = evs.filter((e) => e.d.startsWith(m.format('YYYY-MM')))
  return <>
    <Head title="維修行事曆" sub="藍色是維修案件，綠色是定期保養，紅色是已經過期。保養還沒約日期的，先放在當月最後一天。"><div className="row"><Button onClick={() => setM(m.subtract(1, 'month'))}>上個月</Button><Button onClick={() => setM(dayjs().startOf('month'))}>本月</Button><Button onClick={() => setM(m.add(1, 'month'))}>下個月</Button></div></Head>
    <section className="card"><div className="filters"><SiteSelect all value={site} onChange={setSite} /><Select aria-label="類型" value={kind} onChange={setKind} options={[{ value: 'all', label: '維修與保養' }, { value: 'case', label: '只看維修' }, { value: 'maint', label: '只看保養' }]} /></div>
      <h2>{m.format('YYYY 年 M 月')}</h2>
      {wide ? <div className="cal">{['一', '二', '三', '四', '五', '六', '日'].map((d) => <div className="wd" key={d}>{d}</div>)}{cells.map((d) => { const k = d.format('YYYY-MM-DD'); return <div key={k} className={`${d.month() !== m.month() ? 'out' : ''} ${k === today ? 'today' : ''}`}><span className="mid num">{d.date()}{k === today ? '（今天）' : ''}</span>{evs.filter((e) => e.d === k).map(Ev)}</div> })}</div>
        : month.length ? <ul className="list">{month.map((e) => <li key={e.id}><span className="muted small">{fmtDay(e.d)}</span>{Ev(e)}</li>)}</ul> : <Empty>這個月沒有排程。</Empty>}
    </section>
  </>
}
