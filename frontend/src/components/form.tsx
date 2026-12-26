import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Input, type InputProps } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { checkPassword, passwordStrength } from '@/lib/password';
import { cn } from '@/lib/utils';

interface FieldProps extends InputProps {
  label: React.ReactNode;

  error?: string | null;

  description?: string;
}

export const Field = React.forwardRef<HTMLInputElement, FieldProps>(
  ({ label, error, description, id, className, ...props }, ref) => {
    const autoId = React.useId();
    const fieldId = id ?? autoId;
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fieldId}>{label}</Label>
        <Input
          id={fieldId}
          ref={ref}
          aria-invalid={error ? true : undefined}
          className={className}
          {...props}
        />
        {error ? (
          <p className="text-xs text-destructive">{error}</p>
        ) : description ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
    );
  }
);
Field.displayName = 'Field';

const STRENGTH_COLORS = [
  'bg-input',
  'bg-destructive',
  'bg-[var(--notice-background)]',
  'bg-[var(--notice-background)]',
  'bg-[var(--positive-background)]',
];

export function PasswordField({
  label,
  value,
  error,
  showMeter = true,
  ...props
}: Omit<FieldProps, 'description' | 'label'> & {
  value: string;
  showMeter?: boolean;
  label?: string;
}) {
  const { t } = useTranslation();
  const strength = passwordStrength(value);
  const c = checkPassword(value);
  const pristine = value === '';
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={label ?? t('password.label')}
        type="password"
        value={value}
        error={error}
        description={error ? undefined : t('password.hint')}
        autoComplete="new-password"
        {...props}
      />
      {showMeter && (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            {[1, 2, 3, 4].map((seg) => (
              <div
                key={seg}
                className={cn(
                  'h-1 flex-1 rounded-full transition-colors',
                  seg <= strength ? STRENGTH_COLORS[strength] : 'bg-input'
                )}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
            <Requirement ok={c.hasLength} pristine={pristine}>
              {t('password.req.length')}
            </Requirement>
            <Requirement ok={c.hasLower && c.hasUpper} pristine={pristine}>
              {t('password.req.case')}
            </Requirement>
            <Requirement ok={c.hasDigit} pristine={pristine}>
              {t('password.req.digit')}
            </Requirement>
            <Requirement ok={c.hasSymbol} pristine={pristine}>
              {t('password.req.symbol')}
            </Requirement>
          </div>
        </div>
      )}
    </div>
  );
}

function Requirement({
  ok,
  pristine,
  children,
}: {
  ok: boolean;
  pristine?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        ok
          ? 'text-[var(--positive-background)]'
          : pristine
            ? 'text-muted-foreground'
            : 'font-semibold text-[var(--notice-background)]'
      )}
    >
      {ok ? '✓ ' : '· '}
      {children}
    </span>
  );
}
