import { App as AntApp, ConfigProvider } from 'antd'
import zhTW from 'antd/locale/zh_TW'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-tw'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { StoreProvider } from './store'
import './styles.css'
dayjs.locale('zh-tw')

createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={zhTW} button={{ autoInsertSpace: false }} theme={{
    token: {
      colorPrimary: '#2778BE', colorPrimaryHover: '#1F6098', colorPrimaryActive: '#184A76', colorInfo: '#1F6098', colorSuccess: '#2B6B4A', colorWarning: '#7A5200', colorError: '#B3363A', colorLink: '#1F6098',
      colorText: '#333333', colorTextDescription: '#666666', colorTextPlaceholder: '#767676', colorBorder: '#7E8A96', colorBorderSecondary: '#D4E4F2', colorBgLayout: '#F4F8FC',
      borderRadius: 8, borderRadiusLG: 12, controlHeight: 40, fontSize: 14, fontFamily: 'var(--font-base)', boxShadow: '0 8px 24px rgba(39,120,190,.16)', boxShadowSecondary: '0 8px 24px rgba(39,120,190,.16)',
    },
    components: {
      Button: { fontWeight: 500, paddingInline: 20, primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', defaultColor: '#1F6098', defaultBorderColor: '#2778BE', defaultHoverBg: '#E9F2F8', defaultHoverColor: '#1F6098', defaultHoverBorderColor: '#2778BE' },
      Table: { headerBg: '#E9F2F8', headerColor: '#1F6098', rowHoverBg: '#F4F8FC', borderColor: '#D4E4F2', cellPaddingBlock: 12, cellPaddingInline: 16, headerSplitColor: 'transparent', bodySortBg: '#FFFFFF', headerSortActiveBg: '#E9F2F8', headerSortHoverBg: '#D4E4F2' },
    },
  }}><AntApp><StoreProvider><App /></StoreProvider></AntApp></ConfigProvider>,
)
