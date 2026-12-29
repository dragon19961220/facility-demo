import { SiteId, State } from './types'
/**
 * 報修人名單。這是和 Me 人資系統串接的唯一入口：
 * 展示版用本機名單；接上後改成由後端提供在職人員，其他畫面不用改。
 * 免登入頁會公開這份名單，所以只能回傳顯示名稱與據點，不可帶電話、Email 等資料。
 */
export function reporters(s: State, site?: SiteId) {
  const opt = (own: boolean) => s.users.filter((u) => (u.site === site) === own).map((u) => ({ value: u.id, label: u.name }))
  return [{ label: '這個據點', options: opt(true) }, { label: '其他據點', options: opt(false) }].filter((g) => g.options.length)
}
