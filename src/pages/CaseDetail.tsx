import { Button, Checkbox, Form, Input, InputNumber, Modal, Select } from 'antd'
import dayjs from 'dayjs'
import { Fragment, ReactNode, useState } from 'react'
import * as R from '../rules'
import { go, useStore } from '../store'
import { CATEGORIES, CLOSE_KINDS, LocationSpec, WAITING } from '../types'
import { CaseTags, Contacts, caseTime, DayInput, Empty, fmt, fmtDay, Head, money, openCase, PhotoInput, Photos, Pill } from '../ui'
import { NO_RECORD } from '../sheet'
import { CaseSteps } from './CaseSteps'
import { QuotePill } from './Docs'
import { PurchaseModal } from './Purchases'

type Dlg = 'escalate' | 'assess' | 'wait' | 'done' | 'unfix' | 'reopen' | 'assign' | 'cost' | 'defer' | 'return' | '採購單' | '核銷單'
const TITLE: Partial<Record<Dlg, [string, string]>> = { escalate: ['轉給維修專員', '轉單'], assess: ['評估與排程', '儲存評估'], wait: ['改為等待', '儲存狀態'], done: ['完成維修', '完成維修'], defer: ['暫緩，季末再檢討', '暫緩'], return: ['退件，沒有壞', '退件'], unfix: ['不修，直接結案', '結案'], cost: ['修改花費', '儲存花費'], reopen: ['還有問題', '退回處理'], assign: ['改派負責人', '改派'] }
const req = (message: string) => [{ required: true, message }]

