import { Button, Input, Select, Table } from 'antd'
import { useState } from 'react'
import { canSeeMoney, canSeeSite, caseCost, isOpen, isDeferred, isWaiting, outcome, overdueReason, termName, placeOf, siteOf, ownerName } from '../rules'
import { useRoute, useStore } from '../store'
import { CATEGORIES, RepairCase, SiteId, STATUSES } from '../types'
import { CaseTags, downloadCsv, fmt, fmtDay, Head, openCase, SiteSelect } from '../ui'

export function Cases() {
  const { query } = useRoute(); return <Inner key={query.toString()} status={query.get('late') ? 'late' : query.get('status') ?? 'open'} />
}
function Inner({ status: init }: { status: string }) {
  const { state: s, user, now } = useStore()
  const [site, setSite] = useState<SiteId>(), [status, setStatus] = useState(init), [cat, setCat] = useState(''), [q, setQ] = useState('')
  const match = (c: RepairCase) => status === 'all' || (status === 'open' ? isOpen(c) : status === 'waiting' ? isWaiting(c) : status === 'late' ? !!overdueReason(c, now) : c.status === status)
  const list = s.cases.filter((c) => canSeeSite(user, c.site) && (!site || c.site === site) && match(c) && (!cat || c.category === cat)
    && (!q || `${c.id}${c.item}${c.desc}${placeOf(s, c)}${c.resolution ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  const csv = () => downloadCsv('維修案件', [['維修單號', '據點', '位置', '物品', '狀況', '緊急', '狀態', '報修人', '負責人', '報修時間', '預計維修日', '下次追蹤', '完成日', '類別', '處理方式', '驗收人', '結案時間', '主管複查', ...(canSeeMoney(user) ? ['總花費'] : [])],
    ...list.map((c) => [c.id, siteOf(s, c.site).name, placeOf(s, c), c.item, c.desc, c.urgent ? '是' : '', c.status, c.reporterName, c.assigneeId ? ownerName(s, c) : '', fmt(c.createdAt), c.plannedDate ?? '', c.followUp ?? '', c.completedOn ?? '', c.category ?? '', outcome(c), c.autoClosed ? '逾期自動結案' : c.verifiedBy ?? '', c.closedAt ? fmt(c.closedAt) : '', c.recheckedBy ?? '', ...(canSeeMoney(user) ? [caseCost(s, c.id)] : [])])])
  return <>
    <Head title="維修案件" sub={`符合條件 ${list.length} 筆`}><Button onClick={csv} disabled={!list.length}>匯出 Excel 可開的清單</Button></Head>
    <section className="card">
      <div className="filters"><Input allowClear aria-label="搜尋" placeholder="搜尋單號、物品、位置" value={q} onChange={(e) => setQ(e.target.value)} /><SiteSelect all value={site} onChange={setSite} />
        <Select aria-label="狀態" value={status} onChange={setStatus} options={[{ value: 'open', label: '全部未結案' }, { value: 'late', label: '逾時' }, { value: 'waiting', label: '全部等待中' }, ...STATUSES.map((x) => ({ value: x, label: x })), { value: 'all', label: '全部（含已結案）' }]} />
        <Select aria-label="類別" value={cat} onChange={setCat} options={[{ value: '', label: '全部類別' }, ...[...new Set([...CATEGORIES, ...s.cases.flatMap((c) => c.category ?? [])])].map((x) => ({ value: x, label: x }))]} /></div>
      <Table<RepairCase> rowKey="id" dataSource={list} scroll={{ x: 1100 }} pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }} rowClassName="click" onRow={(c) => ({ onClick: () => openCase(c.id) })} locale={{ emptyText: '沒有符合條件的案件' }} columns={[
        { title: '物品', fixed: 'left', width: 170, render: (_, c) => <a href={`#/cases/${c.id}`} onClick={(e) => e.stopPropagation()}>{c.item}</a> },
        { title: '維修單號', render: (_, c) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{c.id}</span> },
        { title: '狀態', width: 250, render: (_, c) => <CaseTags c={c} /> },
        { title: '位置', render: (_, c) => <>{siteOf(s, c.site).name}<br /><span className="muted small">{placeOf(s, c)}</span></> },
        { title: '負責人', render: (_, c) => ownerName(s, c) },
        { title: '報修日', render: (_, c) => fmtDay(c.createdAt), sorter: (a, b) => a.createdAt.localeCompare(b.createdAt), defaultSortOrder: 'descend' },
        { title: '下一個日期', render: (_, c) => isDeferred(c) ? `${termName(s, c)}季末` : c.followUp ? `追蹤 ${fmtDay(c.followUp)}` : c.status === '處理中' && c.plannedDate ? `維修 ${fmtDay(c.plannedDate)}` : c.completedOn ? `完成 ${fmtDay(c.completedOn)}` : '—' },
      ]} />
    </section>
  </>
}
