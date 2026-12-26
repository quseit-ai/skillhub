import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, useAction, useData, type Member } from '@/api';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Alert } from '@/components/shared';

function RoleOptions() {
  return (
    <>
      <option value="member">成员</option>
      <option value="reviewer">技能审核员</option>
    </>
  );
}

export function Members() {
  const { data, error } = useData<Member[]>('/members');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('member');
  const add = useAction(async () => {
    await api('/members', 'POST', { email, password, role });
    setEmail('');
    setPassword('');
  }, '成员已创建');
  const update = useAction(
    (m: Member) =>
      api('/members/' + m.id, 'PATCH', {
        active: Boolean(m.active),
        role: m.role,
        approved: Boolean(m.approved),
      }),
    '成员已更新'
  );
  const approve = useAction(
    (m: Member) =>
      api('/members/' + m.id, 'PATCH', { active: true, role: m.role, approved: true }),
    '已通过注册申请'
  );
  const reject = useAction((m: Member) => api('/members/' + m.id, 'DELETE'), '已拒绝注册申请');
  const pending = data?.filter((m) => !m.approved) ?? [];
  const members = data?.filter((m) => m.approved) ?? [];
  return (
    <div className="grid gap-5">
      {pending.length > 0 && (
        <Card className="divide-y">
          <CardTitle className="p-4">待审批申请</CardTitle>
          <Alert error={approve.error || reject.error} />
          {pending.map((m) => (
            <div className="flex flex-wrap items-center gap-4 p-4" key={m.id}>
              <span className="min-w-0 flex-1 truncate">{m.email}</span>
              <span className="text-xs text-warn-text">待审核</span>
              <Button disabled={approve.isPending} onClick={() => approve.mutate(m)}>
                通过
              </Button>
              <Button
                variant="destructive"
                disabled={reject.isPending}
                onClick={() => reject.mutate(m)}
              >
                拒绝
              </Button>
            </div>
          ))}
        </Card>
      )}
      <Card className="grid gap-4 p-5">
        <CardTitle>添加成员</CardTitle>
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field
            label="邮箱"
            type="email"
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            label="初始密码"
            required
            autoComplete="new-password"
            type="password"
            minLength={12}
            maxLength={128}
            placeholder="至少 12 个字符"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <label className="grid gap-1">
            角色
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <RoleOptions />
            </Select>
          </label>
          <Button size="lg" disabled={add.isPending}>
            创建账号
          </Button>
        </form>
        <Alert error={add.error} />
      </Card>
      <Card className="divide-y">
        <CardTitle className="p-4">成员管理</CardTitle>
        <Alert error={error || update.error} />
        {members.map((m) => (
          <div className="flex flex-wrap items-center gap-4 p-4" key={m.id}>
            <span className="min-w-0 flex-1 truncate">{m.email}</span>
            {m.role === 'admin' ? (
              '管理员'
            ) : (
              <>
                <div className="w-36">
                  <Select
                    aria-label={m.email + ' 角色'}
                    disabled={update.isPending}
                    value={m.role}
                    onChange={(e) =>
                      update.mutate({ ...m, role: e.target.value as Member['role'] })
                    }
                  >
                    <RoleOptions />
                  </Select>
                </div>
                <Button
                  variant={m.active ? 'destructive' : 'outline'}
                  disabled={update.isPending}
                  onClick={() => update.mutate({ ...m, active: m.active ? 0 : 1 })}
                >
                  {m.active ? '停用' : '启用'}
                </Button>
              </>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}

export function Account() {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const change = useMutation({
    mutationFn: async () => {
      await api('/auth/password', 'POST', { current, password });
    },
    onSuccess: () => location.replace('/login'),
  });
  return (
    <Card className="mx-auto max-w-md p-5">
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate();
        }}
      >
        <CardTitle>修改密码</CardTitle>
        <Field
          label="当前密码"
          required
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          label="新密码"
          required
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          placeholder="至少 12 个字符"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Alert error={change.error} />
        <Button disabled={change.isPending}>保存并重新登录</Button>
      </form>
    </Card>
  );
}
