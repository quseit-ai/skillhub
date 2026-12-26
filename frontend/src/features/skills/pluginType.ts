import type { PluginType, SkillKind } from '@/api';

export type KindFilter = 'all' | 'skill' | 'dsh' | 'qbuilder';

interface TypedItem {
  kind?: SkillKind;
  plugin_type?: PluginType | null;
}

export function itemKind(item: TypedItem): SkillKind {
  return item.kind === 'PLUGIN' ? 'PLUGIN' : 'SKILL';
}

export function itemPluginType(item: TypedItem): PluginType | null {
  if (itemKind(item) !== 'PLUGIN') return null;
  return item.plugin_type === 'QBUILDER' ? 'QBUILDER' : 'DSH';
}

export function matchesKindFilter(item: TypedItem, filter: KindFilter): boolean {
  const pluginType = itemPluginType(item);
  if (filter === 'all') return true;
  if (filter === 'skill') return pluginType === null;
  if (filter === 'dsh') return pluginType === 'DSH';
  return pluginType === 'QBUILDER';
}

export function typeLabelKey(item: TypedItem): string {
  const pluginType = itemPluginType(item);
  if (pluginType === 'DSH') return 'library.typeDsh';
  if (pluginType === 'QBUILDER') return 'library.typeQbuilder';
  return 'library.typeSkill';
}
