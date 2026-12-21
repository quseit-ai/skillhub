import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { SkillDoc, splitSkillDoc } from './SkillDoc';
import i18n from '@/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: React.ComponentProps<typeof SkillDoc>): void {
  act(() => {
    root.render(<SkillDoc {...props} />);
  });
}

describe('splitSkillDoc', () => {
  it('切掉开头的 YAML frontmatter，其余为正文', () => {
    const { frontmatter, body } = splitSkillDoc(
      '---\nname: demo\ntriggers: [a, b]\n---\n# 标题\n\n正文'
    );
    expect(frontmatter).toBe('name: demo\ntriggers: [a, b]');
    expect(body).toBe('# 标题\n\n正文');
  });

  it('CRLF 的包同样切得动（包来自各种系统，少写 \\r 就是整块 frontmatter 当正文渲染）', () => {
    const { frontmatter, body } = splitSkillDoc('---\r\nname: demo\r\n---\r\n正文');
    expect(frontmatter).toBe('name: demo');
    expect(body).toBe('正文');
  });

  it('没有 frontmatter 时原样当正文；null / 空串给出空结果', () => {
    expect(splitSkillDoc('# 只有正文')).toEqual({
      frontmatter: null,
      body: '# 只有正文',
    });
    expect(splitSkillDoc(null)).toEqual({ frontmatter: null, body: '' });
    expect(splitSkillDoc('')).toEqual({ frontmatter: null, body: '' });
  });
});

describe('SkillDoc 渲染', () => {
  it('正文按 Markdown 渲染，frontmatter 折进可展开的「技能元数据」', () => {
    render({
      content: '---\nname: demo\n---\n## 用法\n\n- 第一步\n- 第二步\n\n`code`',
    });
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details!.querySelector('summary')!.textContent).toBe(
      i18n.t('skills:library.docMetadataTitle')
    );
    expect(details!.querySelector('pre')!.textContent).toBe('name: demo');

    expect(container.querySelector('h3')!.textContent).toBe('用法');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.textContent).not.toContain('## 用法');
  });

  it('没有 frontmatter 时不出现 details，正文照常渲染', () => {
    render({ content: '正文一段' });
    expect(container.querySelector('details')).toBeNull();
    expect(container.querySelector('p')!.textContent).toBe('正文一段');
  });

  it('null / 空串 / 只有空白 → 整块不出现（不是空标题盒子）', () => {
    for (const content of [null, undefined, '', '   \n\n  ']) {
      render({ content });
      expect(container.textContent).toBe('');
    }
  });

  it('只有 frontmatter、正文为空 → 区块仍出现（元数据本身就是内容）', () => {
    render({ content: '---\nname: demo\n---\n' });
    expect(container.querySelector('details')).not.toBeNull();
    expect(container.querySelector('section')).not.toBeNull();
  });

  it('Markdown 表格渲染成真表格，且外层是横向滚动容器', () => {
    render({
      content: ['| 参数 | 说明 |', '| --- | --- |', '| a | 第一个 |', '| b | 第二个 |'].join(
        '\n'
      ),
    });
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table!.parentElement!.className).toContain('overflow-x-auto');
    expect(container.querySelectorAll('thead th')).toHaveLength(2);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelector('table')!.textContent).toContain('第一个');
    expect(container.querySelector('p')).toBeNull();
    const th = container.querySelector('thead th')!;
    expect(th.className).toContain('px-3.5');
    expect(th.className).toContain('[&:not([align])]:text-left');
    const td = container.querySelector('tbody td')!;
    expect(td.className).toContain('px-3.5');
    expect(td.className).toContain('border-t');
  });

  it('删除线走 <del>（GFM 插件真的生效，不只是表格那一条）', () => {
    render({ content: '这个 ~~旧参数~~ 别用了' });
    expect(container.querySelector('del')!.textContent).toBe('旧参数');
    expect(container.textContent).not.toContain('~~');
  });

  it('加载中 / 失败各自出文案（两者都在正文到位前，不吃「空则隐藏」那条规则）', () => {
    render({ content: null, loading: true });
    expect(container.textContent).toContain(i18n.t('skills:library.docLoading'));

    render({ content: null, failed: true });
    expect(container.textContent).toContain(i18n.t('skills:library.docFailed'));
  });
});

describe('SkillDoc XSS（验收条件：正文等同用户输入）', () => {
  it('<script> 不进 DOM——要么当文本，要么被剥掉', () => {
    render({ content: '前言\n\n<script>window.__pwned = 1</script>\n\n后记' });
    expect(container.querySelector('script')).toBeNull();
    expect((globalThis as { __pwned?: number }).__pwned).toBeUndefined();
    expect(container.textContent).toContain('前言');
    expect(container.textContent).toContain('后记');
  });

  it('<img onerror=…> 不产生带事件属性的元素', () => {
    render({ content: '<img src=x onerror="window.__pwned = 1">' });
    const imgs = [...container.querySelectorAll('img')];
    for (const img of imgs) {
      expect(img.getAttribute('onerror')).toBeNull();
    }
    expect(container.innerHTML).not.toContain('onerror=');
    expect((globalThis as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('javascript: 链接不落成可点的 href（Markdown 语法与裸 HTML 两种写法都不行）', () => {
    render({
      content: '[点我](javascript:window.__pwned=1)\n\n<a href="javascript:alert(1)">裸</a>',
    });
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
    }
    expect(container.innerHTML.toLowerCase()).not.toContain('href="javascript:');
    expect(container.textContent).toContain('点我');
  });

  it('URL 被抹掉后连 <a> 都不出（免得留个点了没反应的假链接）', () => {
    render({ content: '[点我试试](javascript:alert(1)) 和 [文档](https://example.com/doc)' });
    const links = [...container.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com/doc');
    expect(links[0].textContent).toBe('文档');
    expect(container.textContent).toContain('点我试试');
  });

  it('外链新标签打开且不带 referrer（正文可指向机构外任意站点）', () => {
    render({ content: '[文档](https://example.com/doc)' });
    const a = container.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://example.com/doc');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noreferrer');
  });
});
