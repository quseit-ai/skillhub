import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { Session } from '@/components/shared';
import { ReviewPage } from './ReviewPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const first = { id: 1, name: '会议纪要', author_id: 2 };
const second = { id: 2, name: '财务报表', author_id: 2 };
const refetch = vi.fn();
const refreshQueue = vi.fn();
let items = [first, second];
let detail: { data?: object; error?: Error; isFetching?: boolean };
vi.mock('@/api', async (original) => ({
  ...(await original<typeof import('@/api')>()),
  useList: () => ({ data: items, refetch: refreshQueue }),
  useData: () => ({ ...detail, refetch }),
}));

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
  refreshQueue.mockReset();
  container = document.createElement('div');
  root = createRoot(container);
  items = [first, second];
  detail = {};
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  vi.unstubAllGlobals();
});

function render() {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <Session.Provider value={{ id: 3, role: 'reviewer', email: 'review@example.com' }}>
          <ReviewPage />
        </Session.Provider>
      </QueryClientProvider>
    );
  });
}

it('刷新后不自动切换到另一条待审核版本', () => {
  render();
  expect(container.querySelector('h2')?.textContent).toContain(first.name);
  items = [second];
  render();
  expect(container.textContent).toContain('已处理');
  expect(container.querySelector('h2')).toBeNull();
  act(() => container.querySelector('button')!.click());
  expect(container.querySelector('h2')?.textContent).toContain(second.name);
});

it('最后一项处理完成后显示空队列', () => {
  items = [first];
  render();
  items = [];
  render();
  expect(container.textContent).toContain('暂无待审核技能');
  expect(container.textContent).not.toContain('重新选择');
});

it('审核冲突后刷新队列，不自动审核下一项', async () => {
  detail = { data: { ...first, state: 'pending', files: [], history: [], skill_md: '说明' } };
  const post = vi
    .fn()
    .mockResolvedValue(Response.json({ detail: '版本已处理' }, { status: 409 }));
  vi.stubGlobal('fetch', post);
  refreshQueue.mockImplementation(async () => {
    items = [second];
  });
  render();
  const approve = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === '通过并发布'
  );
  await act(async () => {
    approve!.click();
    await vi.waitFor(() => expect(refreshQueue).toHaveBeenCalledOnce());
  });
  render();
  expect(post).toHaveBeenCalledOnce();
  expect(container.textContent).toContain('重新选择');
  expect(container.querySelector('h2')).toBeNull();
});

it('加载或失败时不可审核，重试成功后仅待审版本显示操作', () => {
  render();
  expect(container.textContent).not.toContain('通过并发布');
  detail = { error: new Error('详情请求失败') };
  render();
  expect(container.textContent).not.toContain('通过并发布');
  const retry = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === '重新加载详情'
  );
  act(() => retry!.click());
  expect(refetch).toHaveBeenCalledOnce();
  const data = { ...first, state: 'pending', files: [], history: [], skill_md: '说明' };
  detail = { data, isFetching: true };
  render();
  expect(container.textContent).not.toContain('通过并发布');
  detail = { data };
  render();
  expect(container.textContent).toContain('通过并发布');
  detail = { data: { ...data, state: 'published' } };
  render();
  expect(container.textContent).not.toContain('通过并发布');
  expect(container.textContent).not.toContain('驳回');
});
