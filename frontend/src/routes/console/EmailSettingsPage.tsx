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

export function EmailSettingsPage() {
  const { data, error } = useData<EmailSettings>('/settings/email');
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('465');
  const [encryption, setEncryption] = useState<EmailSettings['encryption']>('ssl');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sender, setSender] = useState('');
  const [notifyEmail, setNotifyEmail] = useState('');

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
      toast.success('邮件设置已保存');
    },
  });
  const test = useMutation({
    mutationFn: () => api('/settings/email/test', 'POST'),
    onSuccess: () => toast.success('测试邮件已发送，请检查管理员邮箱'),
  });

  return (
    <Card className="mx-auto grid max-w-2xl gap-4 p-5">
      <div>
        <CardTitle>邮件设置</CardTitle>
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
  );
}
