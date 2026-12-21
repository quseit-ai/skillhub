import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FileArchive, UploadCloud } from 'lucide-react';
import { Card, CardBody, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/form';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/shared';
import { useCategoryResolver } from '@/features/skills/category';
import { cn } from '@/lib/utils';
import { api, useAction } from '@/api';
const MAX_ZIP_BYTES = 50 * 1024 * 1024;
function ZipPicker({
  file,
  onPick,
  error,
  disabled,
}: {
  file: File | null;
  onPick: (f: File | null) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const { t } = useTranslation(['skills', 'common']);
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <Label>
        {t('submit.packageLabel')} <span className="text-destructive">*</span>
      </Label>
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip"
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
          {t('submit.packagePickerHint', {
            max: MAX_ZIP_BYTES / (1024 * 1024),
          })}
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
  const { categories, meta } = useCategoryResolver();
  const navigate = useNavigate();
  const upload = useAction(async () => {
    await api('/skills/' + slug + '/versions?category=' + category, 'POST', file);
    navigate('/console/submissions');
  }, '已提交审核');
  const invalid = file && file.size > MAX_ZIP_BYTES ? '文件不能超过 50 MiB' : null;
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
          <CardTitle>提交技能</CardTitle>
          <p className="text-muted-foreground">
            从 SKILL.md 自动读取名称、描述和版本号。更新技能时，请沿用原标识并更换版本号。
          </p>
          <Field
            label="技能标识"
            required
            value={slug}
            pattern="[a-z0-9][a-z0-9_\-]{0,63}"
            onChange={(e) => setSlug(e.target.value)}
            placeholder="例如 meeting-notes"
            description="使用小写字母、数字、下划线或短横线，以字母或数字开头。"
          />
          <label className="grid gap-2">
            分类
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">沿用包内分类</option>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {meta(c.key).label}
                </option>
              ))}
            </Select>
          </label>
          <ZipPicker file={file} onPick={pick} disabled={upload.isPending} error={invalid} />
          <Alert error={upload.error} />
          <Button disabled={!file || !!invalid || upload.isPending}>
            {upload.isPending ? '正在上传…' : '提交审核'}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
