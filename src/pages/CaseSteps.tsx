import { ExclamationOutlined, MinusOutlined } from '@ant-design/icons'
import { Button, Grid, Steps } from 'antd'
import { useState } from 'react'
import { CaseStep, caseSteps, overdueReason, publicSteps } from '../rules'
import { useStore } from '../store'
import { RepairCase } from '../types'

const STATUS = { done: 'finish', now: 'process', wait: 'wait', skip: 'wait', stop: 'finish' } as const
const detail = (x: CaseStep) => [x.who, x.when].filter(Boolean).join('　')
/** 進度條：電腦橫排；手機先只顯示目前這一關，點了才展開。open 是免登入進度頁，只寫職稱、不標逾時 */
export function CaseSteps({ c, open }: { c: RepairCase; open?: boolean }) {
  const { state, now } = useStore(), wide = Grid.useBreakpoint().md, [all, setAll] = useState(false)
  const list = (open ? publicSteps : caseSteps)(state, c), i = list.findIndex((x) => x.state === 'now'), at = i < 0 ? list.length - 1 : i, cur = list[at], late = !open && !!overdueReason(c, now)
  const items = list.map((x) => ({ title: x.title, status: x.state === 'now' && late ? 'error' as const : STATUS[x.state], ...(x.state === 'now' && late && { icon: <span className="dash bad"><ExclamationOutlined /></span> }), ...((x.state === 'skip' || x.state === 'stop') && { icon: <span className="dash"><MinusOutlined /></span> }), description: <>{x.who && <div>{x.who}</div>}{x.when && <div className="num">{x.when}</div>}</> }))
  if (wide) return <Steps className="flow" size="small" labelPlacement="vertical" current={at} items={items} />
  return <div className="flow"><div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><div><div className="muted small">{i < 0 ? `共 ${list.length} 關，已結束` : `第 ${at + 1} 關，共 ${list.length} 關`}</div><b className={late ? 'late' : 'cur'}>{cur.title}</b><div className="mid">{detail(cur)}</div></div>
    <Button size="small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : '看全部進度'}</Button></div>
    {all && <Steps style={{ marginTop: 16 }} size="small" direction="vertical" current={at} items={items} />}</div>
}
