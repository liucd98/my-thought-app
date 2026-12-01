import React from 'react';

interface MarkdownContentProps {
  text: string;
  tone?: 'dark' | 'light';
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'ul'; items: Array<{ text: string; indent: number }> }
  | { type: 'ol'; items: Array<{ num: string; text: string }> }
  | { type: 'paragraph'; lines: string[] };

function renderInline(text: string, tone: 'dark' | 'light'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={keyIdx++}
          className={`font-mono text-[0.9em] px-1.5 py-0.5 rounded-md ${
            tone === 'dark' ? 'bg-white/15 text-[#FBFBF9]' : 'bg-[#F1F1ED] text-[#1C1C1A]'
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      blocks.push({ type: 'paragraph', lines: [] });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      continue;
    }

    const ulMatch = line.match(/^(\s*)(?:[-*•·])\s+(.+)$/);
    if (ulMatch) {
      const indent = Math.min(2, Math.floor(ulMatch[1].length / 2));
      const itemText = ulMatch[2].trim();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'ul') {
        prev.items.push({ text: itemText, indent });
      } else {
        blocks.push({ type: 'ul', items: [{ text: itemText, indent }] });
      }
      continue;
    }

    const olMatch = line.match(/^\s*(\d+)[.、)]\s+(.+)$/);
    if (olMatch) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'ol') {
        prev.items.push({ num: olMatch[1], text: olMatch[2].trim() });
      } else {
        blocks.push({ type: 'ol', items: [{ num: olMatch[1], text: olMatch[2].trim() }] });
      }
      continue;
    }

    const prev = blocks[blocks.length - 1];
    if (prev && prev.type === 'paragraph' && prev.lines.length > 0) {
      prev.lines.push(trimmed);
    } else if (prev && prev.type === 'paragraph' && prev.lines.length === 0) {
      prev.lines.push(trimmed);
    } else {
      blocks.push({ type: 'paragraph', lines: [trimmed] });
    }
  }

  return blocks.filter((b) => !(b.type === 'paragraph' && b.lines.length === 0));
}

export function MarkdownContent({ text, tone = 'light' }: MarkdownContentProps) {
  const blocks = parseBlocks(text);
  const bulletColor = tone === 'dark' ? 'bg-white/60' : 'bg-[#8A8A82]';
  const subBulletBorder = tone === 'dark' ? 'border-white/55' : 'border-[#8A8A82]';
  const numColor = tone === 'dark' ? 'text-white/65' : 'text-[#8A8A82]';

  return (
    <div className="space-y-2.5">
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          return (
            <h4
              key={bIdx}
              className={`font-editorial font-semibold tracking-tight ${
                bIdx > 0 ? 'pt-2' : ''
              } ${
                block.level <= 2 ? 'text-[15.5px]' : 'text-[14.5px]'
              } ${tone === 'dark' ? 'text-[#FBFBF9]' : 'text-[#1C1C1A]'}`}
            >
              {renderInline(block.text, tone)}
            </h4>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="space-y-1.5">
              {block.items.map((item, iIdx) => (
                <li
                  key={iIdx}
                  className="flex items-start gap-2.5"
                  style={item.indent > 0 ? { paddingLeft: `${item.indent * 16}px` } : undefined}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-[0.62em] shrink-0 w-[5px] h-[5px] rounded-full ${
                      item.indent > 0 ? `border ${subBulletBorder} bg-transparent` : bulletColor
                    }`}
                  />
                  <span className="flex-1 min-w-0 break-words">
                    {renderInline(item.text, tone)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={bIdx} className="space-y-1.5">
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="flex items-start gap-2">
                  <span
                    className={`shrink-0 text-[0.88em] tabular-nums select-none mt-[0.06em] ${numColor}`}
                  >
                    {item.num}.
                  </span>
                  <span className="flex-1 min-w-0 break-words">
                    {renderInline(item.text, tone)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={bIdx} className="break-words">
            {block.lines.map((line, lIdx) => (
              <React.Fragment key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInline(line, tone)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
