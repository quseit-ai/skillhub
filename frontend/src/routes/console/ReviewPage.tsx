import { useEffect, useState } from 'react';
import { api, ApiError, useAction, useList, type Version } from '@/api';
import { useUser, Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate } from '@/lib/format';
import { itemPluginType } from '@/features/skills/pluginType';
import { VersionDetails } from './VersionDetails';

const states = {
  pending: '待审核',
  rejected: '已驳回',
  published: '已发布',
  archived: '历史版本',
  withdrawn: '已下架',
};

export function MySubmissions() {
  const [expanded, setExpanded] = useState<number>();
  const { data, error } = useList('/skills/mine');
  return (
    <Card className="divide-y">
      <h1 className="p-4 text-sm font-bold">我的提交</h1>
      <Alert error={error} />
      {!data?.length && !error && (
        <p className="p-5 text-muted-foreground">{data ? '暂无提交记录' : '正在加载…'}</p>
      )}
      {data?.map((v) => (
        <details
          className="p-4"
          key={v.id}
          open={expanded === v.id}
          onToggle={(e) => {
            if (e.currentTarget.open) setExpanded(v.id);
            else if (expanded === v.id) setExpanded(undefined);
          }}
        >
          <summary className="cursor-pointer">
            <span className="font-semibold">
              {v.name} · v{v.version}
            </span>{' '}
            <PluginBadge item={v} />{' '}
            <span className="ml-2 text-muted-foreground">
              {v.slug} · {formatDate(v.updated_at)}
            </span>
            <span className="float-right text-highlight">{states[v.state]}</span>
          </summary>
          <div className="mt-4">
            {v.note && <p className="mb-4 rounded-md bg-muted p-3">审核意见 · {v.note}</p>}
            {expanded === v.id && <VersionDetails id={v.id} />}
          </div>
        </details>
      ))}
    </Card>
  );
}

export function ReviewPage() {
  const { data: items, error, refetch } = useList('/skills/review');
  const [id, select] = useState<number>();
  const firstId = items?.[0]?.id;
  useEffect(() => {
    if (id === undefined && firstId !== undefined) select(firstId);
  }, [id, firstId]);
  const selected = items?.find((v) => v.id === id);
  return (
    <div className="mx-auto grid max-w-[1280px] gap-4 md:grid-cols-[minmax(200px,320px)_minmax(0,1fr)]">
      <Card className="overflow-hidden">
        <div className="border-b px-[18px] py-3.5 text-sm font-bold">
          待审核 <span className="text-highlight">{items?.length}</span>
        </div>
        <Alert error={error} />
        {items?.map((v) => (
          <button
            key={v.id}
            onClick={() => select(v.id)}
            className={
              'block w-full border-b border-l-[3px] px-[18px] py-3.5 text-left last:border-b-0 ' +
              (selected?.id === v.id
                ? 'border-l-[var(--brand-orange)] bg-[var(--accent-subtle-background)]'
                : 'border-l-transparent hover:bg-muted/50')
            }
          >
            <div className="truncate text-sm font-semibold">
              {v.name} · v{v.version} <PluginBadge item={v} />
            </div>
            <div className="mt-1 truncate text-xs text-muted-foreground">
              {v.author} · {formatDate(v.updated_at)}
            </div>
          </button>
        ))}
      </Card>
      <Card className="min-w-0 p-6">
        {selected ? (
          <ReviewDetail key={selected.id} item={selected} refreshQueue={refetch} />
        ) : (
          <p className="text-muted-foreground">
            {items?.length === 0
              ? '暂无待审核技能或插件'
              : id !== undefined
                ? '所选版本已处理，请重新选择待审核技能。'
                : '请选择待审核技能'}
          </p>
        )}
      </Card>
    </div>
  );
}

function ReviewDetail({
  item,
  refreshQueue,
}: {
  item: Version;
  refreshQueue: () => Promise<unknown>;
}) {
  const user = useUser();
  const [note, setNote] = useState('');
  const decide = useAction(async (action: 'approve' | 'reject') => {
    try {
      await api('/versions/' + item.id + '/review', 'POST', { action, note });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await refreshQueue();
      throw error;
    }
  }, '审核结果已保存');
  return (
    <div className="grid gap-4 [overflow-wrap:anywhere]">
      <h2 className="text-lg font-bold">
        {item.name} · v{item.version} <PluginBadge item={item} />
      </h2>
      <p className="text-muted-foreground">{item.description}</p>
      <VersionDetails id={item.id}>
        {item.author_id === user.id ? (
          <p className="text-warn-text">你提交的版本须由其他审核员或管理员审核。</p>
        ) : (
          <>
            <textarea
              className="min-h-24 rounded-md border bg-field p-3"
              aria-label="审核意见"
              placeholder="审核意见（驳回时必填）"
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Alert error={decide.error} />
            <div className="flex gap-3">
              <Button disabled={decide.isPending} onClick={() => decide.mutate('approve')}>
                通过并发布
              </Button>
              <Button
                variant="destructive"
                disabled={!note.trim() || decide.isPending}
                onClick={() => decide.mutate('reject')}
              >
                驳回
              </Button>
            </div>
          </>
        )}
      </VersionDetails>
    </div>
  );
}

function PluginBadge({ item }: { item: Pick<Version, 'kind' | 'plugin_type'> }) {
  const pluginType = itemPluginType(item);
  if (!pluginType) return null;
  return (
    <span className="rounded-full bg-[var(--purple-subtle-background)] px-2 py-0.5 align-middle text-[11px] font-semibold text-[var(--purple-content)]">
      {pluginType === 'QBUILDER' ? 'QBuilder 扩展' : 'DSH 插件'}
    </span>
  );
}
