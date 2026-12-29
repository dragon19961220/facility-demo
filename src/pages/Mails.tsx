import { Button, Checkbox } from 'antd'
import { useState } from 'react'
import { mailLink, seesAllSites, userName } from '../rules'
import { useStore } from '../store'
import { Empty, fmt, Head, Pill } from '../ui'
export function Mails() {
  const { state: s, user } = useStore(); const [all, setAll] = useState(false)
  const list = s.mails.filter((m) => all || m.to.includes(user.id) || m.cc.includes(user.id)).slice(0, 100)
  return <>
    <Head title="通知信預覽" sub="正式版會寄到每個人的信箱，點信裡的按鈕就直接進到那張維修單。展示版只在這裡顯示內容。">{seesAllSites(user) && <Checkbox checked={all} onChange={(e) => setAll(e.target.checked)}>顯示所有人的信</Checkbox>}</Head>
    <section className="card">{list.length ? <ul className="list">{list.map((m) => <li key={m.id}><div className="row">{m.urgent && <Pill tone="err">緊急</Pill>}<b style={m.urgent ? { color: 'var(--color-error)' } : undefined}>{m.subject}</b></div><div className="muted small">{fmt(m.at)}　收件：{m.to.map((x) => userName(s, x)).join('、')}{m.cc.length > 0 && `　副本：${m.cc.map((x) => userName(s, x)).join('、')}`}</div><div className="mid pre" style={{ marginTop: 6 }}>{m.body}</div><div className="row" style={{ marginTop: 8 }}>{(all ? [...m.to, ...m.cc] : [user.id]).map((x) => { const l = mailLink(s, m, x); return l && <Button key={x} size="small" href={`#${l.path}${l.open ? '' : `?as=${x}`}`}>{l.label}{all && `（${userName(s, x)}）`}</Button> })}</div></li>)}</ul> : <Empty>目前沒有寄給你的通知。</Empty>}</section>
  </>
}
