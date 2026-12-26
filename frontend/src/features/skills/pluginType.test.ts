import { expect, it } from 'vitest';
import { itemKind, itemPluginType, matchesKindFilter, typeLabelKey } from './pluginType';

it('识别技能与插件类型', () => {
  expect(itemKind({})).toBe('SKILL');
  expect(itemPluginType({ kind: 'SKILL', plugin_type: null })).toBeNull();
  expect(itemPluginType({ kind: 'PLUGIN', plugin_type: null })).toBe('DSH');
  expect(itemPluginType({ kind: 'PLUGIN', plugin_type: 'DSH' })).toBe('DSH');
  expect(itemPluginType({ kind: 'PLUGIN', plugin_type: 'QBUILDER' })).toBe('QBUILDER');
});

it('按类型筛选并生成标签键', () => {
  const skill = { kind: 'SKILL' as const, plugin_type: null };
  const dsh = { kind: 'PLUGIN' as const, plugin_type: 'DSH' as const };
  const qb = { kind: 'PLUGIN' as const, plugin_type: 'QBUILDER' as const };
  expect(matchesKindFilter(skill, 'all')).toBe(true);
  expect(matchesKindFilter(skill, 'skill')).toBe(true);
  expect(matchesKindFilter(dsh, 'skill')).toBe(false);
  expect(matchesKindFilter(dsh, 'dsh')).toBe(true);
  expect(matchesKindFilter(qb, 'qbuilder')).toBe(true);
  expect(matchesKindFilter(qb, 'dsh')).toBe(false);
  expect(typeLabelKey(skill)).toBe('library.typeSkill');
  expect(typeLabelKey(dsh)).toBe('library.typeDsh');
  expect(typeLabelKey(qb)).toBe('library.typeQbuilder');
});
