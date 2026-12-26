import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, useData } from '@/api';
import { Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface CategoryItem {
  key: string;
  label: string;
}

interface HubVisibility {
  show_skills: boolean;
  show_plugins: boolean;
  skill_categories: CategoryItem[];
  plugin_categories: CategoryItem[];
}

function CategoryEditor({
  title,
  description,
  items,
  onChange,
}: {
  title: string;
  description: string;
  items: CategoryItem[];
  onChange: (items: CategoryItem[]) => void;
}) {
  const update = (index: number, patch: Partial<CategoryItem>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  return (
    <section className="grid gap-3 rounded-lg border p-4">
      <div>
        <div className="text-sm font-medium">{title}</div>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">暂无类别，提交时仅可使用未分类。</p>
      ) : (
        <div className="grid gap-2">
          {items.map((item, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                aria-label={`${title}标识`}
                placeholder="标识，如 legal"
                value={item.key}
                onChange={(e) => update(index, { key: e.target.value })}
              />
              <Input
                aria-label={`${title}显示名称`}
                placeholder="显示名称，如 法务"
                value={item.label}
                onChange={(e) => update(index, { label: e.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`删除${title}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...items, { key: '', label: '' }])}
        >
          <Plus />
          添加类别
        </Button>
      </div>
    </section>
  );
}

export function VisibilitySettingsPage() {
  const { data, error } = useData<HubVisibility>('/settings/hub');
  const client = useQueryClient();
  const [showSkills, setShowSkills] = useState(true);
  const [showPlugins, setShowPlugins] = useState(true);
  const [skillCategories, setSkillCategories] = useState<CategoryItem[]>([]);
  const [pluginCategories, setPluginCategories] = useState<CategoryItem[]>([]);

  useEffect(() => {
    if (!data) return;
    setShowSkills(data.show_skills);
    setShowPlugins(data.show_plugins);
    setSkillCategories(data.skill_categories);
    setPluginCategories(data.plugin_categories);
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      api('/settings/hub', 'PUT', {
        show_skills: showSkills,
        show_plugins: showPlugins,
        skill_categories: skillCategories,
        plugin_categories: pluginCategories,
      }),
    onSuccess: async () => {
      await client.invalidateQueries();
      toast.success('展示设置已保存');
    },
  });

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <div>
        <CardTitle>展示设置</CardTitle>
        <p className="mt-1 text-xs text-muted-foreground">
          控制首页是否对外展示本机构已发布的技能和插件，并分别管理技能与插件的分类。
        </p>
      </div>
      <Alert error={error || save.error} />
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label className="flex items-start gap-3 rounded-lg border p-4">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={showSkills}
            onChange={(e) => setShowSkills(e.target.checked)}
          />
          <span>
            <span className="block text-sm font-medium">对外展示技能</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              关闭后，首页不展示任何已发布的技能。
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-lg border p-4">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={showPlugins}
            onChange={(e) => setShowPlugins(e.target.checked)}
          />
          <span>
            <span className="block text-sm font-medium">对外展示插件</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              关闭后，首页不展示任何已发布的 DSH 插件或 QBuilder 扩展。
            </span>
          </span>
        </label>
        <CategoryEditor
          title="技能类别"
          description="用于技能提交、筛选和首页展示。标识仅支持小写字母、数字和下划线，且不能使用 uncategorized。"
          items={skillCategories}
          onChange={setSkillCategories}
        />
        <CategoryEditor
          title="插件类别"
          description="用于插件提交、筛选和首页展示。标识仅支持小写字母、数字和下划线，且不能使用 uncategorized。"
          items={pluginCategories}
          onChange={setPluginCategories}
        />
        <div>
          <Button size="lg" disabled={save.isPending}>
            {save.isPending ? '保存中…' : '保存设置'}
          </Button>
        </div>
      </form>
    </div>
  );
}
