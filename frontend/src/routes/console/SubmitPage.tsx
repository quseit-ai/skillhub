import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileArchive, UploadCloud } from 'lucide-react';
import { Card, CardBody, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/form';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/shared';
import { useCategoryResolver } from '@/features/skills/category';
import { cn } from '@/lib/utils';
import { api, useAction, useCategories } from '@/api';
const MAX_ZIP_BYTES = 50 * 1024 * 1024;
type SubmitKind = 'skill' | 'plugin';

function allowedExtension(name: string, kind: SubmitKind) {
  const lower = name.toLowerCase();
  if (kind === 'plugin')
    return lower.endsWith('.zip') || lower.endsWith('.tgz') || lower.endsWith('.tar.gz');
  return lower.endsWith('.zip');
}

function ZipPicker({
  file,
  onPick,
  error,
  disabled,
  kind,
}: {
  file: File | null;
  onPick: (f: File | null) => void;
  error?: string | null;
  disabled?: boolean;
  kind: SubmitKind;
}) {
  const { t } = useTranslation(['skills', 'common']);
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <Label>
        {t(kind === 'plugin' ? 'submit.packageLabelPlugin' : 'submit.packageLabel')}{' '}
        <span className="text-destructive">*</span>
      </Label>
      <input
        ref={inputRef}
        type="file"
        accept={
          kind === 'plugin'
            ? '.zip,.tgz,.tar.gz,application/zip,application/gzip'
            : '.zip,application/zip'
        }
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          e.target.value = '';
          onPick(picked);
        }}
      />
      {file ? (
        <div
          className={cn(
            'flex items-center gap-3 rounded-md border bg-card px-3 py-2.5',
            error && 'border-destructive'
          )}
        >
          <FileArchive className="size-5 shrink-0 text-[var(--accent-background)]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-foreground">{file.name}</div>
            <div className="text-[11px] text-muted-foreground">
              {(file.size / 1024).toFixed(1)} KB
            </div>
          </div>
          {!disabled && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onPick(null)}>
              {t('actions.reselect', { ns: 'common' })}
            </Button>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-input bg-muted/40 px-4 py-8 text-sm text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
            error && 'border-destructive'
          )}
        >
          <UploadCloud className="size-6" />
          {t(
            kind === 'plugin' ? 'submit.packagePickerHintPlugin' : 'submit.packagePickerHint',
            {
              max: MAX_ZIP_BYTES / (1024 * 1024),
            }
          )}
        </button>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function SubmitPage() {
  const [file, pick] = React.useState<File | null>(null);
  const [slug, setSlug] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [params, setParams] = useSearchParams();
  const kind: SubmitKind = params.get('kind') === 'plugin' ? 'plugin' : 'skill';
  const categoryQuery = useCategories();
  const pluginCategories = categoryQuery.data?.plugin_categories ?? [];
  const categories =
    kind === 'plugin' ? pluginCategories : (categoryQuery.data?.skill_categories ?? []);
  const defaultPluginCategory = pluginCategories.some((c) => c.key === 'other')
    ? 'other'
    : (pluginCategories[0]?.key ?? '');
  const effectiveCategory = kind === 'plugin' && !category ? defaultPluginCategory : category;
  const { meta } = useCategoryResolver(categories);
  const { t } = useTranslation('skills');
  const navigate = useNavigate();
  const upload = useAction(async () => {
    await api(
      '/skills/' +
        slug +
        '/versions?category=' +
        encodeURIComponent(effectiveCategory) +
        '&kind=' +
        kind,
      'POST',
      file
    );
    navigate('/console/submissions');
  }, '已提交审核');
  const maxNotice = `${MAX_ZIP_BYTES / (1024 * 1024)} MiB`;
  const fileError = file
    ? file.size > MAX_ZIP_BYTES
      ? t('submit.errFileTooLarge', { max: MAX_ZIP_BYTES / (1024 * 1024) })
      : file.name.includes('.') && !allowedExtension(file.name, kind)
        ? t(kind === 'plugin' ? 'submit.errFileNotZipOrTgz' : 'submit.errFileNotZip')
        : null
    : null;
  const switchKind = (next: SubmitKind) => {
    if (next === kind) return;
    setParams(next === 'plugin' ? { kind: 'plugin' } : {}, { replace: true });
    setCategory('');
    pick(null);
  };
  return (
    <Card className="mx-auto max-w-2xl">
      <CardBody>
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            upload.mutate();
          }}
        >
          <CardTitle>{kind === 'plugin' ? t('submit.pluginTitle') : '提交技能'}</CardTitle>
          <div className="flex w-fit gap-1 rounded-lg border bg-muted/40 p-1 text-sm">
            {(['skill', 'plugin'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                className={cn(
                  'rounded-md px-3 py-1.5 transition-colors',
                  kind === value
                    ? 'bg-card font-semibold text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
                onClick={() => switchKind(value)}
              >
                {value === 'plugin' ? t('library.submitPlugin') : '提交技能'}
              </button>
            ))}
          </div>
          <p className="text-muted-foreground">
            {kind === 'plugin'
              ? t('submit.pluginSubtitle')
              : '从 SKILL.md 自动读取名称、描述和版本号。更新技能时，请沿用原标识并更换版本号。'}
          </p>
          <Field
            label={kind === 'plugin' ? t('submit.slugLabelPlugin') : '技能标识'}
            required
            value={slug}
            pattern="[a-z0-9][a-z0-9_.\-]{0,63}"
            onChange={(e) => setSlug(e.target.value)}
            placeholder={
              kind === 'plugin' ? '例如 dsh-greet 或 auto-list' : '例如 meeting-notes'
            }
            description={
              kind === 'plugin'
                ? '使用小写字母、数字、点、下划线或短横线，以字母或数字开头。更新插件时，请沿用原标识并更换版本号。'
                : '使用小写字母、数字、下划线或短横线，以字母或数字开头。'
            }
          />
          <label className="grid gap-2">
            分类
            <Select value={effectiveCategory} onChange={(e) => setCategory(e.target.value)}>
              {kind !== 'plugin' && <option value="">沿用包内分类</option>}
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {meta(c.key).label}
                </option>
              ))}
            </Select>
          </label>
          <ZipPicker
            file={file}
            onPick={pick}
            disabled={upload.isPending}
            error={fileError}
            kind={kind}
          />
          <p className="text-xs text-muted-foreground">
            {kind === 'plugin'
              ? '支持 DSH 插件包（package.json 声明 dsh.bundle 或 plugin.json）与 QBuilder 扩展包（extension.json 或运行时 manifest.json），服务端会自动识别类型并统一转为 ZIP 存储。'
              : `包大小上限 ${maxNotice}。`}
          </p>
          <Alert error={upload.error} />
          <Button disabled={!file || !!fileError || upload.isPending}>
            {upload.isPending ? '正在上传…' : '提交审核'}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
