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
} from 'lucide-react';
import { useData, api, type User } from '@/api';
import { Session, BrandMark, Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { SkillsPage } from './console/SkillsPage';
import { SubmitPage } from './console/SubmitPage';
import { ReviewPage, MySubmissions } from './console/ReviewPage';
import { Account, Members } from './console/Members';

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
  const pages = [
    { path: 'skills', label: '技能库', icon: Library, page: <SkillsPage /> },
    { path: 'submit', label: '提交技能', icon: UploadCloud, page: <SubmitPage /> },
    { path: 'submissions', label: '我的提交', icon: ClipboardList, page: <MySubmissions /> },
    {
      path: 'review',
      label: '审核工作台',
      icon: ShieldCheck,
      page: <ReviewPage />,
      hidden: user.role === 'member',
    },
    {
      path: 'members',
      label: '成员管理',
      icon: Users,
      page: <Members />,
      hidden: user.role !== 'admin',
    },
    { path: 'account', label: '个人设置', icon: UserRound, page: <Account /> },
  ].filter((page) => !page.hidden);
  return (
    <Session.Provider value={user}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
        <aside className="flex shrink-0 flex-col border-r bg-[var(--sidebar-background)] md:w-[236px]">
          <div className="flex h-14 shrink-0 items-center border-b px-[18px]">
            <BrandMark />
          </div>
          <nav className="flex min-h-0 gap-0.5 overflow-auto p-3 md:flex-1 md:flex-col md:pt-4">
            {pages.map(({ path, label, icon: Icon }) => (
              <NavLink
                key={path}
                to={'/console/' + path}
                className={({ isActive }) =>
                  'flex h-[34px] shrink-0 items-center gap-2.5 rounded-lg px-3 text-[13.5px] font-medium transition-colors ' +
                  (isActive
                    ? 'shadow-[inset_3px_0_var(--brand-orange)] bg-[var(--accent-subtle-background)] font-semibold text-highlight'
                    : 'text-foreground hover:bg-[var(--sidebar-hover)]')
                }
              >
                <Icon className="size-[18px] shrink-0" />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden shrink-0 items-center gap-2.5 border-t p-3 md:flex">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-foreground">
              {user.email.charAt(0).toUpperCase()}
            </div>
            <span className="truncate font-semibold" title={user.email}>
              {user.email}
            </span>
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-4 border-b bg-header px-4 sm:px-6">
            <h1 className="min-w-0 flex-1 truncate text-base font-bold tracking-tight">
              {pages.find(({ path }) => pathname === `/console/${path}`)?.label}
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
