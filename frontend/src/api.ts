import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

export type Role = 'admin' | 'reviewer' | 'member';
export type SkillKind = 'SKILL' | 'PLUGIN';
export type PluginType = 'DSH' | 'QBUILDER';
export interface User {
  id: number;
  email: string;
  role: Role;
}
export interface Member extends User {
  active: number;
  approved: number;
}
export interface SkillCategoryItem {
  key: string;
  label?: string | null;
}
export interface PublicHubSkillOut {
  slug: string;
  name: string;
  description: string;
  category: string;
  version: string;
  updated_at: string;
  kind?: SkillKind;
  plugin_type?: PluginType | null;
}
export interface CategorySettings {
  skill_categories: SkillCategoryItem[];
  plugin_categories: SkillCategoryItem[];
}
interface Hub extends CategorySettings {
  name: string;
  categories: SkillCategoryItem[];
  items: PublicHubSkillOut[];
  show_skills?: boolean;
  show_plugins?: boolean;
}
export interface PublicHubSkillDetail extends PublicHubSkillOut {
  content_available: boolean;
  skill_md?: string;
  sha256?: string;
  files?: { path: string; size: number }[];
}
export interface Version extends PublicHubSkillOut {
  id: number;
  author: string;
  author_id: number;
  state: 'pending' | 'published' | 'archived' | 'rejected' | 'withdrawn';
  note?: string;
}
export interface Detail extends Version {
  skill_md: string;
  sha256: string;
  files: { path: string; size: number }[];
  history: { id: number; version: string }[];
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const file = body instanceof File;
  const response = await fetch('/api/v1' + path, {
    method,
    headers: {
      'X-SkillHub': '1',
      'Content-Type': file ? 'application/zip' : 'application/json',
    },
    body: file ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (
      response.status === 401 &&
      location.pathname.startsWith('/console/') &&
      path !== '/auth/password'
    )
      location.replace('/login');
    throw new ApiError(
      response.status,
      typeof data?.detail === 'string' ? data.detail : '请求失败，请检查输入后重试'
    );
  }
  return response.json();
}
export const useData = <T>(path: string) =>
  useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
export const useList = (path: string) => useData<Version[]>(path);
export const usePublicHub = () => useData<Hub>('/hub/public');
export const usePublicSkill = (slug: string) =>
  useData<PublicHubSkillDetail>(`/hub/public/${encodeURIComponent(slug)}`);
export const useCategories = () => useData<CategorySettings>('/categories');
export function useAction<T = void>(action: (input: T) => Promise<unknown>, message: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async () => {
      await client.invalidateQueries();
      toast.success(message);
    },
  });
}
