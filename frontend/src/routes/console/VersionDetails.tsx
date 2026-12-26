import type { ReactNode } from 'react';
import { api, useData, useAction, type Detail } from '@/api';
import { useUser, Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useTranslation } from 'react-i18next';
import { SkillDoc } from '@/features/skills/SkillDoc';
import { itemPluginType, typeLabelKey } from '@/features/skills/pluginType';
import { Download } from 'lucide-react';

function DownloadLink({ id, version }: { id: number; version: string }) {
  return (
    <Button
      variant="outline"
      className="h-auto min-h-8 max-w-full whitespace-normal py-1.5"
      asChild
    >
      <a href={'/api/v1/versions/' + id + '/download'}>
        <Download />
        下载 v{version}
      </a>
    </Button>
  );
}
export function VersionDetails({
  id,
  children: reviewActions,
}: {
  id: number;
  children?: ReactNode;
}) {
  const { data, error, refetch, isFetching } = useData<Detail>('/versions/' + id);
  const user = useUser();
  const withdraw = useAction(
    (slug: string) => api('/skills/' + slug + '/withdraw', 'POST'),
    '技能已下架'
  );
  if (error)
    return (
      <div className="grid justify-items-start gap-3">
        <Alert error={error} />
        <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>
          重新加载详情
        </Button>
      </div>
    );
  if (!data) return <p>加载中…</p>;
  if (reviewActions && data.state !== 'pending')
    return <p>所选版本已处理，请重新选择待审核技能。</p>;
  return (
    <div className="grid min-w-0 gap-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-3">
        <DownloadLink id={id} version={data.version} />
        <span className="text-muted-foreground">
          {data.slug} · {data.author}
        </span>
        {itemPluginType(data) && <TypeBadge item={data} />}
        {user.role === 'admin' && data.state === 'published' && (
          <Button
            variant="destructive"
            disabled={withdraw.isPending}
            onClick={() => {
              if (confirm('下架后，成员将无法从技能库下载此技能及历史版本。确认下架？'))
                withdraw.mutate(data.slug);
            }}
          >
            下架
          </Button>
        )}
      </div>
      <Alert error={withdraw.error} />
      <SkillDoc content={data.skill_md} />
      <details>
        <summary className="cursor-pointer font-semibold">
          包文件清单 · {data.files.length} 个文件
        </summary>
        <p className="my-2 font-mono text-xs">SHA-256 {data.sha256}</p>
        {data.files.map((f) => (
          <div key={f.path} className="flex justify-between gap-3 border-t py-2">
            <span>{f.path}</span>
            <span className="shrink-0">{f.size} B</span>
          </div>
        ))}
      </details>
      {data.history.some((v) => v.id !== id) && (
        <div className="flex flex-wrap items-center gap-2">
          其他已发布版本{' '}
          {data.history
            .filter((v) => v.id !== id)
            .map((v) => (
              <DownloadLink key={v.id} {...v} />
            ))}
        </div>
      )}
      {!isFetching && reviewActions}
    </div>
  );
}

function TypeBadge({ item }: { item: Pick<Detail, 'kind' | 'plugin_type'> }) {
  const { t } = useTranslation('skills');
  return (
    <span className="rounded-full bg-[var(--purple-subtle-background)] px-2 py-0.5 text-[11px] font-semibold text-[var(--purple-content)]">
      {t(typeLabelKey(item))}
    </span>
  );
}
