import { Fragment, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import {
  Library,
  ClipboardList,
  Users,
  UserRound,
  ShieldCheck,
  LogOut,
  UploadCloud,
  Settings,
  Eye,
} from 'lucide-react';
import { useData, api, type User } from '@/api';
import { Session, BrandMark, Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SkillsPage } from './console/SkillsPage';
import { SubmitPage } from './console/SubmitPage';
import { ReviewPage, MySubmissions } from './console/ReviewPage';
import { Account, Members } from './console/Members';
import { EmailSettingsPage } from './console/EmailSettingsPage';
import { VisibilitySettingsPage } from './console/VisibilitySettingsPage';

const ROLE_LABEL: Record<User['role'], string> = {
  admin: '管理员',
  reviewer: '审核员',
  member: '成员',
};

/**
 * 侧栏导航项样式：对齐 qagent-manager 机构后台侧栏 —— h-9 / px-2.5 / 13px，
 * 激活态 = gold-15 底 + gold 字重（不再画左侧金条），未激活 = 前景色 + hover 底色。
 */
function navItemClass(isActive: boolean) {
  return cn(
    'flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors',
    isActive
      ? 'bg-[var(--accent-subtle-background)] font-semibold text-highlight'
      : 'text-foreground hover:bg-[var(--sidebar-hover)]'
  );
}

/**
 * 当前页判定按**路径段**比，不是裸 startsWith——后者会让 /console/submit
 * 命中 /console/submissions，标题与高亮都会挂到错的项上。
 */
function isActivePath(to: string, pathname: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

interface ConsolePage {
  path: string;
  label: string;
  icon: typeof Library;
  group: string;
  page: ReactNode;
  hidden?: boolean;
}

export default function Console() {
  const { pathname } = useLocation();
  const me = useData<User>('/auth/me');
  const logout = useMutation({
    mutationFn: async () => {
      await api('/auth/logout', 'POST');
    },
    onSuccess: () => location.replace('/'),
  });
  if (me.error) return <Alert error={me.error} />;
  if (!me.data) return <p className="p-6">正在加载…</p>;
  const user = me.data;
  const pages: ConsolePage[] = [
    {
      path: 'skills',
      label: '技能与插件库',
      icon: Library,
      group: '技能',
      page: <SkillsPage />,
    },
    {
      path: 'submit',
      label: '提交技能/插件',
      icon: UploadCloud,
      group: '技能',
      page: <SubmitPage />,
    },
    {
      path: 'submissions',
      label: '我的提交',
      icon: ClipboardList,
      group: '技能',
      page: <MySubmissions />,
    },
    {
      path: 'review',
      label: '审核工作台',
      icon: ShieldCheck,
      group: '管理',
      page: <ReviewPage />,
      hidden: user.role === 'member',
    },
    {
      path: 'members',
      label: '成员管理',
      icon: Users,
      group: '管理',
      page: <Members />,
      hidden: user.role !== 'admin',
    },
    {
      path: 'visibility',
      label: '类别设置',
      icon: Eye,
      group: '管理',
      page: <VisibilitySettingsPage />,
      hidden: user.role !== 'admin',
    },
    {
      path: 'email',
      label: '系统设置',
      icon: Settings,
      group: '管理',
      page: <EmailSettingsPage />,
      hidden: user.role !== 'admin',
    },
    {
      path: 'account',
      label: '个人设置',
      icon: UserRound,
      group: '账户',
      page: <Account />,
    },
  ].filter((page) => !page.hidden);
  const title = pages.find(({ path }) => isActivePath(`/console/${path}`, pathname))?.label;
  return (
    <Session.Provider value={user}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
        <aside className="flex shrink-0 flex-col border-b bg-[var(--sidebar-background)] md:w-[220px] md:border-b-0 md:border-r">
          <div className="flex h-12 shrink-0 items-center gap-2.5 overflow-hidden border-b px-4">
            <BrandMark size={26} className="text-[15px] tracking-tight" />
          </div>
          <nav className="flex min-h-0 shrink-0 gap-0.5 overflow-auto px-2 py-2 md:flex-1 md:flex-col md:py-3 md:[scrollbar-gutter:stable]">
            {pages.map(({ path, label, icon: Icon, group }, index) => (
              <Fragment key={path}>
                {/* 组标题：本项带组且与上一可见项不同组时渲染（不可点）。移动端侧栏是横向
                    条，组标题只留空位会歪，故小屏隐藏。 */}
                {group && group !== pages[index - 1]?.group && (
                  <div className="eyebrow hidden items-center gap-1.5 px-2.5 pb-1.5 pt-2 md:flex">
                    {group}
                  </div>
                )}
                <NavLink
                  to={'/console/' + path}
                  title={label}
                  className={() => navItemClass(isActivePath(`/console/${path}`, pathname))}
                >
                  <Icon className="size-4 shrink-0" />
                  {/* 单行截断，不换行：长标签换行会把行高与选中高亮撑成两行。 */}
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                </NavLink>
              </Fragment>
            ))}
          </nav>
          <div className="hidden shrink-0 items-center gap-2.5 border-t p-3 md:flex">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--brand-orange)] text-xs font-bold text-primary-foreground">
              {user.email.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div
                className="truncate text-[13px] font-semibold text-foreground"
                title={user.email}
              >
                {user.email}
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {ROLE_LABEL[user.role]}
              </div>
            </div>
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-4 border-b bg-header px-4 sm:px-6">
            <h1 className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight">
              {title}
            </h1>
            <span className="truncate md:hidden">{user.email}</span>
            <Button variant="ghost" onClick={() => logout.mutate()}>
              <LogOut />
              退出登录
            </Button>
          </header>
          <div className="relative min-h-0 flex-1 overflow-y-auto">
            <main className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:p-6 xl:px-10 xl:py-8">
              <Alert error={logout.error} />
              <Routes>
                {pages.map(({ path, page }) => (
                  <Route key={path} path={path} element={page} />
                ))}
                <Route path="*" element={<Navigate to="/console/skills" replace />} />
              </Routes>
            </main>
          </div>
        </div>
      </div>
    </Session.Provider>
  );
}
