import { cn } from '@/lib/utils';
import { CATEGORY_FILTER_ALL, CATEGORY_FILTER_UNCATEGORIZED } from './categoryKeys';

export { CATEGORY_FILTER_ALL, CATEGORY_FILTER_UNCATEGORIZED };

export interface CategoryTabItem {
  value: string;
  label: string;
}

export function CategoryTabBar({
  categories,
  value,
  onChange,
  allLabel,
  uncategorizedLabel,
  ariaLabel,
  className,
}: {
  categories: CategoryTabItem[];

  value: string;
  onChange: (value: string) => void;

  allLabel: string;

  uncategorizedLabel?: string | null;

  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('flex flex-wrap items-center gap-2', className)}
    >
      <CategoryTab
        active={value === CATEGORY_FILTER_ALL}
        onClick={() => onChange(CATEGORY_FILTER_ALL)}
        label={allLabel}
      />
      {categories.map((c) => (
        <CategoryTab
          key={c.value}
          active={value === c.value}
          onClick={() => onChange(c.value)}
          label={c.label}
        />
      ))}
      {uncategorizedLabel != null && (
        <CategoryTab
          active={value === CATEGORY_FILTER_UNCATEGORIZED}
          onClick={() => onChange(CATEGORY_FILTER_UNCATEGORIZED)}
          label={uncategorizedLabel}
        />
      )}
    </div>
  );
}

function CategoryTab({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={label}
      className={cn(
        'category-filter h-8 border max-w-[12rem] truncate rounded-full px-3.5 text-[13px] font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
      )}
    >
      {label}
    </button>
  );
}
