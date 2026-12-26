import { useMutation } from '@tanstack/react-query';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api, useData } from '@/api';
import { Field, PasswordField } from '@/components/form';
import { Alert, BrandMark } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { confirmProblem, missingPolicyItems, passwordMeetsPolicy } from '@/lib/password';

export function RegisterPage() {
  const { t } = useTranslation('public');
  const { t: tc } = useTranslation();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');

  const register = useMutation({
    mutationFn: () => api('/auth/register', 'POST', { email: email.trim(), password }),
  });
  const mailConfig = useData<{ email_enabled: boolean }>('/auth/register-config');
  const emailEnabled = mailConfig.data?.email_enabled === true;
  const policyMeets = passwordMeetsPolicy(password);
  const canSubmit = email.trim() !== '' && policyMeets && confirm !== '' && !register.isPending;
  const problem = confirmProblem(password, confirm);
  const confirmError =
    problem === 'whitespace'
      ? t('register.whitespaceMismatch')
      : problem === 'mismatch'
        ? t('register.passwordMismatch')
        : null;
  const missing = password === '' ? [] : missingPolicyItems(password);
  const missingText = missing
    .map((key) => tc(`password.gate.item.${key}`))
    .join(tc('password.gate.sep'));

  if (register.isSuccess) {
    return (
      <Card className="w-full max-w-[420px] p-8">
        <div className="flex flex-col gap-5">
          <BrandMark />
          <div>
            <h2 className="text-2xl font-extrabold text-foreground">
              {t('register.pendingTitle')}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">{t('register.pendingBody')}</p>
          </div>
          <p className="rounded-md bg-info-bg p-3 text-sm text-info-text">
            {emailEnabled
              ? t('register.pendingMailEnabled', { email: email.trim() })
              : t('register.pendingMailDisabled')}
          </p>
          <Link
            className="text-center text-[13px] font-semibold text-primary hover:underline"
            to="/login"
          >
            {t('register.backToLogin')}
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-[420px] p-8">
      <div className="flex flex-col gap-6">
        <BrandMark />
        <div>
          <h2 className="text-2xl font-extrabold text-foreground">{t('register.title')}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">{t('register.subtitle')}</p>
        </div>

        {mailConfig.data && (
          <p className="rounded-md bg-info-bg p-3 text-xs text-info-text">
            {emailEnabled ? t('register.mailEnabledHint') : t('register.mailDisabledHint')}
          </p>
        )}

        <Alert error={register.error} />
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!policyMeets || confirmError) return;
            register.mutate();
          }}
        >
          <Field
            label={t('register.emailLabel')}
            type="email"
            autoComplete="email"
            placeholder={t('register.emailPlaceholder')}
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordField
            label={t('register.passwordLabel')}
            minLength={10}
            maxLength={128}
            placeholder={t('register.passwordPlaceholder')}
            value={password}
            required
            onChange={(e) => setPassword(e.target.value)}
          />
          <Field
            label={t('register.confirmLabel')}
            type="password"
            autoComplete="new-password"
            value={confirm}
            error={confirmError}
            required
            onChange={(e) => setConfirm(e.target.value)}
          />

          {missing.length > 0 && (
            <p className="text-xs text-[var(--notice-background)]">
              {tc('password.gate.missing', { items: missingText })}
            </p>
          )}
          <Button size="lg" disabled={!canSubmit}>
            {t(register.isPending ? 'register.pending' : 'register.submit')}
          </Button>
          <Link
            className="text-center text-[13px] font-semibold text-primary hover:underline"
            to="/login"
          >
            {t('register.hasAccountLink')}
          </Link>
        </form>
      </div>
    </Card>
  );
}
