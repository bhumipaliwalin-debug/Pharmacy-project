'use client'

import React from 'react'
import { td, th } from '@/components/pos-ui'

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={match.index} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={match.index} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={match.index} className="italic">
          {token.slice(1, -1)}
        </em>,
      )
    }
    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

export function MarkdownRenderer({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: React.ReactNode[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-2 border-slate-200" />)
      i++
      continue
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      const text = headingMatch[2]
      if (level === 1) {
        blocks.push(
          <h2 key={`h-${i}`} className="mt-2 mb-1 text-sm font-bold text-slate-900">
            {renderInline(text)}
          </h2>,
        )
      } else if (level === 2) {
        blocks.push(
          <h3 key={`h-${i}`} className="mt-2.5 mb-1 border-b border-slate-100 pb-1 text-[13px] font-bold text-slate-900">
            {renderInline(text)}
          </h3>,
        )
      } else {
        blocks.push(
          <h4 key={`h-${i}`} className="mt-2 mb-0.5 text-xs font-semibold tracking-wide text-slate-700 uppercase">
            {renderInline(text)}
          </h4>,
        )
      }
      i++
      continue
    }

    // Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed)
      const alignments = splitTableRow(lines[i + 1]).map((cell) =>
        cell.endsWith(':') && !cell.startsWith(':') ? 'right' : 'left',
      )
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded border border-[#CBD5E1]">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className={`${th} ${alignments[idx] === 'right' ? 'text-right' : 'text-left'}`}>
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/70">
                  {headers.map((_, cIdx) => {
                    const cell = row[cIdx] ?? ''
                    const isNumLike = alignments[cIdx] === 'right' || /^[₹+-]?\d[\d,.%]*$/.test(cell)
                    return (
                      <td key={cIdx} className={`${td} ${isNumLike ? 'text-right tabular-nums' : 'text-left'}`}>
                        {renderInline(cell)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1.5 rounded-r border-l-3 border-[#2563EB] bg-blue-50/60 px-3 py-1.5 text-xs text-slate-700"
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>,
      )
      continue
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''))
        i++
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1.5 flex list-disc flex-col gap-1 pl-5 text-xs leading-relaxed text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      )
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i++
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1.5 flex list-decimal flex-col gap-1 pl-5 text-xs leading-relaxed text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }

    // Paragraph
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim())
      i++
    }
    blocks.push(
      <p key={`p-${i}`} className="text-xs leading-relaxed text-slate-700">
        {renderInline(paraLines.join(' '))}
      </p>,
    )
  }

  return <div className="flex flex-col gap-1.5">{blocks}</div>
}
