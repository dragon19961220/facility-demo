// 展示資料：人名、廠商名、日期、金額皆為示範。設備品牌型號取自內部手冊與設備照片；只有照片上看得到銘牌的才標 verified，其餘需到現場確認。
import { Dayjs } from 'dayjs'
import { mondayOf, offWeeks, seasonOf, termWeeks, WASH_SITES, washTanks } from './rules'
import { EXTRA } from './seedEquipment'
import { CaseStatus, Equipment, LocationSpec, Location, RepairCase, SiteId, State, Term, Vendor } from './types'

const photo = (label: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#E9F2F8"/><rect x="40" y="40" width="560" height="400" fill="none" stroke="#A9C9E5" stroke-width="3"/><text x="320" y="235" font-size="34" text-anchor="middle" fill="#1F6098" font-family="sans-serif">${label}</text><text x="320" y="285" font-size="22" text-anchor="middle" fill="#666666" font-family="sans-serif">示範照片</text></svg>`)

// 報修時只選「區域」統稱，細部位置由報修人手動輸入
const AREAS: Record<SiteId, string[]> = {
  A01: ['泳池區', '淋浴更衣區', '大廳櫃台', '廁所', '茶水間／哺乳室', '機房', '2F 以上', '戶外', '其他'],
  A02: ['泳池區', '淋浴更衣區', '大廳櫃台', '廁所', '茶水間／哺乳室', '機房', '2F 以上', '戶外', '其他'],
  HQ: ['大門與公共區', '辦公區', '廁所', '廚房', '多功能教室', '戶外', '其他'],
  BK: ['門口', '工作區', '其他'],
}
const locId = (site: SiteId, name: string) => `${site}_${name}`
const locations: Location[] = (Object.keys(AREAS) as SiteId[]).flatMap((site) => AREAS[site].map((name) => ({ id: locId(site, name), site, name })))
/** 把手冊與舊紀錄裡的細部位置歸到統稱 */
function at(site: SiteId, area: string, loc: string): { locationId: string; place: string } {
  const to = (name: string, place = loc) => ({ locationId: locId(site, AREAS[site].includes(name) ? name : '其他'), place: place === name ? '' : place })
  if (area === '淋浴間') return to('淋浴更衣區', loc === '走道' ? loc : `淋浴間 ${loc}`)
  if (area === '泳池區') return to('泳池區', loc === '泳池' ? '' : loc)
  if (loc.includes('機房')) return to('機房', loc === '機房' ? '' : loc)
  if (loc.includes('廁所')) return to('廁所')
  if (loc === '尿布台') return to('淋浴更衣區')
  if (loc === '茶水間' || loc === '1F 茶水間' || loc === '哺乳室') return to('茶水間／哺乳室')
  if (loc === '廚房') return to('廚房')
  if (area === '1F') return to(loc === '夾層' ? '其他' : '大廳櫃台')
  return to(area.startsWith('2F') ? '2F 以上' : area)
}

type Eq = [id: string, site: SiteId, area: string, loc: string, category: string, name: string, brand: string, model: string, note?: string, partIds?: string[]]
const EQ: Eq[] = [
  // 飲水機位置由使用者提供，型號還沒確認
  ['e60', 'A01', '1F', '1F 茶水間', '日常電器', '飲水機（RO 逆滲透）', '', '', 'RO 濾芯每年 7 月更換', ['ro-filter']],
  ['e61', 'A02', '1F', '茶水間', '日常電器', '飲水機（RO 逆滲透）', '', '', 'RO 濾芯每年 10 月更換', ['ro-filter']],
  ['e63', 'A01', '2F', '2F 茶水間', '日常電器', '飲水機', '3M', '', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e64', 'A02', '泳池區', '池區內', '日常電器', '飲水機', '3M', '', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e65', 'A02', '其他', '1F 玻璃屋', '日常電器', '飲水機', '3M', '', '玻璃屋還沒啟用，先不換濾材；啟用後把使用狀態改成「使用中」', ['3m-resin', '3m-carbon']],
  ['e66', 'A02', '其他', '1F 派對區', '日常電器', '飲水機', '3M', '', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e62', 'A02', '2F', '2F 總部辦公室', '日常電器', '飲水機', '3M', '', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e67', 'A02', '2F', '2F 廚房', '日常電器', '飲水機', '3M', '', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e1', 'A01', '1F', '機房', '過濾桶', '過濾桶 A', '', '', ''],
  ['e2', 'A01', '1F', '機房', '過濾桶', '過濾桶 B', '', '', ''],
  ['e3', 'A01', '1F', '機房', '次氯酸設備', '餘氯分析儀', 'HOTEC', 'CL-109C', '剛補完水時餘氯會偏低，0.5 以上都算正常。西屯很少需要用檸檬酸調 pH', ['reagent']],
  ['e4', 'A01', '1F', '機房', '次氯酸設備', '次氯酸水機', '', '', '電極屬於耗材', ['salt']],
  ['e5', 'A01', '2F 以上', '2F 機房', '熱泵空調', '熱泵 1', '', ''],
  ['e6', 'A01', '2F 以上', '2F 機房', '熱泵空調', '熱泵 2', '', '', '壓縮機型號與冷媒待確認'],
  ['e7', 'A01', '1F', '尿布台', '日常電器', '吹風機', 'Dyson', 'HD-08', '', ['dyson-filter']],
  ['e8', 'A01', '淋浴間', 'A', '日常電器', '暖風機', 'Panasonic', 'FV-40BE2W', '共 2 台。設定值為參考，老師可依現場溫度彈性調整；西屯設定待現場確認'],
  ['e9', 'A01', '1F', '哺乳室', '日常電器', '飲水機', '3M', 'HEAT3000', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e10', 'A01', '2F 以上', '2F 茶水間', '日常電器', '咖啡機', 'Philips', 'EP2220'],
  ['e11', 'A01', '2F 以上', '2F 茶水間', '日常電器', '製冰機', 'Sansui', 'SI-M2', '無說明書'],
  ['e12', 'A01', '2F 以上', '2F 辦公室', '日常電器', '除濕機', 'Panasonic', 'F-Y12EM'],
  ['e13', 'A01', '2F 以上', '3F 休息室', '日常電器', '除濕機', 'Panasonic', 'F-Y22EN'],
  ['e14', 'A01', '1F', '大廳', '日常電器', '空氣清淨機', 'Toshiba', 'CAF-W116XTW'],
  ['e15', 'A01', '泳池區', '池邊', '自動門', '泳池區自動門', '', ''],
  ['e16', 'A01', '1F', '機房', '熱泵空調', '池水與熱水溫控（PLC）', '', '', '熱水 1、2 與冷水 1、2 各供應哪裡待確認'],
  ['e17', 'A01', '1F', '大廳', '地暖', '地暖', '', '', '電閘與水閥由主管操作'],
  ['e20', 'A02', '1F', '機房', '過濾桶', '過濾桶 A', '', '', '洩壓時左側排水孔會溢水或噴水，旁邊不要放電器'],
  ['e21', 'A02', '1F', '機房', '過濾桶', '過濾桶 B', '', ''],
  ['e22', 'A02', '1F', '機房', '過濾桶', '過濾桶 C', '', '', '壓力本來就較低，除毛器有氣泡是正常的'],
  ['e23', 'A02', '1F', '機房', '次氯酸設備', '加藥機（水質分析）', 'HEEYII', 'HY-FCL2000', '剛補完水時餘氯會偏低，0.5 以上都算正常', ['reagent', 'citric']],
  ['e24', 'A02', '1F', '機房', '次氯酸設備', '抽樣檢測流速表', '', 'ZJ-LCD-M', ''],
  ['e25', 'A02', '1F', '機房', '次氯酸設備', '次氯酸水電解機', '', '', '控制螢幕為 Haiwell；主機品牌型號待確認', ['salt']],
  ['e26', 'A02', '2F', '機房', '熱泵空調', '熱泵 1', '', ''],
  ['e27', 'A02', '2F', '機房', '熱泵空調', '熱泵 2', '', ''],
  ['e28', 'A02', '2F', '機房', '熱泵空調', '熱泵 3', '', ''],
  ['e29', 'A02', '淋浴間', '走道', '日常電器', '脫水機', '勳風', 'HHF-K9790', '煞車容易磨損，關閉後要確認有停止'],
  ['e30', 'A02', '1F', '尿布台', '日常電器', '吹風機', 'Dyson', 'HD-08', '', ['dyson-filter']],
  ['e31', 'A02', '淋浴間', '走道', '日常電器', '暖風機', 'Panasonic', 'FV-40BE3W', '共 4 台，1 號是靠近自動門那台。設定值為參考，老師可依現場溫度彈性調整'],
  ['e32', 'A02', '1F', '門市大廳', '日常電器', '飲水機', '3M', 'HEAT3000', '樹脂濾材每季、活性碳濾材每年更換', ['3m-resin', '3m-carbon']],
  ['e33', 'A02', '淋浴間', '走道', '日常電器', '落地電風扇（大）', 'Massey', 'MAS-20C', '20 吋'],
  ['e34', 'A02', '泳池區', '池邊', '日常電器', '落地電風扇（小）', 'Kolin', 'KFC-MN1323', '13 吋'],
  ['e35', 'A02', '1F', '茶水間', '日常電器', '循環扇', 'Massey', 'MAS-12H'],
  ['e36', 'A02', '泳池區', '泳池', '日常電器', '大型吊扇', 'AMA Tech', 'AH-5'],
  ['e37', 'A02', '1F', '大廳', '日常電器', '空氣清淨機', 'Toshiba', 'CAF-W116XTW'],
  ['e38', 'A02', '1F', '大廳', '自動門', '大廳自動門', '', '', '已加裝防夾感應'],
  ['e39', 'A02', '1F', '櫃台', '教具', '無線麥克風', 'TEV', 'TB-100'],
  ['e40', 'A02', '1F', '大廳', '地暖', '地暖', '', '', '池區與淋浴間地暖整年開啟，不可關閉'],
  ['e41', 'A02', '2F', '機房', '熱泵空調', '池水溫控（低溫桶）', '', ''],
  ['e50', 'HQ', '室內', '廚房', '日常電器', '咖啡機', 'Philips', 'EP3347'],
]

const specs: LocationSpec[] = ([
  ['A01', '大廳櫃台', '大廳', '崁燈', '舞光 LED-12DOP12NR1，12cm、12W、自然光', 'led12'],
  ['A01', '淋浴更衣區', '各淋浴間', '崁燈', '規格待確認（可能同大廳 12cm、12W）', 'led12'],
  ['A01', '淋浴更衣區', '各淋浴間', '蓮蓬頭與軟管', '品牌、長度與接頭尺寸待確認', 'hose'],
  ['A02', '淋浴更衣區', '各淋浴間', '蓮蓬頭與軟管', '品牌、長度與接頭尺寸待確認', 'hose'],
  ['A02', '淋浴更衣區', '各淋浴間', '門擋', '磁鐵式門擋，型號待確認', 'doorstop'],
  ['A02', '廁所', '2F 廁所', '馬桶蓋', '', 'toiletlid'],
  ['A02', '淋浴更衣區', '走道', '置物櫃層板釘', '孔徑待確認', 'shelfpin'],
] as [SiteId, string, string, string, string, string | undefined][]).map(([site, area, place, kind, spec, partId], i) => ({ id: `sp${i + 1}`, site, locationIds: [locId(site, area)], place, kind, spec, partId, verified: false }))

const PARTS: [string, string, string, string][] = [
  ['hose', '蓮蓬頭軟管', '長度待確認', '條'], ['shower', '蓮蓬頭', '避免邊緣銳利的款式', '個'], ['showerhook', '蓮蓬頭掛勾', '', '個'],
  ['led12', '12cm LED 崁燈', '12W 自然光', '顆'], ['dyson-filter', '吹風機濾網罩', '適用 Dyson HD-08', '個'], ['shelfpin', '層板釘', '', '個'],
  ['doorstop', '磁鐵門擋', '', '個'], ['hinge', '淋浴間門鉸鏈', '市售款不相容，需向原廠商叫料', '組'], ['mat', '防滑地墊', '', '片'],
  ['bumper', '安全防撞條', '', '條'], ['scraper', '刮水器', '', '支'], ['blindcord', '捲簾拉繩', '', '條'],
  ['salt', '鹽錠', '', '包'], ['reagent', 'pH／Cl 檢測液', '', '組'], ['clarifier', '澄清劑', '', '桶'], ['citric', '食用級檸檬酸', '調整 pH 用，主要用在北屯', '公斤'],
  ['3m-resin', '飲水機樹脂濾材', '適用 3M HEAT3000', '支'], ['3m-carbon', '飲水機活性碳濾材', '適用 3M HEAT3000', '支'], ['ro-filter', 'RO 逆滲透濾芯', '', '支'], ['silicone', '矽利康', '', '支'],
  ['battery', '電池', '3 號', '顆'], ['foam', '洗手慕斯補充', '', '瓶'], ['toiletlid', '馬桶蓋', '雅緻快拆緩降型', '個'],
]

/** 取自學院行事曆內部版；offStart～offEnd 是連續停課的季休。2027 夏季尚未公布，先預估 */
const TERMS: Term[] = [
  { id: 'T26S2', name: '2026 夏 S2', start: '2026-06-22', end: '2026-10-18', offStart: '2026-10-05', offEnd: '2026-10-10' },
  { id: 'T26S3', name: '2026 秋 S3', start: '2026-10-19', end: '2027-02-21', offStart: '2027-02-01', offEnd: '2027-02-12' },
  { id: 'T27S1', name: '2027 春 S1', start: '2027-02-22', end: '2027-06-20', offStart: '2027-06-14', offEnd: '2027-06-18' },
  { id: 'T27S2', name: '2027 夏 S2', start: '2027-06-21', end: '2027-10-17', draft: true },
]

/** 都是假的聯絡資料 */
const DEMO_CONTACTS: Record<number, Vendor['contacts']> = { 0: [{ kind: 'E-mail', value: 'water@example.com', who: '示範窗口' }, { kind: '電話', value: '04-0000-0000#12' }], 2: [{ kind: 'Line', value: 'demo-paint' }, { kind: '手機', value: '0900-000-000' }] }

export const DATA_VERSION = 15
export function seed(now: Dayjs): State {
  const D = (n: number) => now.add(n, 'day').format('YYYY-MM-DD')
  const ago = (d: number, h = 0) => now.subtract(d, 'day').subtract(h, 'hour').toISOString()
  const users: State['users'] = [
    { id: 'st-A02', name: '北屯老師', role: 'staff', site: 'A02' }, { id: 'mg-A02-t', name: '北屯教學主管', role: 'siteManager', site: 'A02' }, { id: 'mg-A02-s', name: '北屯門市主管', role: 'siteManager', site: 'A02' },
    { id: 'st-A02-2', name: '北屯門市', role: 'staff', site: 'A02' }, { id: 'st-A01-2', name: '西屯門市', role: 'staff', site: 'A01' }, { id: 'st-A01', name: '西屯老師', role: 'staff', site: 'A01' }, { id: 'mg-A01-t', name: '西屯教學主管', role: 'siteManager', site: 'A01' }, { id: 'mg-A01-s', name: '西屯門市主管', role: 'siteManager', site: 'A01' },
    { id: 'st-HQ', name: '總部同仁', role: 'staff', site: 'HQ' }, { id: 'st-BK', name: '烘焙據點同仁', role: 'staff', site: 'BK' },
    { id: 'fix', name: '維修專員', role: 'maintainer' }, { id: 'boss', name: '上級主管', role: 'director' },
  ]
  let n = 100
  const mk = (site: SiteId, area: string, loc: string, item: string, desc: string, days: number, status: CaseStatus, o: Partial<RepairCase> = {}): RepairCase => {
    const createdAt = ago(days, 2), who = `st-${site}`
    const c: RepairCase = { id: `${site}-${now.subtract(days, 'day').format('YYMM')}-${String(++n).padStart(4, '0')}`, site, ...at(site, area, loc), item, desc, urgent: false, photos: [photo(item)], reporterId: who, reporterName: users.find((x) => x.id === who)!.name, createdAt, status, used: [], token: `demo${n}`, afterPhotos: [], events: [{ at: createdAt, by: users.find((x) => x.id === who)!.name, text: '送出報修' }], ...o }
    if (status !== '待受理') { c.acceptedAt ??= createdAt; c.assigneeId ??= 'fix'; if (c.assigneeId === 'fix') { c.escalatedAt ??= createdAt; c.assessedAt ??= createdAt; c.assessment ??= '已到場查看' } c.events.push({ at: createdAt, by: users.find((x) => x.id === c.assigneeId)!.name, text: '受理案件' }) }
    if (status === '已結案' || status === '待驗收') { c.afterPhotos = [photo(`${item} 修好後`)]; c.completedBy = c.assigneeId; c.completedAt = ago(Math.max(days - 3, 0)); c.completedOn = c.completedAt.slice(0, 10); c.events.push({ at: c.completedAt, by: users.find((x) => x.id === c.assigneeId)!.name, text: `完成維修：${c.resolution}` }) }
    if (status === '已結案') { c.closedAt = c.completedAt; c.verifiedBy = c.reporterName; c.reporterClosed = true; c.events.push({ at: c.closedAt!, by: c.reporterName, text: '驗收通過，結案' }) }
    return c
  }
  const term0 = TERMS.find((x) => x.end >= D(0)) ?? TERMS.at(-1)!
  const M = 'mg-A02-t', M1 = 'mg-A01-s'
  const cases: RepairCase[] = [
    mk('A02', '淋浴間', '走道', '木棧道', '木板破裂，走過會刺到腳', 0, '待受理', { urgent: true }),
    mk('A02', '淋浴間', 'G', '蓮蓬頭', '接頭處漏水，關緊還是會滴', 1, '待受理'),
    mk('A01', '1F', '大廳', '崁燈', '靠近櫃台中間那顆不亮', 0, '待受理'),
    mk('A02', '淋浴間', '走道', '脫水機', '關閉後不會馬上停，要等很久', 3, '處理中', { assigneeId: M, equipmentId: 'e29' }),
    mk('A01', '泳池區', '泳池', '地磚', '池邊有一塊突起', 9, '待廠商', { followUp: D(2), assessment: '範圍不大，等廠商評估是否季休施作' }),
    mk('A01', '淋浴間', 'A', '暖風機', '開暖風時風扇葉片打不開', 40, '待料', { followUp: D(-2), equipmentId: 'e8', assessment: '出風口馬達異常，叫料中' }),
    mk('A02', '戶外', '草皮區', '柵欄照明', '晚上太暗，之前裝燈串會跳電', 90, '排入季休', { followUp: D(30), assessment: '需另拉防水迴路' }),
    mk('A01', '泳池區', '泳池', '天花板', '油漆剝落', 20, '處理中', { plannedDate: D(4), assessment: '範圍約一坪，安排油漆廠商', vendorId: 'v3' }),
    mk('HQ', '室內', '2F 廁所', '馬桶', '水下得很慢', 1, '處理中', { assessedAt: undefined, assessment: undefined }),
    mk('A02', '淋浴間', 'F', '蓮蓬頭軟管', '軟管破裂會噴水', 12, '已結案', { assigneeId: M, resolution: '更換軟管', category: '衛浴', used: [{ partId: 'hose', qty: 1 }] }),
    mk('A02', '淋浴間', 'G', '蓮蓬頭軟管', '軟管斷裂', 70, '已結案', { assigneeId: M, resolution: '更換軟管', category: '衛浴', used: [{ partId: 'hose', qty: 1 }] }),
    mk('A02', '淋浴間', '走道', '脫水機', '蓋子打開不會停止', 60, '已結案', { equipmentId: 'e29', resolution: '送回原廠更換煞車片', category: '日常電器' }),
    mk('A01', '1F', '大廳', '崁燈', '燈不亮', 85, '已結案', { assigneeId: M1, resolution: '更換 12W 自然光崁燈', category: '燈具', used: [{ partId: 'led12', qty: 1 }] }),
    mk('A01', '1F', '尿布台', '吹風機', '濾網罩裂開', 5, '已結案', { assigneeId: M1, equipmentId: 'e7', resolution: '更換濾網罩', category: '日常電器' }),
    mk('A02', '2F 以上', '2F 辦公室', '示範除濕機', '運轉聲音很大', 6, '待驗收', { assigneeId: M, equipmentId: 'e90', resolution: '清潔濾網並鎖緊外殼', category: '日常電器', labor: 500, material: 0 }),
    mk('A02', '2F 以上', '2F 辦公室', '示範除濕機', '不會除濕', 80, '已結案', { equipmentId: 'e90', resolution: '更換風扇馬達', category: '日常電器', vendorId: 'v5', labor: 1200, material: 1800 }),
    mk('A01', '2F 以上', '3F 休息室', '天花板', '多處滴水', 100, '無法修復／不處理', { resolution: '初步判斷為冷凝水，持續觀察' }),
    mk('A02', '2F 以上', '2F 辦公室', '示範置物櫃', '櫃門關起來有一點歪', 30, '暫緩', { assigneeId: M, deferReason: '還能正常使用，只是外觀', reviewTerm: term0.id, reviewOn: term0.offStart ?? term0.end, deferTimes: 1, estimate: 2500 }),
    mk('A01', '1F', '大廳', '示範冷氣', '出風口有水珠', 25, '已退件', { assigneeId: M1, resolution: '天氣潮濕時有少量水珠是正常的，滴到地上才需要報修', closedAt: ago(24) }),
  ]
  /** 各館的 3M 飲水機；北屯含 2F 總部辦公室和廚房 */
  const M3 = [['e9', 'e63'], ['e32', 'e64', 'e65', 'e66', 'e62', 'e67']]
  /** 既定月份取自年度廠商週期表；first 是一年中第一個要做的月份 */
  /** 北屯的飲用水從 2027 年 3 月開始驗 */
  const drink = (id: string, site: SiteId) => { const t = task(id, site, '飲用水檢驗', 3, 3, 'v1'); return site === 'A02' && t.nextDue < '2027-03-01' ? { ...t, nextDue: '2027-03-01' } : t }
  const task = (id: string, site: SiteId, title: string, everyMonths: number, first: number, vendorId?: string, equipmentIds?: string[]) => { let d = now.startOf('year').month(first - 1); while (d.isBefore(now, 'month')) d = d.add(everyMonths, 'month'); return { id, site, title, vendorId, equipmentIds, everyMonths, nextDue: d.format('YYYY-MM-DD'), logs: [] } }
  return {
    version: DATA_VERSION, seq: 500, season: seasonOf(now), maintainerId: 'fix', users, cases, specs, stock: [], terms: TERMS.map((x) => ({ ...x })), locations,
    sites: [
      { id: 'A01', name: '西屯館', company: '', managerIds: ['mg-A01-t', 'mg-A01-s'] }, { id: 'A02', name: '北屯館', company: '', managerIds: ['mg-A02-t', 'mg-A02-s'] },
      { id: 'HQ', name: '總部', company: '', managerIds: [] }, { id: 'BK', name: '烘焙據點', company: '', managerIds: [] },
    ],
    equipment: [{ id: 'e90', site: 'A02', locationId: locId('A02', '2F 以上'), place: '2F 辦公室', category: '日常電器', name: '示範除濕機', brand: '示範品牌', model: 'DEMO-1', serial: '', refrigerant: '', warrantyUntil: D(45), partIds: [], note: '示範資料：保固、價格、維修紀錄都是虛構的，用來展示保固提醒和花費統計', verified: false, standards: [], settings: [], sops: [], status: '使用中', boughtOn: D(-685), price: 6000, photos: [photo('示範銘牌')] } as Equipment].concat(EQ.map(([id, site, area, loc, category, name, brand, model, note = '', partIds = []]): Equipment => ({ id, site, ...at(site, area, loc), ...EXTRA(id, now), category, name, brand, model, serial: '', refrigerant: '', warrantyUntil: '', partIds, note, verified: ['e3', 'e23', 'e24'].includes(id), status: id === 'e65' ? '停用' : '使用中', boughtOn: '', photos: [], ...(name.startsWith('飲水機') ? { filter: brand === '3M' ? '3M' : 'RO 逆滲透' } : {}) }))),
    parts: PARTS.map(([id, name, spec, unit]) => ({ id, name, spec, unit, buyFrom: '' })), moves: [],
    vendors: ['水質檢測|檢測', '清潔用品租賃|清潔', '油漆|油漆', '木工|木工', '水電|水電', '園藝|園藝', '營造|營造', '自動門|自動門', '過濾桶與泳池設備|泳池設備', '次氯酸設備|泳池設備', '熱泵空調|空調', '飲水機|飲水設備'].map((x, i) => { const [a, trade] = x.split('|'); return { id: `v${i + 1}`, name: `示範${a}廠商`, trade, contacts: DEMO_CONTACTS[i] ?? [], note: '' } }),
    contracts: [
      { id: 'k1', site: 'A01', title: '水質檢測合約', vendorId: 'v1', start: D(-150), end: D(25) }, { id: 'k2', site: 'A02', title: '水質檢測合約', vendorId: 'v1', start: D(-150), end: D(25) },
      { id: 'k3', site: 'A01', title: '清潔用品租賃合約', vendorId: 'v2', start: D(-240), end: D(125) }, { id: 'k4', site: 'A02', title: '清潔用品租賃合約', vendorId: 'v2', start: D(-310), end: D(55) },
    ],
    tasks: (['A01', 'A02'] as SiteId[]).flatMap((x, i) => [
      { ...task(`t${i}1`, x, '泳池水檢驗', 1, 1, 'v1'), group: '水質檢測', note: '驗大腸桿菌群、總菌落數。標準：總菌落數每毫升低於 500，大腸桿菌低於 1。採樣避開星期一。' }, { ...drink(`t${i}2`, x), group: '水質檢測', recheck: true, note: '驗大腸桿菌群，每季抽 1 台飲水機。標準：每 100 毫升 6 以下。採樣避開星期一。' }, { ...task(`t${i}3`, x, '清潔用品廠商例行保養', 1, 1, 'v2'), group: '清潔用品' },
      { ...task(`t${i}4`, x, '3M 樹脂濾心更換', 3, 1, 'v12', M3[i]), group: '飲水機濾心' }, { ...task(`t${i}5`, x, '3M 活性碳濾心更換', 12, i ? 4 : 1, 'v12', M3[i]), group: '飲水機濾心' }, { ...task(`t${i}7`, x, 'RO 濾心更換', 12, i ? 10 : 7, 'v12', [i ? 'e61' : 'e60']), group: '飲水機濾心' },
      { ...task(`t${i}6`, x, '次氯酸設備保養（過年前）', 12, 1, 'v10', [i ? 'e25' : 'e4']), early: true, group: '次氯酸設備' },
    ]),
    // 依這一季的行事曆排，只有最近兩週有示範紀錄
    washes: WASH_SITES.flatMap((site) => termWeeks(term0.start, offWeeks(term0)).map((start, i) => ({ id: `w${site}${i + 1}`, site, term: term0.name, no: i + 1, start, tanks: washTanks(site, i + 1), done: start < mondayOf(now) && start >= mondayOf(now.subtract(14, 'day')) ? { on: start, by: site === 'A02' ? '北屯老師' : '西屯老師', note: '示範紀錄', ...(site === 'A02' ? { ph: 7.7, acid: 1000 } : {}) } : undefined }))),
    purchases: [
      { id: 'E90', kind: '核銷單', site: 'A01', caseId: cases[13].id, lines: [{ name: '吹風機濾網罩', spec: '適用 HD-08', qty: 1, price: 100 }], vendor: '網路賣場（示範）', reason: '更換破損濾網罩', status: '待核銷', invoice: photo('發票'), createdBy: M1, createdAt: ago(2), events: [] },
      { id: 'P91', kind: '採購單', site: 'A01', caseId: cases[5].id, lines: [{ name: '暖風機出風口馬達', spec: 'FV-40BE2W', qty: 1, price: 1000 }], vendor: '原廠（示範）', reason: '出風口無法開啟', status: '待到貨', meNo: 'DEMO-001', createdBy: 'fix', createdAt: ago(20), events: [] },
    ],
    mails: [], audits: [], sent: {}, inspections: [],
    quotes: [{ id: 'q1', sites: ['A01', 'A02'], title: '示範：上半年水質檢測', vendorId: 'v1', quotedOn: D(-10), validUntil: D(20), status: '待簽回', note: '' }],
  }
}
