import { useMutation } from '@tanstack/react-query';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { BrandMark, Alert } from '@/components/shared';
import { api } from '@/api';
export function LoginPage() {
  const { t } = useTranslation('public');

  const login = useMutation({
    mutationFn: async () => {
      await api('/auth/login', 'POST', { email, password });
    },
    onSuccess: () => location.replace('/console/skills'),
  });
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const canSubmit = email.trim() !== '' && password !== '';

  return (
    <div className="flex w-full max-w-[1100px] overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-elevated)]">
      <div className="hidden w-[46%] flex-col justify-between bg-muted p-12 text-foreground md:flex">
        <BrandMark size={36} className="[&_span]:text-foreground" />
        <div>
          <h1 className="text-[32px] font-extrabold leading-tight tracking-tight">
            {t('login.heroTitleLine1')}
            {t('login.heroTitleLine2') && (
              <>
                <br />
                {t('login.heroTitleLine2')}
              </>
            )}
          </h1>
          <p className="mt-5 max-w-[380px] text-base leading-relaxed text-foreground/80">
            {t('login.heroDesc')}
          </p>
          <ul className="mt-8 flex flex-col gap-3.5 text-sm text-foreground/90">
            {(['login.heroBullet1', 'login.heroBullet2', 'login.heroBullet3'] as const).map(
              (key) => (
                <li key={key} className="flex items-center gap-2.5">
                  <span className="size-1.5 rounded-full bg-foreground" />
                  {t(key)}
                </li>
              )
            )}
          </ul>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center p-8 sm:p-10">
        <div className="flex w-full max-w-[340px] flex-col gap-6">
          <div className="md:hidden">
            <BrandMark size={30} />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-foreground">{t('login.title')}</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">{t('login.subtitle')}</p>
          </div>

          <Alert error={login.error} />
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              login.mutate();
            }}
          >
            <Field
              label={t('login.emailLabel')}
              type="email"
              autoComplete="username"
              placeholder={t('login.emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Field
              label={t('login.passwordLabel')}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <Button size="lg" disabled={!canSubmit || login.isPending}>
              {t(login.isPending ? 'login.pending' : 'login.submit')}
            </Button>
            <div className="flex items-center justify-between text-[13px]">
              <Link className="font-semibold text-primary hover:underline" to="/register">
                {t('login.registerLink')}
              </Link>
              <Link className="text-primary hover:underline" to="/">
                返回技能库
              </Link>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
