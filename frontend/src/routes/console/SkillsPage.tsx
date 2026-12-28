import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Eye, List, LayoutGrid, Loader2, Pencil, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Alert, useUser } from '@/components/shared';
import {
  api,
  useAction,
  useCategories,
  useList,
  type SkillCategoryItem,
  type Version,
} from '@/api';
import { cn } from '@/lib/utils';
import { CategoryGlyph, useCategoryResolver } from '@/features/skills/category';
import {
  CategoryTabBar,
  CATEGORY_FILTER_ALL,
  CATEGORY_FILTER_UNCATEGORIZED,
} from '@/features/skills/CategoryTabBar';
import { itemKind, itemPluginType, typeLabelKey } from '@/features/skills/pluginType';
import { VersionDetails } from './VersionDetails';
export function SkillsPage() {
  const { t } = useTranslation(['skills', 'common']);
  const query = useList('/skills/library');

  const [search, setSearch] = React.useState('');

  const [category, setCategory] = React.useState<string>(CATEGORY_FILTER_ALL);
  const [kindTab, setKindTab] = React.useState<'skill' | 'plugin'>('skill');
  const user = useUser();
  const categoryQuery = useCategories();
  const skillCategories = categoryQuery.data?.skill_categories ?? [];
  const pluginCategories = categoryQuery.data?.plugin_categories ?? [];
  const categories = kindTab === 'plugin' ? pluginCategories : skillCategories;
  const { meta: categoryMeta } = useCategoryResolver(categories);
  const [view, setView] = React.useState<'grid' | 'list'>('grid');
  const [selectedId, setSelectedId] = React.useState<number | null>(null);

  const items = query.data ?? [];
  const selected = items.find((s) => s.id === selectedId) ?? null;
  const selectedCategories =
    selected && itemKind(selected) === 'PLUGIN' ? pluginCategories : skillCategories;
  const tabItems = items.filter((s) =>
    kindTab === 'plugin' ? itemKind(s) === 'PLUGIN' : itemKind(s) === 'SKILL'
  );
  const filtered = tabItems.filter((s) => {
    const q = search.trim().toLowerCase();
    const hitSearch =
      !q ||
      s.name.toLowerCase().includes(q) ||
      (s.description ?? '').toLowerCase().includes(q) ||
      s.slug.includes(q);
    const hitCategory =
      category === CATEGORY_FILTER_ALL ||
      (category === CATEGORY_FILTER_UNCATEGORIZED
        ? categoryMeta(s.category).unknown
        : s.category === category);
    return hitSearch && hitCategory;
  });
  const hasUncategorized = tabItems.some((s) => categoryMeta(s.category).unknown);

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="mb-[18px] flex flex-wrap items-center gap-4">
        <div>
          <div className="text-[15px] font-bold text-foreground">{t('library.title')}</div>
          <div className="mt-0.5 text-[12.5px] text-muted-foreground">
            {t('library.subtitle')}
          </div>
        </div>
        <div className="flex-1" />
        <div className="w-full sm:w-64 sm:shrink-0">
          <Input
            type="search"
            aria-label={t('library.searchPlaceholder')}
            placeholder={t('library.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex overflow-hidden rounded-lg border bg-card">
            <ViewToggle
              active={view === 'grid'}
              onClick={() => setView('grid')}
              label={t('library.viewGrid')}
            >
              <LayoutGrid className="size-[18px]" />
            </ViewToggle>
            <ViewToggle
              active={view === 'list'}
              onClick={() => setView('list')}
              label={t('library.viewList')}
            >
              <List className="size-[18px]" />
            </ViewToggle>
          </div>

          <Button asChild variant="outline">
            <Link to="/console/submit?kind=plugin">{t('library.submitPlugin')}</Link>
          </Button>
          <Button asChild>
            <Link to="/console/submit">提交技能</Link>
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('library.kindTabsLabel')}
        className="mb-4 flex w-full items-center gap-6 border-b"
      >
        {(['skill', 'plugin'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={kindTab === value}
            onClick={() => {
              setKindTab(value);
              setCategory(CATEGORY_FILTER_ALL);
              setSelectedId(null);
            }}
            className={cn(
              'pb-2.5 text-sm transition-colors',
              kindTab === value
                ? 'font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {value === 'plugin' ? t('library.typePlugin') : t('library.typeSkill')}
          </button>
        ))}
      </div>

      <CategoryTabBar
        className="mb-[18px]"
        ariaLabel={t('library.categoryFilterLabel')}
        categories={categories.map((c) => ({
          value: c.key,
          label: categoryMeta(c.key).label,
        }))}
        value={category}
        onChange={setCategory}
        allLabel={t('library.allCategories')}
        uncategorizedLabel={
          hasUncategorized ? t('category.uncategorized', { ns: 'common' }) : null
        }
      />

      {query.isLoading ? (
        <StateBlock>
          <Loader2 className="size-4 animate-spin" /> {t('library.loading')}
        </StateBlock>
      ) : query.isError ? (
        <StateBlock tone="error">{t('library.loadFailed')}</StateBlock>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-card px-6 py-20 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <LayoutGrid className="size-7" />
          </div>
          <div>
            <div className="text-base font-bold">暂无已发布技能</div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              提交技能包，审核通过后即可在技能库使用。
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to="/console/submit">
                <Upload className="size-4" />
                提交技能
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/console/submit?kind=plugin">{t('library.submitPlugin')}</Link>
            </Button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <StateBlock>{t('library.noMatch')}</StateBlock>
      ) : (
        <div
          className={
            view === 'grid'
              ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'divide-y rounded-xl border bg-card'
          }
        >
          {filtered.map((s) => (
            <button
              className={cn(
                'flex min-w-0 gap-3 text-left [overflow-wrap:anywhere]',
                view === 'grid'
                  ? 'flex-col gap-2.5 rounded-xl border bg-card p-[18px] transition-shadow hover:shadow-elevated'
                  : 'w-full items-center px-5 py-3 hover:bg-muted'
              )}
              key={s.id}
              onClick={() => setSelectedId(s.id)}
            >
              <div
                className={cn(
                  view === 'grid' ? 'flex items-start justify-between gap-2' : 'shrink-0'
                )}
              >
                <CategoryGlyph
                  category={s.category}
                  size={view === 'grid' ? 38 : 34}
                  categories={categories}
                />
                <div className="flex items-center gap-1.5">
                  {itemPluginType(s) && <TypeBadge item={s} />}
                  {view === 'grid' && (
                    <span className="min-w-0 rounded-md bg-[var(--gray-subtle-background)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--gray-700)]">
                      v{s.version}
                    </span>
                  )}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-bold">
                  {s.name} {view === 'list' && itemPluginType(s) && <TypeBadge item={s} />}{' '}
                  {view === 'list' && (
                    <span className="text-xs font-normal text-muted-foreground">
                      v{s.version}
                    </span>
                  )}
                </div>
                <p
                  className={cn(
                    'mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground',
                    view === 'grid' && 'min-h-[42px]'
                  )}
                >
                  {s.description || '暂无描述'}
                </p>
              </div>
              <div
                className={cn(
                  'flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground',
                  view === 'list' ? 'max-w-[40%]' : 'w-full'
                )}
              >
                <span className="min-w-0 truncate">
                  <span className="rounded-full bg-[var(--accent-subtle-background)] px-2 py-1 text-highlight">
                    {categoryMeta(s.category).label}
                  </span>{' '}
                  · {s.author}
                </span>
                <span className="shrink-0 font-semibold text-highlight">查看详情</span>
              </div>
            </button>
          ))}
        </div>
      )}
      <Dialog.Root
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col border-l bg-card shadow-elevated focus:outline-none">
            <Dialog.Close
              aria-label="关闭"
              className="absolute right-4 top-4 z-10 rounded-md p-1 text-muted-foreground opacity-70 hover:opacity-100"
            >
              <X size={18} />
            </Dialog.Close>
            {selected && (
              <>
                <div className="flex max-h-[40%] shrink-0 items-start gap-3 overflow-y-auto border-b p-6 pr-12">
                  <CategoryGlyph
                    category={selected.category}
                    size={44}
                    categories={selectedCategories}
                  />
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <Dialog.Title className="text-lg font-extrabold">
                      {selected.name}
                    </Dialog.Title>
                    <Dialog.Description className="mt-1 text-[13px] text-muted-foreground">
                      {itemPluginType(selected) && (
                        <>
                          <TypeBadge item={selected} /> ·{' '}
                        </>
                      )}
                      {categoryMeta(selected.category).label} · v{selected.version}
                    </Dialog.Description>
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to={`/${itemKind(selected) === 'PLUGIN' ? 'plugins' : 'skills'}/${encodeURIComponent(selected.slug)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Eye />
                        预览
                      </Link>
                    </Button>
                    {user.role === 'admin' && (
                      <AdminCategoryEditor
                        key={selected.id}
                        item={selected}
                        categories={selectedCategories}
                      />
                    )}
                  </div>
                  <p className="break-words text-[13px] leading-relaxed text-muted-foreground">
                    {selected.description}
                  </p>
                  <VersionDetails id={selected.id} />
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
function AdminCategoryEditor({
  item,
  categories,
}: {
  item: Version;
  categories: SkillCategoryItem[];
}) {
  const { t } = useTranslation('skills');
  const { meta } = useCategoryResolver(categories);
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState(item.category);
  const update = useAction(
    (category: string) => api('/versions/' + item.id + '/category', 'PATCH', { category }),
    t('library.categoryUpdated')
  );
  React.useEffect(() => {
    setValue(item.category);
  }, [item.category]);
  if (!editing) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
        <Pencil />
        编辑栏目
      </Button>
    );
  }
  const hasCurrent = categories.some((c) => c.key === item.category);
  return (
    <form
      className="grid w-full gap-2 rounded-lg border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await update.mutateAsync(value);
        setEditing(false);
      }}
    >
      <label className="grid gap-1">
        <span className="text-xs font-medium">栏目</span>
        <Select value={value} onChange={(e) => setValue(e.target.value)}>
          {!hasCurrent && item.category !== 'uncategorized' && (
            <option value={item.category}>{meta(item.category).label}</option>
          )}
          {categories.map((c) => (
            <option key={c.key} value={c.key}>
              {meta(c.key).label}
            </option>
          ))}
          <option value="uncategorized">未分类</option>
        </Select>
      </label>
      <Alert error={update.error} />
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={update.isPending}>
          {update.isPending ? '保存中…' : '保存'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setValue(item.category);
            setEditing(false);
          }}
        >
          取消
        </Button>
      </div>
    </form>
  );
}

function ViewToggle({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'flex size-9 items-center justify-center transition-colors',
        active
          ? 'bg-[var(--accent-subtle-background)] text-highlight'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {children}
    </button>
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

function TypeBadge({ item }: { item: Pick<Version, 'kind' | 'plugin_type'> }) {
  const { t } = useTranslation('skills');
  return (
    <span className="rounded-full bg-[var(--purple-subtle-background)] px-2 py-0.5 text-[11px] font-semibold text-[var(--purple-content)]">
      {t(typeLabelKey(item))}
    </span>
  );
}
