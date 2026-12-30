import { AppstoreOutlined, AuditOutlined, BellOutlined, CalendarOutlined, CarryOutOutlined, FileDoneOutlined, FileTextOutlined, FormOutlined, HomeOutlined, MenuOutlined, SettingOutlined, ShopOutlined, ShoppingOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Badge, Button, Drawer, Select } from 'antd'
import { ReactNode, useEffect, useState } from 'react'
import { Calendar } from './pages/Calendar'
import { CaseDetail } from './pages/CaseDetail'
import { Cases } from './pages/Cases'
import { Docs } from './pages/Docs'
import { EquipmentPage } from './pages/Equipment'
import { EquipmentDetail } from './pages/EquipmentDetail'
import { HomePage } from './pages/Home'
import { Mails } from './pages/Mails'
import { Maintenance } from './pages/Maintenance'
import { Purchases } from './pages/Purchases'
import { PublicReport, Report } from './pages/Report'
import { Review } from './pages/Review'
import { Settings } from './pages/Settings'
import { Records } from './pages/Records'
import { Track } from './pages/Track'
import { Vendors } from './pages/Vendors'
import { fmt } from './ui'
import { go, useRoute, useStore } from './store'
import { Role, ROLE_NAME } from './types'

const ALL: Role[] = ['staff', 'siteManager', 'maintainer', 'director'], MG: Role[] = ['siteManager', 'maintainer', 'director']
const PAGES: { key: string; label: string; icon: ReactNode; roles: Role[]; el: ReactNode }[] = [
  { key: '', label: '總覽', icon: <HomeOutlined />, roles: ALL, el: <HomePage /> },
  { key: 'report', label: '我要報修', icon: <FormOutlined />, roles: ALL, el: <Report /> },
  { key: 'cases', label: '維修案件', icon: <UnorderedListOutlined />, roles: ALL, el: <Cases /> },
  { key: 'review', label: '季末檢討', icon: <CarryOutOutlined />, roles: MG, el: <Review /> },
  { key: 'calendar', label: '維修行事曆', icon: <CalendarOutlined />, roles: ALL, el: <Calendar /> },
  { key: 'equipment', label: '設備資料', icon: <AppstoreOutlined />, roles: ALL, el: <EquipmentPage /> },
  { key: 'purchases', label: '請購與核銷', icon: <ShoppingOutlined />, roles: MG, el: <Purchases /> },
  { key: 'maintenance', label: '定期保養', icon: <FileDoneOutlined />, roles: MG, el: <Maintenance /> },
  { key: 'vendors', label: '廠商與合約', icon: <ShopOutlined />, roles: MG, el: <Vendors /> },
  { key: 'docs', label: '報告與報價', icon: <FileTextOutlined />, roles: MG, el: <Docs /> },
  { key: 'records', label: '花費與稽核', icon: <AuditOutlined />, roles: MG, el: <Records /> },
  { key: 'mails', label: '通知信預覽', icon: <BellOutlined />, roles: ALL, el: <Mails /> },
  { key: 'settings', label: '設定', icon: <SettingOutlined />, roles: ['maintainer', 'director'], el: <Settings /> },
]
export function App() {
  const { state, user, switchUser } = useStore(); const { page, id, query } = useRoute(); const [open, setOpen] = useState(false)
  // 展示版：信裡的連結帶著收件人，點開就換成那個人的身分。接上登入後移除，改成登入完回到原本的網址
  const as = query.get('as')
  useEffect(() => { if (!as) return; if (state.users.some((u) => u.id === as)) switchUser(as); location.replace(`#/${page}${id ? `/${encodeURIComponent(id)}` : ''}`) }, [as])
  if (as) return null
  if (page === 't') return <Track token={id} key={id} />
  if (page === 'r') return <PublicReport siteId={id} />
  const pages = PAGES.filter((p) => p.roles.includes(user.role))
  const cur = pages.find((p) => p.key === page) ?? pages[0]
  const mails = state.mails.filter((m) => m.to.includes(user.id) || m.cc.includes(user.id)).length
  const nav = <nav aria-label="主選單">{pages.map((p) => <button key={p.key} className={`nav ${cur.key === p.key ? 'on' : ''}`} aria-current={cur.key === p.key ? 'page' : undefined} onClick={() => { go(`/${p.key}`); setOpen(false) }}>{p.icon}{p.label}{p.key === 'mails' && mails > 0 && <Badge className="cnt" count={mails} color="#2778BE" />}</button>)}</nav>
  return <>
    <header className="topbar">
      <Button className="only-m" type="text" aria-label="開啟選單" icon={<MenuOutlined />} onClick={() => setOpen(true)} />
      <span className="title">總務維修管理</span><span className="spacer" />
      <Select aria-label="切換身分" style={{ width: 200, maxWidth: '46vw' }} popupMatchSelectWidth={240} value={user.id} onChange={(v) => { switchUser(v); if (page === 'cases' && id) go('/cases') }}
        options={(['staff', 'siteManager', 'maintainer', 'director'] as Role[]).map((r) => ({ label: ROLE_NAME[r], options: state.users.filter((u) => u.role === r).map((u) => ({ value: u.id, label: u.name })) }))} />
    </header>
    <div className="demo">{state.sheetAt ? `試用版：維修單來自報修表，表上最後變動 ${fmt(state.sheetAt)}。在這裡的操作只存在這台裝置，不會寫回報修表，也不會真的寄信。` : '展示版：可以在右上角切換身分試用。資料只存在這台裝置的瀏覽器，別人看不到，也不會真的寄信。'}</div>
    <div className="shell"><aside className="side">{nav}</aside><main className="main" key={user.id}>{page === 'cases' && id ? <CaseDetail id={id} key={id} /> : page === 'equipment' && id ? <EquipmentDetail id={id} key={id} /> : cur.el}</main></div>
    <Drawer open={open} onClose={() => setOpen(false)} placement="left" width={260} title="選單" styles={{ body: { padding: 8 } }}>{nav}</Drawer>
  </>
}
