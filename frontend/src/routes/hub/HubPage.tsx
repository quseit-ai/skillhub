import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { LayoutGrid, Loader2, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError, usePublicHub, type PublicHubSkillOut } from '@/api';
import { BrandMark } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { CategoryGlyph, useCategoryResolver } from '@/features/skills/category';
import {
  CategoryTabBar,
  CATEGORY_FILTER_ALL,
  CATEGORY_FILTER_UNCATEGORIZED,
} from '@/features/skills/CategoryTabBar';
import {
  itemPluginType,
  matchesKindFilter,
  type KindFilter,
} from '@/features/skills/pluginType';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { SkillCategoryItem } from '@/api';

export function HubPage() {
  const { t } = useTranslation(['hub', 'common']);

  const query = usePublicHub();
  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState<string>(CATEGORY_FILTER_ALL);
  const [kindFilter, setKindFilter] = React.useState<KindFilter>('all');
  const [selectedSlug, setSelectedSlug] = React.useState<string | null>(null);

  const items = query.data?.items ?? [];

  const categories: SkillCategoryItem[] = query.data?.categories ?? [];
  const { meta: categoryMeta } = useCategoryResolver(categories);

  const selected = items.find((s) => s.slug === selectedSlug) ?? null;
  const filtered = items.filter((s) => {
    const q = search.trim().toLowerCase();
    const hitSearch =
      !q || s.name.toLowerCase().includes(q) || (s.description ?? '').toLowerCase().includes(q);
    const hitCategory =
      category === CATEGORY_FILTER_ALL ||
      (category === CATEGORY_FILTER_UNCATEGORIZED
        ? categoryMeta(s.category).unknown
        : s.category === category);
    return hitSearch && hitCategory && matchesKindFilter(s, kindFilter);
  });

  const nonEmptyCategories = categories.filter((c) => items.some((s) => s.category === c.key));
  const hasUncategorized = items.some((s) => categoryMeta(s.category).unknown);

  const orgName = query.data?.name;

  const loadErrorText =
    query.error instanceof ApiError && query.error.status === 429
      ? t('loadFailedRateLimited')
      : t('loadFailed');

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b bg-header">
        <div className="mx-auto flex h-14 w-full max-w-[1180px] items-center justify-between gap-4 px-4 sm:px-6">
          <BrandMark size={28} />

          <Button asChild variant="outline" size="sm">
            <Link to="/login">{t('signIn')}</Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <header className="mb-6">
          <h1 className="text-[26px] font-extrabold tracking-tight text-foreground">
            {orgName && orgName !== 'SkillHub'
              ? t('title', { org: orgName })
              : t('titleFallback')}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('subtitle')}</p>
        </header>

        {items.length > 0 && (
          <>
            <div className="mb-3 flex flex-col gap-2 sm:flex-row">
              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchLabel')}
                  className="h-9 w-full rounded-lg border bg-field pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
              <div className="w-full sm:w-40">
                <Select
                  aria-label={t('typeFilterLabel')}
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value as KindFilter)}
                >
                  <option value="all">{t('allTypes')}</option>
                  <option value="skill">{t('typeSkill')}</option>
                  <option value="dsh">{t('typeDsh')}</option>
                  <option value="qbuilder">{t('typeQbuilder')}</option>
                </Select>
              </div>
            </div>

            <CategoryTabBar
              className="mb-[18px]"
              ariaLabel={t('categoryFilterLabel')}
              categories={nonEmptyCategories.map((c) => ({
                value: c.key,
                label: categoryMeta(c.key).label,
              }))}
              value={category}
              onChange={setCategory}
              allLabel={t('allCategories')}
              uncategorizedLabel={
                hasUncategorized ? t('category.uncategorized', { ns: 'common' }) : null
              }
            />
          </>
        )}

        {query.isError && items.length > 0 && (
          <div className="mb-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
            {loadErrorText}
          </div>
        )}

        {query.isLoading ? (
          <StateBlock>
            <Loader2 className="size-4 animate-spin" /> {t('loading')}
          </StateBlock>
        ) : query.isError && items.length === 0 ? (
          <StateBlock tone="error">{loadErrorText}</StateBlock>
        ) : items.length === 0 ? (
          <EmptyHub />
        ) : filtered.length === 0 ? (
          <StateBlock>{t('noMatch')}</StateBlock>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((s) => (
              <SkillCard
                key={s.slug}
                skill={s}
                categories={categories}
                onOpen={() => setSelectedSlug(s.slug)}
              />
            ))}
          </div>
        )}
      </main>

      <SkillDrawer
        skill={selected}
        categories={categories}
        onClose={() => setSelectedSlug(null)}
      />
    </div>
  );
}

