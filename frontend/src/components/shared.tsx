import { Link } from 'react-router-dom';
import { createContext, useContext } from 'react';
import type { User } from '@/api';
import { cn } from '@/lib/utils';

export const Session = createContext<User | null>(null);
export function useUser() {
  const user = useContext(Session);
  if (!user) throw new Error('登录已失效');
  return user;
}
export function BrandMark({
  size = 30,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Link to="/" className={cn('inline-flex items-center gap-2 text-lg font-bold', className)}>
      <img width={size} height={size} src="/favicon.svg" alt="" />
      SkillHub
    </Link>
  );
}
export function Alert({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="rounded-md bg-danger-bg p-3 text-destructive">
      {error.message}
    </p>
  ) : null;
}
