import type { Component } from 'vue'
import {
  CreditCard,
  FilePen,
  FileText,
  Folder,
  House,
  Library,
  MessageCircleQuestionMark,
  MessagesSquare,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-vue-next'
import { ADMIN_VIEW_ROUTES } from './adminView'

export interface NavigationItem {
  /** 路由名，与 router/index.ts 一致 */
  name:
    | 'Overview'
    | 'Prompts'
    | 'Insights'
    | 'Reputation'
    | 'ModelAnswer'
    | 'Knowledge'
    | 'Content'
    | 'Sources'
    | 'Team'
    | 'Subscription'
    | 'Admin'
  path: string
  title: string
  icon: Component
  /** 角标：启用提问数（GET /sites/{siteId}/prompts/summary）；未处理系统告警数（GET /admin/system-alerts/summary） */
  badge?: 'enabledPrompts' | 'systemAlerts'
  /** 无后端支撑，仅占位 */
  disabled?: boolean
  /** 仅系统管理员可见（GET /auth/me 的 isSystemAdmin） */
  adminOnly?: boolean
}

export interface NavigationGroup {
  title: '品牌' | '数据' | '优化' | '工作空间'
  items: NavigationItem[]
}

/**
 * 按管理员身份过滤导航项；非管理员看不到 adminOnly 项。
 * 只读视角（adminView）下再去掉 adminOnly 项和不在可进入集合里的项（ADMIN_VIEW_ROUTES），空组照旧滤掉。
 */
export function visibleNavigation(isSystemAdmin: boolean, adminView = false): NavigationGroup[] {
  return navigation
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        adminView
          ? !item.adminOnly && ADMIN_VIEW_ROUTES.has(item.name)
          : !item.adminOnly || isSystemAdmin,
      ),
    }))
    .filter((group) => group.items.length)
}

export const navigation: NavigationGroup[] = [
  {
    title: '品牌',
    items: [
      { name: 'Overview', path: '/overview', title: '概览', icon: House },
      {
        name: 'Prompts',
        path: '/prompts',
        title: '用户提问',
        icon: MessageCircleQuestionMark,
        badge: 'enabledPrompts',
      },
    ],
  },
  {
    title: '数据',
    items: [
      { name: 'Insights', path: '/insights', title: '可见度分析', icon: TrendingUp },
      { name: 'Reputation', path: '/reputation', title: '品牌口碑', icon: MessagesSquare },
      { name: 'ModelAnswer', path: '/model-answer', title: '回答记录', icon: FileText },
    ],
  },
  {
    title: '优化',
    items: [
      { name: 'Knowledge', path: '/knowledge', title: '品牌信息', icon: Folder },
      { name: 'Content', path: '/content', title: '内容管理', icon: FilePen },
      { name: 'Sources', path: '/sources', title: '信源管理', icon: Library },
    ],
  },
  {
    title: '工作空间',
    items: [
      { name: 'Team', path: '/team', title: '团队管理', icon: Users },
      { name: 'Subscription', path: '/subscription', title: '套餐与积分', icon: CreditCard },
      {
        name: 'Admin',
        path: '/admin',
        title: '后台管理',
        icon: ShieldCheck,
        badge: 'systemAlerts',
        adminOnly: true,
      },
    ],
  },
]