function SkillCard({
  skill,
  categories,
  onOpen,
}: {
  skill: PublicHubSkillOut;
  categories: SkillCategoryItem[];
  onOpen: () => void;
}) {
  const { t } = useTranslation(['hub', 'common']);
  const { meta } = useCategoryResolver(categories);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-0 [overflow-wrap:anywhere] flex-col gap-2.5 rounded-xl border bg-card p-[18px] text-left transition-shadow hover:shadow-elevated"
    >
      <div className="flex items-start justify-between gap-2">
        <CategoryGlyph category={skill.category} categories={categories} />

        <div className="flex items-center gap-1.5">
          {itemPluginType(skill) && <TypeBadge skill={skill} />}
          <VersionBadge version={skill.version} />
        </div>
      </div>
      <div className="text-[15px] font-bold text-foreground">{skill.name}</div>
      <p className="line-clamp-2 min-h-[42px] flex-1 text-[13px] leading-relaxed text-muted-foreground">
        {skill.description || t('noDescription')}
      </p>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">
          <span className="rounded-full bg-[var(--accent-subtle-background)] px-2 py-0.5 text-[var(--accent-content)]">
            {meta(skill.category).label}
          </span>{' '}
          · {t('updatedAt', { date: formatDate(skill.updated_at) })}
        </span>
        <span className="shrink-0 font-semibold text-highlight">
          {t('actions.viewDetail', { ns: 'common' })}
        </span>
      </div>
    </button>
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

function EmptyHub() {
  const { t } = useTranslation('hub');
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-card px-6 py-20 text-center">
      <div className="flex size-14 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <LayoutGrid className="size-7" />
      </div>
      <div>
        <div className="text-base font-bold text-foreground">{t('emptyTitle')}</div>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
          {t('emptyDesc')}
        </p>
      </div>
    </div>
  );
}

function SkillDrawer({
  skill,
  categories,
  onClose,
}: {
  skill: PublicHubSkillOut | null;
  categories: SkillCategoryItem[];
  onClose: () => void;
}) {
  const { t } = useTranslation('common');
  return (
    <DialogPrimitive.Root open={skill !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[rgba(26,22,16,0.28)] backdrop-saturate-50 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col border-l bg-card shadow-elevated focus:outline-none">
          {skill && <DrawerBody skill={skill} categories={categories} />}
          <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:outline-none">
            <X className="size-4" />
            <span className="sr-only">{t('actions.close')}</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function DrawerBody({
  skill,
  categories,
}: {
  skill: PublicHubSkillOut;
  categories: SkillCategoryItem[];
}) {
  const { t } = useTranslation(['hub', 'common']);
  const meta = useCategoryResolver(categories).meta(skill.category);
  return (
    <div className="flex min-h-0 flex-1 flex-col [overflow-wrap:anywhere]">
      <div className="flex max-h-[40%] shrink-0 items-start gap-3 overflow-y-auto border-b p-6 pr-12">
        <CategoryGlyph category={skill.category} size={44} categories={categories} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <DialogPrimitive.Title className="text-lg font-extrabold text-foreground">
              {skill.name}
            </DialogPrimitive.Title>
            <VersionBadge version={skill.version} />
          </div>
          <DialogPrimitive.Description className="mt-1 text-[13px] text-muted-foreground">
            {itemPluginType(skill) && (
              <>
                <TypeBadge skill={skill} /> ·{' '}
              </>
            )}
            {meta.label} · {t('updatedAt', { date: formatDate(skill.updated_at) })}
          </DialogPrimitive.Description>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {skill.description || t('noDescription')}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 border-t pt-4">
          <Meta label={t('categoryLabel')}>{meta.label}</Meta>
          <Meta label={t('versionLabel')}>
            <span className="font-mono">{skill.version}</span>
          </Meta>
          <Meta label={t('updatedLabel')}>{formatDate(skill.updated_at)}</Meta>
        </div>
      </div>
    </div>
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
      className={cn(
        'flex items-center justify-center gap-2 rounded-xl border border-dashed py-20 text-sm',
        tone === 'error' ? 'text-destructive' : 'text-muted-foreground'
      )}
    >
      {children}
    </div>
  );
}
