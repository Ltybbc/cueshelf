import type { ReactNode } from 'react';
import { trySanitizeUrl } from '../../../shared/url-sanitizer.js';
import { useI18n } from '../i18n/index.js';

interface SafeMarkdownProps {
  content: string;
  className?: string;
}

const INLINE_TOKEN_RE =
  /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }

    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx}`;
    tokenIdx += 1;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1] ?? '';
        const href = (linkMatch[2] ?? '').trim();
        const sanitized = trySanitizeUrl(href);
        if (sanitized.ok) {
          nodes.push(
            <a
              key={key}
              href={sanitized.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-600 underline decoration-indigo-400/60 underline-offset-2 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              {label}
            </a>
          );
        } else {
          nodes.push(<span key={key}>{label}</span>);
        }
      } else {
        nodes.push(token);
      }
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-zinc-900 dark:text-zinc-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isBlockStarter(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length === 0 ||
    trimmed.startsWith('```') ||
    /^#{1,6}\s+/.test(trimmed) ||
    /^[-*+]\s+/.test(trimmed) ||
    /^\d+\.\s+/.test(trimmed) ||
    /^>\s?/.test(trimmed) ||
    /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)
  );
}

export function SafeMarkdown({ content, className = '' }: SafeMarkdownProps) {
  const { t } = useI18n();
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.trim().length === 0) {
    return (
      <p className="text-xs italic text-zinc-400 dark:text-zinc-500">
        {t('markdown.empty')}
      </p>
    );
  }

  const lines = normalized.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i] ?? '';
        if (nextLine.trim().startsWith('```')) {
          i += 1;
          break;
        }
        codeLines.push(nextLine);
        i += 1;
      }
      blocks.push(
        <div
          key={`code-${blocks.length}`}
          className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-[#0d1016]"
        >
          {lang && (
            <div className="border-b border-zinc-200/80 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const text = headingMatch[2] ?? '';
      const headingClasses: Record<number, string> = {
        1: 'text-base font-semibold text-zinc-900 dark:text-zinc-100',
        2: 'text-sm font-semibold text-zinc-900 dark:text-zinc-100',
        3: 'text-xs font-semibold uppercase tracking-wide text-zinc-800 dark:text-zinc-200',
        4: 'text-xs font-semibold text-zinc-800 dark:text-zinc-200',
        5: 'text-xs font-medium text-zinc-700 dark:text-zinc-300',
        6: 'text-xs font-medium text-zinc-600 dark:text-zinc-400',
      };
      const cls = headingClasses[level] ?? headingClasses[4];
      const key = `h-${blocks.length}`;
      const children = renderInline(text, key);
      if (level === 1) {
        blocks.push(<h1 key={key} className={cls}>{children}</h1>);
      } else if (level === 2) {
        blocks.push(<h2 key={key} className={cls}>{children}</h2>);
      } else if (level === 3) {
        blocks.push(<h3 key={key} className={cls}>{children}</h3>);
      } else {
        blocks.push(<h4 key={key} className={cls}>{children}</h4>);
      }
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`hr-${blocks.length}`}
          className="border-zinc-200 dark:border-zinc-800"
        />
      );
      i += 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const current = (lines[i] ?? '').trim();
        if (!/^>\s?/.test(current)) {
          break;
        }
        quoteLines.push(current.replace(/^>\s?/, ''));
        i += 1;
      }
      const key = `bq-${blocks.length}`;
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-indigo-400/70 pl-3 text-xs italic text-zinc-600 dark:text-zinc-400"
        >
          {renderInline(quoteLines.join(' '), key)}
        </blockquote>
      );
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const current = (lines[i] ?? '').trim();
        const match = /^[-*+]\s+(.+)$/.exec(current);
        if (!match) {
          break;
        }
        items.push(match[1] ?? '');
        i += 1;
      }
      const listKey = `ul-${blocks.length}`;
      blocks.push(
        <ul
          key={listKey}
          className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
        >
          {items.map((itemText, idx) => (
            <li key={`${listKey}-${idx}`}>
              {renderInline(itemText, `${listKey}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const current = (lines[i] ?? '').trim();
        const match = /^\d+\.\s+(.+)$/.exec(current);
        if (!match) {
          break;
        }
        items.push(match[1] ?? '');
        i += 1;
      }
      const listKey = `ol-${blocks.length}`;
      blocks.push(
        <ol
          key={listKey}
          className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
        >
          {items.map((itemText, idx) => (
            <li key={`${listKey}-${idx}`}>
              {renderInline(itemText, `${listKey}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? '';
      if (isBlockStarter(current)) {
        break;
      }
      paraLines.push(current.trim());
      i += 1;
    }

    const paraKey = `p-${blocks.length}`;
    blocks.push(
      <p
        key={paraKey}
        className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
      >
        {renderInline(paraLines.join(' '), paraKey)}
      </p>
    );
  }

  return <div className={`space-y-2.5 ${className}`}>{blocks}</div>;
}
