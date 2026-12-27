import { ArrowLeft, FileText, Loader2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ApiError,
  useCategories,
  usePublicSkill,
  type PublicHubSkillDetail,
  type PublicHubSkillOut,
} from '@/api';
import { BrandMark } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { CategoryGlyph, useCategoryResolver } from '@/features/skills/category';
import { SkillDoc } from '@/features/skills/SkillDoc';
import { itemKind, itemPluginType } from '@/features/skills/pluginType';
import { formatDate } from '@/lib/format';

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SkillDetailPage() {
  const { slug = '' } = useParams();
  const { t } = useTranslation(['hub', 'common']);
  const query = usePublicSkill(slug);
  const categoryQuery = useCategories();
  const detail = query.data;
  const categories =
    detail && itemKind(detail) === 'PLUGIN'
      ? (categoryQuery.data?.plugin_categories ?? [])
      : (categoryQuery.data?.skill_categories ?? []);
  const { meta } = useCategoryResolver(categories);

  const notFound = query.error instanceof ApiError && query.error.status === 404;
  const errorText = notFound ? t('detailNotFound') : t('detailFailed');

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b bg-header">
        <div className="mx-auto flex h-14 w-full max-w-[1180px] items-center justify-between gap-4 px-4 sm:px-6">
          <BrandMark size={28} />
          <Button asChild variant="outline" size="sm">
            <Link to={detail?.content_available ? '/console/skills' : '/login'}>
              {detail?.content_available ? t('enterConsole') : t('signIn')}
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t('backToHub')}
        </Link>

        {query.isLoading ? (
          <StateBlock>
            <Loader2 className="size-4 animate-spin" /> {t('detailLoading')}
          </StateBlock>
        ) : query.isError || !detail ? (
          <StateBlock tone="error">{errorText}</StateBlock>
        ) : (
          <DetailContent detail={detail} categories={categories} meta={meta} />
        )}
      </main>
    </div>
  );
}

function DetailContent({
  detail,
  categories,
  meta,
}: {
  detail: PublicHubSkillDetail;
  categories: { key: string; label?: string | null }[];
  meta: (key: string | null | undefined) => { label: string };
}) {
  const { t } = useTranslation(['hub', 'common']);
  const files = detail.files ?? [];
  return (
    <>
      <header className="mt-5 flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-start">
        <CategoryGlyph category={detail.category} size={56} categories={categories} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[26px] font-extrabold tracking-tight text-foreground [overflow-wrap:anywhere]">
              {detail.name}
            </h1>
            <VersionBadge version={detail.version} />
            {itemPluginType(detail) && <TypeBadge skill={detail} />}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {detail.description || t('noDescription')}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3">
            <Meta label={t('categoryLabel')}>{meta(detail.category).label}</Meta>
            <Meta label={t('versionLabel')}>
              <span className="font-mono">{detail.version}</span>
            </Meta>
            <Meta label={t('updatedLabel')}>{formatDate(detail.updated_at)}</Meta>
          </div>
        </div>
      </header>

      <div
        className={
          detail.content_available
            ? 'mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]'
            : 'mt-6'
        }
      >
        {detail.content_available ? (
          <section className="min-w-0 rounded-xl border bg-card p-5 sm:p-6">
            <h2 className="mb-4 text-sm font-bold text-foreground">
              {t('detailSectionTitle')}
            </h2>
            <SkillDoc content={detail.skill_md ?? ''} />
          </section>
        ) : (
          <section className="rounded-xl border border-dashed bg-card p-6 text-center sm:p-10">
            <h2 className="text-sm font-bold text-foreground">{t('detailLockedTitle')}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{t('detailLockedDesc')}</p>
            <Button asChild size="sm" className="mt-4">
              <Link to="/login">{t('signIn')}</Link>
            </Button>
          </section>
        )}
        {detail.content_available && (
          <aside className="h-fit rounded-xl border bg-card p-5">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
              <FileText className="size-4" />
              {t('filesTitle')}
            </h2>
            {files.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">{t('filesEmpty')}</p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {files.map((file) => (
                  <li
                    key={file.path}
                    className="flex items-start justify-between gap-2 text-xs text-muted-foreground"
                  >
                    <span className="min-w-0 break-all font-mono">{file.path}</span>
                    <span className="shrink-0 tabular-nums">{formatSize(file.size)}</span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}
      </div>
    </>
  );
}

function TypeBadge({ skill }: { skill: PublicHubSkillOut }) {
  const { t } = useTranslation('hub');
  const pluginType = itemPluginType(skill);
  const key = pluginType === 'QBUILDER' ? 'typeQbuilder' : 'typeDsh';
  return (
    <span className="rounded-full bg-[var(--purple-subtle-background)] px-2 py-0.5 text-[11px] font-semibold text-[var(--purple-content)]">
      {t(key)}
    </span>
  );
}

function VersionBadge({ version }: { version: string }) {
  return (
    <span className="rounded-md bg-[var(--gray-subtle-background)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--gray-700)]">
      v{version}
    </span>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-semibold text-foreground">{children}</div>
    </div>
  );
}

function StateBlock({
  children,
  tone = 'muted',
}: {
  children: React.ReactNode;
  tone?: 'muted' | 'error';
}) {
  return (
    <div
      className={
        'mt-6 flex items-center justify-center gap-2 rounded-xl border border-dashed py-20 text-sm ' +
        (tone === 'error' ? 'text-destructive' : 'text-muted-foreground')
      }
    >
      {children}
    </div>
  );
}
