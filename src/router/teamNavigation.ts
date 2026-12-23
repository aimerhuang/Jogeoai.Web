import type { Component } from 'vue'
import { Building2, CircleDollarSign, LayoutGrid, Settings, Sparkles } from 'lucide-vue-next'

/** 团队管理二级侧栏项；name 与 routes.ts 中 /team 子路由一致。 */
export interface TeamNavigationItem {
  name:
    | 'TeamOverview'
    | 'TeamMetering'
    | 'TeamSettings'
    | 'TeamBrands'
    | 'TeamMonitoring'
    | 'TeamApiKeys'
    | 'TeamMembers'
    | 'TeamLogs'
  path: string
  title: string
  icon: Component
  /** 角标来源：brands = 团队内 active 品牌数（brand store）；members = 套餐用量中的成员数（subscription store） */
  badge?: 'brands' | 'members'
  /** 无后端支撑，仅占位（显示「即将上线」，落到 Placeholder 页） */
  placeholder?: boolean
}

export interface TeamNavigationGroup {
  title: '概览' | '配置' | '成员'
  items: TeamNavigationItem[]
}

/** 返回项标题与无来源记录时的回退路径。 */
export const TEAM_BACK_TITLE = '团队管理'
export const TEAM_ENTRY_FALLBACK = '/overview'

export const teamNavigation: TeamNavigationGroup[] = [
  {
    title: '概览',
    items: [
      { name: 'TeamOverview', path: '/team/overview', title: '团队视图', icon: LayoutGrid },
      { name: 'TeamMetering', path: '/team/metering', title: '计量中心', icon: CircleDollarSign },
    ],
  },
  {
    title: '配置',
    items: [
      { name: 'TeamSettings', path: '/team/settings', title: '团队设置', icon: Settings },
      {
        name: 'TeamBrands',
        path: '/team/brands',
        title: '品牌管理',
        icon: Building2,
        badge: 'brands',
      },
      {
        name: 'TeamMonitoring',
        path: '/team/monitoring',
        title: '大模型监控配置',
        icon: Sparkles,
      },
    ],
  },
]
