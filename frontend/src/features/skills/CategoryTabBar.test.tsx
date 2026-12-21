import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  CategoryTabBar,
  CATEGORY_FILTER_ALL,
  CATEGORY_FILTER_UNCATEGORIZED,
} from './CategoryTabBar';
import { CATEGORY_KEY_RE, UNCATEGORIZED_CATEGORY_KEY } from './category';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATEGORIES = [
  { value: 'legal', label: '法务' },
  { value: 'finance', label: '财务' },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Partial<React.ComponentProps<typeof CategoryTabBar>> = {}) {
  const onChange = props.onChange ?? vi.fn();
  act(() => {
    root.render(
      <CategoryTabBar
        categories={CATEGORIES}
        value={CATEGORY_FILTER_ALL}
        allLabel="全部分类"
        ariaLabel="分类筛选"
        {...props}
        onChange={onChange}
      />
    );
  });
  return onChange;
}

function tabLabels(): string[] {
  return [...container.querySelectorAll('button')].map((b) => b.textContent ?? '');
}

function tabByLabel(label: string): HTMLButtonElement {
  const hit = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  if (!hit) throw new Error(`没有文案为「${label}」的标签`);
  return hit as HTMLButtonElement;
}

describe('CategoryTabBar', () => {
  it('「全部」在首位，其后按传入顺序平铺各分类', () => {
    render();
    expect(tabLabels()).toEqual(['全部分类', '法务', '财务']);
  });

  it('整组带 role=group + aria-label', () => {
    render();
    const group = container.querySelector('[role="group"]');
    expect(group?.getAttribute('aria-label')).toBe('分类筛选');
  });

  it('选中态体现在 aria-pressed 上', () => {
    render({ value: 'finance' });
    expect(tabByLabel('财务').getAttribute('aria-pressed')).toBe('true');
    expect(tabByLabel('法务').getAttribute('aria-pressed')).toBe('false');
    expect(tabByLabel('全部分类').getAttribute('aria-pressed')).toBe('false');
  });

  it('点分类标签回调该分类 key，点「全部」回调 ALL 哨兵', () => {
    const onChange = render({ value: CATEGORY_FILTER_ALL });
    act(() => tabByLabel('法务').click());
    expect(onChange).toHaveBeenCalledWith('legal');

    const onChange2 = render({ value: 'legal', onChange: vi.fn() });
    act(() => tabByLabel('全部分类').click());
    expect(onChange2).toHaveBeenCalledWith(CATEGORY_FILTER_ALL);
  });

  it('不传 uncategorizedLabel 时不渲染「未分类」标签', () => {
    render();
    expect(tabLabels()).toEqual(['全部分类', '法务', '财务']);
  });

  it('传了 uncategorizedLabel 则作为最后一个标签出现，并回调 UNCATEGORIZED 哨兵', () => {
    const onChange = render({ uncategorizedLabel: '未分类' });
    expect(tabLabels()).toEqual(['全部分类', '法务', '财务', '未分类']);

    act(() => tabByLabel('未分类').click());
    expect(onChange).toHaveBeenCalledWith(CATEGORY_FILTER_UNCATEGORIZED);
  });

  it('uncategorizedLabel 传 null 等同不传（调用方按 hasUncategorized 直接给 null）', () => {
    render({ uncategorizedLabel: null });
    expect(tabLabels()).toEqual(['全部分类', '法务', '财务']);
  });

  it('分类表为空时仍渲染「全部」（匿名页首屏分类还没到手的情形）', () => {
    render({ categories: [] });
    expect(tabLabels()).toEqual(['全部分类']);
  });

  it('分类筛选保留值与分类键的约束一致', () => {
    expect(CATEGORY_KEY_RE.test(CATEGORY_FILTER_ALL)).toBe(false);
    expect(CATEGORY_KEY_RE.test(CATEGORY_FILTER_UNCATEGORIZED)).toBe(true);
    expect(CATEGORY_FILTER_UNCATEGORIZED).toBe(UNCATEGORIZED_CATEGORY_KEY);
  });

  it('value 落在所有标签之外时无任何标签选中（分类被删后选中值悬空的既有行为）', () => {
    render({ value: 'deleted_key', uncategorizedLabel: '未分类' });
    const pressed = [...container.querySelectorAll('button')].map((b) =>
      b.getAttribute('aria-pressed')
    );
    expect(pressed).toEqual(['false', 'false', 'false', 'false']);
  });

  it('组件 import graph 只允许 @/lib/utils 与 ./categoryKeys', () => {
    const testPath = expect.getState().testPath!;
    const src = readFileSync(join(dirname(testPath), 'CategoryTabBar.tsx'), 'utf8');
    const specifiers = [...src.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
      (m) => m[1]
    );
    expect(specifiers).toEqual(['@/lib/utils', './categoryKeys']);
  });

  it('categoryKeys.ts 自身零 import（白名单放行它的前提）', () => {
    const testPath = expect.getState().testPath!;
    const src = readFileSync(join(dirname(testPath), 'categoryKeys.ts'), 'utf8');
    const specifiers = [...src.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
      (m) => m[1]
    );
    expect(specifiers).toEqual([]);
  });
});
