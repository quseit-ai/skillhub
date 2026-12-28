import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, useData } from '@/api';
import { Field } from '@/components/form';
import { Alert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';

interface EmailSettings {
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'ssl' | 'starttls' | 'none';
  username: string;
  password_set: boolean;
  sender: string;
  notify_email: string;
}

interface HubVisibility {
  show_skills: boolean;
  show_plugins: boolean;
}

export function EmailSettingsPage() {
  const { data, error } = useData<EmailSettings>('/settings/email');
  const { data: hub, error: hubError } = useData<HubVisibility>('/settings/hub');
  const client = useQueryClient();
  const [showSkills, setShowSkills] = useState(true);
  const [showPlugins, setShowPlugins] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('465');
  const [encryption, setEncryption] = useState<EmailSettings['encryption']>('ssl');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sender, setSender] = useState('');
  const [notifyEmail, setNotifyEmail] = useState('');

  useEffect(() => {
    if (!hub) return;
    setShowSkills(hub.show_skills);
    setShowPlugins(hub.show_plugins);
  }, [hub]);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setHost(data.host);
    setPort(String(data.port));
    setEncryption(data.encryption);
    setUsername(data.username);
    setSender(data.sender);
    setNotifyEmail(data.notify_email);
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      api('/settings/email', 'PUT', {
        enabled,
        host,
        port: Number(port),
        encryption,
        username,
        password: password || null,
        sender,
        notify_email: notifyEmail,
      }),
    onSuccess: async () => {
      setPassword('');
      await client.invalidateQueries({ queryKey: ['/settings/email'] });
      toast.success('系统设置已保存');
    },
  });
  const saveVisibility = useMutation({
    mutationFn: () =>
      api('/settings/hub', 'PUT', {
        show_skills: showSkills,
        show_plugins: showPlugins,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['/settings/hub'] });
      toast.success('对外展示设置已保存');
    },
  });
  const test = useMutation({
    mutationFn: () => api('/settings/email/test', 'POST'),
    onSuccess: () => toast.success('测试邮件已发送，请检查管理员邮箱'),
  });

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4">
      <Card className="grid gap-4 p-5">
        <CardTitle>技能商店 API</CardTitle>
        <Field
          label="技能商店 API 地址"
          value={window.location.origin}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
          description="用于填写提交技能/插件时所需的 QUSEIT 技能商店 API 地址。"
        />
      </Card>
      <Card className="grid gap-4 p-5">
        <div>
          <CardTitle>对外展示</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            控制首页是否对外展示本机构已发布的技能和插件。
          </p>
        </div>
        <Alert error={hubError || saveVisibility.error} />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveVisibility.mutate();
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
          <div>
            <Button size="lg" disabled={saveVisibility.isPending}>
              {saveVisibility.isPending ? '保存中…' : '保存设置'}
            </Button>
          </div>
        </form>
      </Card>
      <Card className="grid gap-4 p-5">
        <div>
          <CardTitle>邮件服务</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            开启后，注册申请、审核结果等环节会向用户发送邮件通知；关闭时相关页面会提示未开启邮件通知。
          </p>
        </div>
        <Alert error={error || save.error || test.error} />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label className="flex items-center gap-2 text-[13px] font-medium">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            启用邮件服务
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="SMTP 服务器"
              placeholder="smtp.exmail.qq.com"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
            <Field
              label="端口"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">加密方式</span>
              <Select
                value={encryption}
                onChange={(e) => setEncryption(e.target.value as EmailSettings['encryption'])}
              >
                <option value="ssl">SSL/TLS（常用 465）</option>
                <option value="starttls">STARTTLS（常用 587）</option>
                <option value="none">不加密</option>
              </Select>
            </label>
            <Field
              label="SMTP 用户名"
              placeholder="noreply@example.com"
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <Field
            label="SMTP 密码"
            type="password"
            autoComplete="new-password"
            placeholder={
              data?.password_set ? '已设置，留空保持不变' : '邮箱客户端专用密码或授权码'
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Field
            label="发件人邮箱"
            type="email"
            placeholder="留空默认使用 SMTP 用户名"
            value={sender}
            onChange={(e) => setSender(e.target.value)}
          />
          <Field
            label="管理员通知邮箱"
            placeholder="admin@example.com（多个用逗号分隔，留空发送给所有管理员）"
            value={notifyEmail}
            description="新注册申请待审批时通知这些邮箱；留空则通知所有管理员账号邮箱。"
            onChange={(e) => setNotifyEmail(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" disabled={save.isPending}>
              {save.isPending ? '保存中…' : '保存设置'}
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              disabled={test.isPending || !data?.enabled}
              onClick={() => test.mutate()}
            >
              {test.isPending ? '发送中…' : '向我的邮箱发送测试邮件'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
