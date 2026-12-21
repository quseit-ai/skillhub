import type { ElementType, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Markdown, { type Components } from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';

interface SkillDocParts {
  frontmatter: string | null;
  body: string;
}

export function splitSkillDoc(content: string | null | undefined): SkillDocParts {
  if (!content) return { frontmatter: null, body: '' };
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!m) return { frontmatter: null, body: content };
  return { frontmatter: m[1], body: content.slice(m[0].length) };
}

export function hasSkillDoc(content: string | null | undefined): boolean {
  const { frontmatter, body } = splitSkillDoc(content);
  return !!frontmatter || !!body.trim();
}

const md =
  (Tag: ElementType, className: string) =>
  ({ node: _node, ...props }: { node?: unknown }) => <Tag className={className} {...props} />;

const HEADING_LG = 'mt-4 mb-1.5 text-sm font-bold text-foreground first:mt-0';
const HEADING_SM = 'mt-3.5 mb-1 text-[13px] font-bold text-foreground first:mt-0';
const HEADING_XS = 'mt-3.5 mb-1 text-[13px] font-bold text-muted-foreground first:mt-0';

const MD_COMPONENTS: Components = {
  h1: md('h3', HEADING_LG),
  h2: md('h3', HEADING_LG),
  h3: md('h4', HEADING_SM),
  h4: md('h4', HEADING_XS),
  h5: md('h4', HEADING_XS),
  h6: md('h4', HEADING_XS),
  p: md('p', 'my-2 text-[13px] leading-relaxed text-muted-foreground first:mt-0'),
  ul: md(
    'ul',
    'my-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground'
  ),
  ol: md(
    'ol',
    'my-2 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground'
  ),
  blockquote: md(
    'blockquote',
    'my-2 border-l-2 pl-3 text-[13px] leading-relaxed text-muted-foreground'
  ),
  pre: md(
    'pre',
    'my-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-[12px] leading-relaxed text-foreground'
  ),
  img: md('img', 'my-2 max-w-full rounded-md'),
  hr: md('hr', 'my-4'),
  code: ({ node: _node, className, ...props }) => (
    <code
      className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground [pre_&]:bg-transparent [pre_&]:p-0"
      {...props}
    />
  ),
  a: ({ node: _node, href, children, ...props }) =>
    href ? (
      <a
        className="text-primary underline underline-offset-2"
        target="_blank"
        rel="noreferrer nofollow"
        href={href}
        {...props}
      >
        {children}
      </a>
    ) : (
      <span {...props}>{children}</span>
    ),
  table: ({ node: _node, ...props }) => (
    <div className="my-2 overflow-x-auto rounded-lg border">
      <table className="w-full text-[12.5px]" {...props} />
    </div>
  ),
  th: md(
    'th',
    'bg-muted px-3.5 py-2 font-semibold text-muted-foreground [&:not([align])]:text-left'
  ),
  td: md('td', 'border-t px-3.5 py-2 align-top text-muted-foreground'),
};

export function SkillDoc({
  content,
  loading = false,
  failed = false,
}: {
  content: string | null | undefined;
  loading?: boolean;
  failed?: boolean;
}) {
  const { t } = useTranslation('skills');
  const { frontmatter, body } = splitSkillDoc(content);
  const markdownBody = body.trim();

  let inner: ReactNode = null;
  if (loading) {
    inner = (
      <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t('library.docLoading')}
      </div>
    );
  } else if (failed) {
    inner = <p className="py-3 text-sm text-destructive">{t('library.docFailed')}</p>;
  } else if (markdownBody || frontmatter) {
    inner = (
      <>
        {frontmatter && (
          <details className="mb-3 rounded-md border bg-muted/40 px-3 py-2">
            <summary className="cursor-pointer text-[12.5px] font-medium text-muted-foreground">
              {t('library.docMetadataTitle')}
            </summary>
            <pre className="mt-2 overflow-x-auto font-mono text-[12px] leading-relaxed text-muted-foreground">
              {frontmatter}
            </pre>
          </details>
        )}
        {markdownBody && (
          <div className="min-w-0">
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeSanitize]}
              components={MD_COMPONENTS}
            >
              {markdownBody}
            </Markdown>
          </div>
        )}
      </>
    );
  }
  if (inner === null) return null;

  return <section>{inner}</section>;
}
