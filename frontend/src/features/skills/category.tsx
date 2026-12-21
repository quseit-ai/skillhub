import { useTranslation } from 'react-i18next';
import type { SkillCategoryItem } from '@/api';

import { UNCATEGORIZED_CATEGORY_KEY } from './categoryKeys';

export { UNCATEGORIZED_CATEGORY_KEY };

export const BUILTIN_CATEGORY_KEYS = [
  'legal',
  'finance',
  'education',
  'office',
  'general',
] as const;

export type BuiltinCategoryKey = (typeof BUILTIN_CATEGORY_KEYS)[number];

export const CATEGORY_KEY_RE = /^[a-z0-9_]{1,32}$/;

function isBuiltin(key: string): key is BuiltinCategoryKey {
  return (BUILTIN_CATEGORY_KEYS as readonly string[]).includes(key);
}

const BUILTIN_LABEL_KEY: Record<BuiltinCategoryKey, string> = {
  legal: 'category.legal',
  finance: 'category.finance',
  education: 'category.education',
  office: 'category.office',
  general: 'category.general',
};

const BUILTIN_GLYPH_KEY: Record<BuiltinCategoryKey, string> = {
  legal: 'categoryGlyph.legal',
  finance: 'categoryGlyph.finance',
  education: 'categoryGlyph.education',
  office: 'categoryGlyph.office',
  general: 'categoryGlyph.general',
};

const PALETTE: { bg: string; fg: string }[] = [
  { bg: 'var(--red-subtle-background)', fg: 'var(--red-content)' },
  { bg: 'var(--green-subtle-background)', fg: 'var(--green-content)' },
  { bg: 'var(--blue-subtle-background)', fg: 'var(--blue-1000)' },
  { bg: 'var(--purple-subtle-background)', fg: 'var(--purple-content)' },
  { bg: 'var(--orange-subtle-background)', fg: 'var(--notice-background)' },
];

const NEUTRAL = { bg: 'var(--gray-subtle-background)', fg: 'var(--gray-700)' };

const BUILTIN_COLOR: Record<BuiltinCategoryKey, { bg: string; fg: string }> = {
  legal: PALETTE[0],
  finance: PALETTE[1],
  education: PALETTE[2],
  office: PALETTE[3],
  general: NEUTRAL,
};

function paletteIndex(key: string): number {
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % PALETTE.length;
}

export interface CategoryMeta {
  key: string;
  label: string;

  glyph: string;
  bg: string;
  fg: string;

  unknown: boolean;
}

function unknownMeta(key: string, t: (k: string) => string): CategoryMeta {
  return {
    key,
    label: t('category.uncategorized'),
    glyph: t('categoryGlyph.uncategorized'),
    ...NEUTRAL,
    unknown: true,
  };
}

export function resolveCategoryMeta(
  key: string | null | undefined,
  categories: SkillCategoryItem[],
  t: (k: string) => string
): CategoryMeta {
  if (key === UNCATEGORIZED_CATEGORY_KEY) return unknownMeta(key, t);
  const hit = key ? categories.find((c) => c.key === key) : undefined;
  if (!hit) {
    return unknownMeta(key ?? '', t);
  }
  const trimmed = (hit.label ?? '').trim();
  if (!trimmed && isBuiltin(hit.key)) {
    return {
      key: hit.key,
      label: t(BUILTIN_LABEL_KEY[hit.key]),
      glyph: t(BUILTIN_GLYPH_KEY[hit.key]),
      ...BUILTIN_COLOR[hit.key],
      unknown: false,
    };
  }
  const label = trimmed || hit.key;
  return {
    key: hit.key,
    label,
    glyph: Array.from(label)[0] ?? '?',
    ...(isBuiltin(hit.key) ? BUILTIN_COLOR[hit.key] : PALETTE[paletteIndex(hit.key)]),
    unknown: false,
  };
}

export function useCategoryResolver(
  table: SkillCategoryItem[] = BUILTIN_CATEGORY_KEYS.map((key) => ({ key }))
) {
  const { t } = useTranslation('common');
  return {
    categories: table,
    meta: (key: string | null | undefined) => resolveCategoryMeta(key, table, t),
  };
}

export function CategoryGlyph({
  category,
  size = 38,
  categories,
}: {
  category?: string | null;
  size?: number;

  categories?: SkillCategoryItem[];
}) {
  const { meta } = useCategoryResolver(categories);
  const resolved = meta(category);
  return (
    <div
      className="flex shrink-0 items-center justify-center font-extrabold"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        fontSize: Math.round(size * 0.42),
        background: resolved.bg,
        color: resolved.fg,
      }}
    >
      {resolved.glyph}
    </div>
  );
}