export function CaseDetail({ id }: { id: string }) {
  const { state: s, user, now, act } = useStore(); const [dlg, setDlg] = useState<Dlg>(); const [note, setNote] = useState(''); const [form] = Form.useForm()
  const c = s.cases.find((x) => x.id === id)
  if (!c || !R.canSeeSite(user, c.site)) return <><Head title="找不到案件" sub="編號可能有誤，或不屬於你的據點。" /><Button onClick={() => go('/cases')}>回到案件清單</Button></>
  const open = R.isOpen(c), can = R.canHandle(user, c), eq = s.equipment.find((e) => e.id === c.equipmentId), vendor = s.vendors.find((v) => v.id === c.vendorId)
  const areaSpecs = s.specs.filter((x) => x.locationIds.includes(c.locationId)), specs = areaSpecs.filter((x) => R.related(c.item + c.desc, x.kind + (x.partId ? R.partName(s, x.partId) : ''))), others = areaSpecs.filter((x) => !specs.includes(x))
  const partIds = eq ? eq.partIds : [...new Set(specs.flatMap((x) => x.partId ?? []))]
  const specName = (x: LocationSpec) => x.partId ? R.partName(s, x.partId) : x.kind, specText = (x: LocationSpec) => x.spec || s.parts.find((p) => p.id === x.partId)?.spec || '規格待補'
  const past = s.cases.filter((x) => x.id !== c.id && x.site === c.site && (c.equipmentId ? x.equipmentId === c.equipmentId : x.locationId === c.locationId && ((!!c.place && x.place === c.place) || R.related(x.item, c.item)))).slice(0, 6)
  const purchases = s.purchases.filter((p) => p.caseId === c.id), quotes = s.quotes.filter((q) => q.caseId === c.id && R.canSeeQuote(user, q))
  const show = (d: Dlg) => { form.resetFields(); form.setFieldsValue({ plannedDate: c.plannedDate, assessment: c.assessment, vendorId: c.vendorId, completedOn: now.format('YYYY-MM-DD'), category: c.category ?? eq?.category, used: [], photos: [], labor: c.labor, material: c.material, assignee: c.assigneeId }); setDlg(d) }
  const submit = async () => {
    const v = await form.validateFields().catch(() => null); if (!v) return
    const r = act((d, u, t) => {
      if (dlg === 'escalate') R.escalateCase(d, u, t, id, v.reason, v.tried)
      if (dlg === 'assess') R.assessCase(d, u, t, id, v.assessment, v.plannedDate, v.vendorId)
      if (dlg === 'wait') R.setWaiting(d, u, t, id, v.status, v.followUp, v.note ?? '')
      if (dlg === 'done') R.completeCase(d, u, t, id, { ...v, used: (v.used ?? []).map((partId: string) => ({ partId, qty: 1 })) })
      if (dlg === 'unfix') R.closeUnfixable(d, u, t, id, v.kind, v.reason)
      if (dlg === 'return') R.returnCase(d, u, t, id, v.reason)
      if (dlg === 'defer') R.deferCase(d, u, t, id, v)
      if (dlg === 'reopen') R.reopenCase(d, u, t, id, v.reason)
      if (dlg === 'cost') R.updateCost(d, u, t, id, v.labor, v.material)
      if (dlg === 'assign') R.reassignCase(d, u, t, id, v.assignee)
    }, '已更新案件')
    if (r.ok) setDlg(undefined)
  }
  const billed = purchases.filter((p) => ['已到貨', '待核銷', '已核銷'].includes(p.status)).reduce((n, p) => n + R.purchaseTotal(p), 0)
  const cost = <><p className="mid" style={{ marginTop: 0 }}>請填沒有開單的花費，沒有就填 0。{billed > 0 ? `已開請購或核銷單的 ${money(billed)} 元會自動加總，不要重複填。` : '有開請購或核銷單的金額會自動加總。'}</p><div className="row" style={{ alignItems: 'start' }}><Form.Item name="labor" label="工錢（元）" rules={req('沒有就填 0')}><InputNumber min={0} precision={0} /></Form.Item><Form.Item name="material" label="材料費（元）" rules={req('沒有就填 0')}><InputNumber min={0} precision={0} /></Form.Item></div></>
  const fields: Partial<Record<Dlg, ReactNode>> = {
    escalate: <><Form.Item name="reason" label="為什麼無法處理" rules={req('請填寫轉單原因')}><Input.TextArea rows={2} /></Form.Item><Form.Item name="tried" label="已經試過哪些處理" rules={req('請填寫已經試過的處理')}><Input.TextArea rows={2} placeholder="例如：重新鎖緊、更換電池；還沒處理也請寫明" /></Form.Item></>,
    assess: <><Form.Item name="assessment" label="評估結果" rules={req('請填寫評估結果')}><Input.TextArea rows={3} /></Form.Item><Form.Item name="plannedDate" label="預計維修日" rules={req('請選擇預計維修日')}><DayInput future /></Form.Item><Form.Item name="vendorId" label="配合廠商（選填）"><Select allowClear options={s.vendors.map((x) => ({ value: x.id, label: `${x.name}（${x.trade}）` }))} /></Form.Item></>,
    wait: <><Form.Item name="status" label="在等什麼" rules={req('請選擇狀態')}><Select options={WAITING.filter((w) => w !== '採購簽核中').map((w) => ({ value: w, label: w }))} /></Form.Item><Form.Item name="followUp" label="下次追蹤日" extra="當天會寄信提醒負責人。" rules={req('請選擇下次追蹤日')}><DayInput future /></Form.Item><Form.Item name="note" label="說明（選填）"><Input.TextArea rows={2} /></Form.Item></>,
    cost,
    done: <><Form.Item name="photos" label="修好後的照片" rules={[{ validator: (_, v) => v?.length ? Promise.resolve() : Promise.reject(new Error('請至少附上 1 張照片')) }]}><PhotoInput max={R.LIMITS.maxPhotos} /></Form.Item><Form.Item name="resolution" label="處理方式" rules={req('請填寫處理方式')}><Input.TextArea rows={3} placeholder="例如：更換軟管，測試不再漏水" /></Form.Item><Form.Item name="completedOn" label="完成日" rules={req('請選擇完成日')}><DayInput past /></Form.Item><Form.Item name="category" label="修繕類別" rules={req('請選擇修繕類別')}><Select options={CATEGORIES.map((x) => ({ value: x, label: x }))} /></Form.Item>
      {cost}
      <Form.Item name="used" label="用了哪些耗材（選填）" extra="只做紀錄，方便下次查。" style={{ marginBottom: 0 }}><Select mode="multiple" optionFilterProp="label" options={[...s.parts].sort((a, b) => +partIds.includes(b.id) - +partIds.includes(a.id)).map((p) => ({ value: p.id, label: p.spec ? `${p.name}（${p.spec}）` : p.name }))} /></Form.Item></>,
    unfix: <><Form.Item name="kind" label="結案原因" rules={req('請選擇結案原因')}><Select options={CLOSE_KINDS.map((x) => ({ value: x, label: x }))} /></Form.Item><Form.Item name="reason" label="說明" extra="報修人會看到這段。" rules={req('請填寫說明')}><Input.TextArea rows={3} /></Form.Item></>,
    return: <Form.Item name="reason" label="退件說明" extra="報修人會看到這段。請寫清楚怎樣才需要報修。" rules={req('請填寫退件說明')}><Input.TextArea rows={3} placeholder="例如：少量水珠是正常的，滴到地上才需要報修" /></Form.Item>,
    defer: <><p className="mid" style={{ marginTop: 0 }}>不用填日期。{R.currentTerm(s, now) ? `「${R.currentTerm(s, now)!.name}」季末前會提醒大家一起檢討。` : '還沒有設定這一季的日期，請維修專員先到「設定」新增。'}</p><Form.Item name="safe" valuePropName="checked" rules={[{ validator: (_, v) => v ? Promise.resolve() : Promise.reject(new Error('請先確認，才能暫緩')) }]}><Checkbox>我確認不影響營運，也沒有安全疑慮</Checkbox></Form.Item><Form.Item name="reason" label="為什麼可以先不修" rules={req('請填寫暫緩原因')}><Input.TextArea rows={2} /></Form.Item><Form.Item name="estimate" label="大概要花多少（元，選填）" extra="員工看不到金額。"><InputNumber min={0} precision={0} style={{ width: '100%' }} /></Form.Item></>,
    reopen: <Form.Item name="reason" label="還有什麼問題" rules={req('請說明還有什麼問題')}><Input.TextArea rows={3} /></Form.Item>,
    assign: <Form.Item name="assignee" label="負責人" rules={req('請選擇負責人')}><Select options={s.users.filter((x) => x.role === 'maintainer' || (x.role === 'siteManager' && x.site === c.site)).map((x) => ({ value: x.id, label: x.name }))} /></Form.Item>,
  }
  const next = c.status === '待受理' ? `請在 ${R.acceptDeadline(c).format('M/D HH:mm')} 前受理` : R.needsAssessment(c) ? `請在 ${R.assessDeadline(c).format('M/D')} 前填寫評估和預計維修日` : R.isDeferred(c) ? `${R.termName(s, c)}季末檢討` : R.isWaiting(c) && !c.followUp ? '還沒填下次追蹤日' : R.isWaiting(c) ? `下次追蹤日 ${fmtDay(c.followUp)}` : c.status === '處理中' && c.plannedDate ? `預計維修日 ${fmtDay(c.plannedDate)}` : c.status === '待驗收' ? (c.urgent ? '緊急案件要有人驗收才會結案' : `${dayjs(c.completedAt).add(R.LIMITS.verifyDays, 'day').format('M/D')} 前沒人驗收會自動結案`) : ''
  return <>
    <Head title={c.item} sub={`維修單號 ${c.id}　${R.siteOf(s, c.site).name}　${R.placeOf(s, c)}`}><Button onClick={() => go('/cases')}>回到案件清單</Button></Head>
    <section className="card">
      <CaseSteps c={c} />
      <div className="row" style={{ justifyContent: 'space-between' }}><CaseTags c={c} /><span className="mid">{next}</span></div>
      {c.status === '待驗收' && (R.canVerify(user, c) ? <div className="row" style={{ marginTop: 16 }}><Button type="primary" onClick={() => act((d, u, t) => R.verifyCase(d, u, t, id), '驗收通過，已結案')}>確認修好，結案</Button><Button onClick={() => show('reopen')}>還有問題</Button></div> : <p className="mid" style={{ marginBottom: 0 }}>等報修人或主管驗收。修的人不能驗收自己的案件。</p>)}
      {open && c.status !== '待驗收' && can && <div className="row" style={{ marginTop: 16 }}>
        {c.status === '待受理' ? <><Button type="primary" onClick={() => act((d, u, t) => R.acceptCase(d, u, t, id), '已受理，由你負責')}>受理案件</Button><Button onClick={() => show('return')}>退件（沒有壞）</Button></> : <>
          {R.needsAssessment(c) ? <Button type="primary" onClick={() => show('assess')}>填寫評估與排程</Button> : <Button type="primary" onClick={() => show('done')}>完成維修</Button>}
          {R.needsAssessment(c) ? <Button onClick={() => show('done')}>完成維修</Button> : <Button onClick={() => show('assess')}>調整評估與排程</Button>}
          {(R.isWaiting(c) || R.isDeferred(c)) && <Button onClick={() => act((d, u, t) => R.resumeCase(d, u, t, id), '已恢復處理')}>恢復處理</Button>}
          <Button onClick={() => show('wait')}>改為等待</Button>
          {!c.urgent && !R.isDeferred(c) && <Button onClick={() => show('defer')}>不急，季末再檢討</Button>}
          {!c.escalatedAt && <Button onClick={() => show('escalate')}>轉給維修專員</Button>}
          <Button onClick={() => setDlg('採購單')}>需要採購</Button><Button onClick={() => setDlg('核銷單')}>需要核銷</Button>
          <Button onClick={() => show('return')}>退件（沒有壞）</Button>
          <Button type="text" onClick={() => show('unfix')}>不修，直接結案</Button></>}
      </div>}
      {open && c.status !== '待驗收' && R.seesAllSites(user) && <Button type="text" style={{ marginTop: 8 }} onClick={() => show('assign')}>改派負責人</Button>}
      {(!open || c.status === '待驗收') && c.status !== '已退件' && can && R.canManageSite(user, c.site) && <div className="row" style={{ marginTop: 16 }}><Button onClick={() => setDlg('核銷單')}>補開核銷</Button><Button onClick={() => show('cost')}>修改花費</Button></div>}
      {R.canRecheck(user, c, now) && <><p className="mid" style={{ marginBottom: 0 }}>報修人已確認修好並結案。你可以在 {dayjs(c.closedAt).add(R.LIMITS.reopenDays, 'day').format('M/D')} 前到現場複查，不複查也不影響結案。</p><div className="row" style={{ marginTop: 16 }}><Button type="primary" onClick={() => act((d, u, t) => R.recheckCase(d, u, t, id), '已記錄複查')}>複查沒問題</Button><Button onClick={() => show('reopen')}>複查沒過，退回處理</Button></div></>}
      {(c.status === '已結案' || c.status === '已退件') && !R.canRecheck(user, c, now) && R.canReopen(user, c, now) && <div className="row" style={{ marginTop: 16 }}><Button onClick={() => show('reopen')}>還是有問題，重開案件</Button></div>}
    </section>
    <div className="two">
      <div>
        <section className="card"><h2>報修內容</h2><p className="pre" style={{ marginTop: 0 }}>{c.desc}</p>{c.afterPhotos.length ? <div className="row" style={{ alignItems: 'start', gap: 24 }}><div><h3>報修時</h3><Photos list={c.photos} /></div><div><h3>修好後</h3><Photos list={c.afterPhotos} /></div></div> : c.photos.length ? <Photos list={c.photos} /> : <p className="muted mid">照片：{NO_RECORD}</p>}
          <dl className="kv" style={{ marginTop: 16 }}><dt>報修人</dt><dd>{c.reporterName}</dd><dt>報修時間</dt><dd>{caseTime(c)}</dd><dt>負責人</dt><dd>{R.ownerName(s, c)}</dd>
            {c.assessment && <><dt>評估</dt><dd>{c.assessment}</dd></>}{c.plannedDate && <><dt>預計維修日</dt><dd>{fmtDay(c.plannedDate)}</dd></>}{vendor && <><dt>配合廠商</dt><dd>{vendor.name}{user.role !== 'staff' && <Contacts list={vendor.contacts} />}</dd></>}{c.resolution && <><dt>{c.status === '無法修復／不處理' || c.status === '已退件' ? '結果' : '處理方式'}</dt><dd>{R.outcome(c)}</dd></>}{R.isDeferred(c) && <><dt>暫緩原因</dt><dd>{c.deferReason}</dd>{R.canSeeMoney(user) && c.estimate != null && <><dt>預估花費</dt><dd>{money(c.estimate)} 元</dd></>}</>}{c.sheet && !open && !c.completedOn && <><dt>完成日</dt><dd className="muted">{NO_RECORD}</dd><dt>驗收</dt><dd className="muted">{NO_RECORD}</dd></>}{c.completedOn && <><dt>完成日</dt><dd>{fmtDay(c.completedOn)}</dd></>}{c.closedAt && c.status === '已結案' && <><dt>驗收</dt><dd>{c.autoClosed ? '逾期自動結案，沒有人驗收' : c.verifiedBy}　{fmt(c.closedAt)}</dd></>}{c.recheckedBy && <><dt>主管複查</dt><dd>{c.recheckedBy}　{fmt(c.recheckedAt)}</dd></>}{R.canSeeMoney(user) && (c.labor != null || billed > 0) && <><dt>總花費</dt><dd>{money(R.caseCost(s, id))} 元（工錢 {money(c.labor ?? 0)}、材料 {money(c.material ?? 0)}、開單 {money(billed)}）</dd></>}</dl></section>
        <section className="card"><h2>處理紀錄</h2><ul className="list">{[...c.events].reverse().map((e, i) => <li key={i}><span className="muted small">{fmt(e.at)}　{e.by}</span><div className="mid pre">{e.text}</div></li>)}</ul>
          <div className="row" style={{ marginTop: 16, flexWrap: 'nowrap' }}><Input aria-label="留言" placeholder="補充說明或詢問進度" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /><Button onClick={() => { if (act((d, u, t) => R.commentCase(d, u, t, id, note)).ok) setNote('') }}>留言</Button></div></section>
      </div>
      <div>
        <section className="card"><h2>維修參考</h2>
          {can && open && <Select aria-label="對應設備" allowClear showSearch optionFilterProp="label" placeholder="對應設備（選了會帶出型號和 SOP）" style={{ width: '100%', marginBottom: 16 }} value={c.equipmentId} onChange={(v) => act((d, u, t) => R.linkEquipment(d, u, t, id, v), '已更新對應設備')} options={s.equipment.filter((e) => e.site === c.site && (e.status !== '報廢' || e.id === c.equipmentId)).map((e) => ({ value: e.id, label: `${e.name}（${R.placeOf(s, e)}）` }))} />}
          {R.inWarranty(eq, now) && <p style={{ marginTop: 0 }}><Pill tone="warn">保固內，到 {fmtDay(eq!.warrantyUntil)}</Pill>　請先聯絡原廠，再決定要不要自費修。</p>}
          {eq && <><h3>{eq.name}</h3><dl className="kv" style={{ marginBottom: 16 }}><dt>品牌型號</dt><dd>{[eq.brand, eq.model].filter(Boolean).join(' ') || '待確認'}</dd>{eq.serial && <><dt>序號</dt><dd>{eq.serial}</dd></>}{eq.refrigerant && <><dt>冷媒</dt><dd>{eq.refrigerant}</dd></>}{eq.warrantyUntil && <><dt>保固到期</dt><dd>{fmtDay(eq.warrantyUntil)}</dd></>}{eq.note && <><dt>備註</dt><dd>{eq.note}</dd></>}{eq.standards.map((x) => <Fragment key={x.item}><dt>{x.item}</dt><dd>{x.range}</dd></Fragment>)}{eq.settings.map((x) => <Fragment key={x.item}><dt>{x.item}（{s.season}）</dt><dd className="pre">{(s.season === '夏令' ? x.summer : x.winter) || '—'}</dd></Fragment>)}</dl>
            <div className="row" style={{ marginBottom: 16 }}><Button size="small" onClick={() => go(`/equipment/${eq.id}`)}>查看設備{eq.sops.length ? `與 SOP（${eq.sops.length} 份）` : '資料'}</Button></div></>}
          {!eq && specs.map((x) => <div key={x.id} style={{ marginBottom: 12 }}><div className="row"><h3>{specName(x)}</h3>{!x.verified && <Pill tone="warn">待確認</Pill>}</div><span className="mid">{specText(x)}</span></div>)}
          {!eq && !!others.length && <details className="mid" style={{ marginBottom: 12 }}><summary>同區域的其他規格（{others.length}）</summary><ul>{others.map((x) => <li key={x.id}>{specName(x)}：{specText(x)}</li>)}</ul></details>}
          {eq && !!partIds.length && <><h3>適用耗材</h3><ul className="list mid">{partIds.map((id) => { const p = s.parts.find((x) => x.id === id); return p && <li key={id}>{p.name}{p.spec && `：${p.spec}`}{p.buyFrom && <span className="muted small">　購買處：{p.buyFrom}</span>}</li> })}</ul></>}
          {!eq && !specs.length && <Empty>沒有找到相符的規格。</Empty>}</section>
        <section className="card"><h2>{eq ? '這台設備' : '類似案件'}{eq ? '的維修史' : ''}</h2>{past.length ? <ul className="list">{past.map((x) => <li key={x.id}><button className="item" onClick={() => openCase(x.id)}><span><b>{x.item}</b><br /><span className="muted small">{fmtDay(x.createdAt)}　{x.resolution ?? x.desc}</span></span></button></li>)}</ul> : <Empty>沒有其他紀錄。</Empty>}</section>
        {!!quotes.length && <section className="card"><h2>報價單</h2><ul className="list">{quotes.map((q) => <li key={q.id}><button className="item" onClick={() => go('/docs?t=quote')}><span><b>{q.title}</b><br /><span className="muted small">{fmtDay(q.quotedOn)}{q.amount != null && `　${money(q.amount)} 元`}</span></span><QuotePill q={q} /></button></li>)}</ul></section>}
        {R.canSeeMoney(user) && !!purchases.length && <section className="card"><h2>請購與核銷</h2><ul className="list">{purchases.map((p) => <li key={p.id}><button className="item" onClick={() => go('/purchases')}><span><b>{p.kind} {p.id}</b><br /><span className="muted small">{p.lines.map((l) => l.name).join('、')}　{R.purchaseTotal(p).toLocaleString()} 元</span></span><Pill tone={['已到貨', '已核銷'].includes(p.status) ? 'ok' : p.status === '已退回' ? 'err' : 'warn'}>{p.status}</Pill></button></li>)}</ul></section>}
      </div>
    </div>
    {dlg && TITLE[dlg] && <Modal open title={TITLE[dlg]![0]} okText={TITLE[dlg]![1]} cancelText="取消" onOk={submit} onCancel={() => setDlg(undefined)} okButtonProps={{ danger: dlg === 'unfix' }}><Form form={form} layout="vertical" requiredMark={false}>{fields[dlg]}</Form></Modal>}
    {(dlg === '採購單' || dlg === '核銷單') && <PurchaseModal kind={dlg} site={c.site} caseId={c.id} reason={`${R.siteOf(s, c.site).name} ${R.placeOf(s, c)} ${c.item}維修`} onClose={() => setDlg(undefined)} />}
  </>
}
