import {
  Activity,
  BellRing,
  Building2,
  Cpu,
  CreditCard,
  FileText,
  Globe,
  KeyRound,
  MonitorSmartphone,
  ScrollText,
  Settings,
  Store,
  Ticket,
  Trophy,
  UserCog,
} from 'lucide-vue-next'

export const ADMIN_BACK_TITLE = '后台管理'
export const ADMIN_ENTRY_FALLBACK = '/overview'
export const adminNavigation = [
  {
    title: '运营',
    items: [
      { name: 'AdminPlanCodes', path: '/admin/plan-codes', title: '兑换码管理', icon: Ticket },
      { name: 'AdminPlans', path: '/admin/plans', title: '套餐配置', icon: CreditCard },
      { name: 'AdminDevices', path: '/admin/devices', title: '设备管理', icon: MonitorSmartphone },
      { name: 'AdminModelConfig', path: '/admin/models', title: '模型配置', icon: Cpu },
      { name: 'AdminArticles', path: '/admin/articles', title: '文章管理', icon: FileText },
      { name: 'AdminRankings', path: '/admin/rankings', title: '榜单管理', icon: Trophy },
      { name: 'AdminUsers', path: '/admin/users', title: '用户管理', icon: UserCog },
      {
        name: 'AdminLoginProviders',
        path: '/admin/login-providers',
        title: '登录方式',
        icon: KeyRound,
      },
      {
        name: 'AdminSystemSettings',
        path: '/admin/system-settings',
        title: '系统设置',
        icon: Settings,
      },
      { name: 'AdminTenants', path: '/admin/tenants', title: '租户管理', icon: Building2 },
      { name: 'AdminSites', path: '/admin/sites', title: '品牌目录', icon: Store },
      { name: 'AdminMonitoring', path: '/admin/monitoring', title: '任务监控', icon: Activity },
      {
        name: 'AdminSystemAlerts',
        path: '/admin/alerts',
        title: '系统告警',
        icon: BellRing,
        badge: 'alerts' as const,
      },
      {
        name: 'AdminCitationDomains',
        path: '/admin/citation-domains',
        title: '来源域名审核',
        icon: Globe,
      },
      { name: 'AdminAuditLogs', path: '/admin/audit-logs', title: '审计日志', icon: ScrollText },
    ],
  },
]
