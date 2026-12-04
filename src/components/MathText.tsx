import React, { createContext, useContext, useMemo } from 'react';
import { MathJax, MathJaxBaseContext } from 'better-react-mathjax';
import katex from 'katex';
import { CAMBRIDGE_KATEX_MACROS } from '../mathConfig';

export const CAMBRIDGE_MACROS = CAMBRIDGE_KATEX_MACROS;

export type MathJaxRuntimeStatus = 'loading' | 'ready' | 'error';

export const MathJaxReadyContext = createContext<MathJaxRuntimeStatus>('loading');

interface MathSegment {
  type: 'text' | 'inline' | 'display';
  content: string;
}

const MATH_TOKEN_REGEX =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\\$|[^\n$])+?\$)/g;

function looksLikePlainCurrencyOrProse(rawInner: string): boolean {
  const inner = rawInner.trim();
  if (!inner) return true;
  if (/^\d[\d,.]*$/.test(inner)) return true;
  const hasMathCue =
    /[\\^_{}=+\-*/<>×÷±≤≥≠≈∈∉⊂⊆∪∩∀∃→←⇒⇔∑∫∏√]/.test(inner) ||
    /^[a-zA-Z0-9]$/.test(inner);
  if (!hasMathCue && /\s/.test(inner)) {
    return true;
  }
  return false;
}

export function tokenizeMathText(input: string): MathSegment[] {
  if (!input) return [];
  const segments: MathSegment[] = [];
  let lastIndex = 0;

  MATH_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MATH_TOKEN_REGEX.exec(input)) !== null) {
    const token = match[0];
    const start = match.index;

    let type: 'inline' | 'display' = 'inline';
    let inner = '';
    let isValid = true;

    if (token.startsWith('$$') && token.endsWith('$$') && token.length > 4) {
      type = 'display';
      inner = token.slice(2, -2);
    } else if (token.startsWith('\\[') && token.endsWith('\\]') && token.length > 4) {
      type = 'display';
      inner = token.slice(2, -2);
    } else if (token.startsWith('\\(') && token.endsWith('\\)') && token.length > 4) {
      type = 'inline';
      inner = token.slice(2, -2);
    } else if (token.startsWith('$') && token.endsWith('$') && token.length > 2) {
      type = 'inline';
      inner = token.slice(1, -1);
      if (/^\s|\s$/.test(inner) || looksLikePlainCurrencyOrProse(inner)) {
        isValid = false;
      }
    } else {
      isValid = false;
    }

    if (!isValid || !inner.trim()) {
      continue;
    }

    if (start > lastIndex) {
      segments.push({
        type: 'text',
        content: input.slice(lastIndex, start),
      });
    }

    segments.push({
      type,
      content: inner.trim(),
    });

    lastIndex = start + token.length;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      content: input.slice(lastIndex),
    });
  }

  return segments;
}

export function hasMathNotation(text?: string | null): boolean {
  if (!text) return false;
  return tokenizeMathText(text).some((seg) => seg.type !== 'text');
}

function renderKatexHtml(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      macros: { ...CAMBRIDGE_KATEX_MACROS },
    });
  } catch {
    return latex;
  }
}

interface MathTextProps {
  text?: string | null;
  className?: string;
  preserveLineBreaks?: boolean;
}

export const MathText: React.FC<MathTextProps> = ({
  text,
  className = '',
  preserveLineBreaks = false,
}) => {
  const mathJaxStatus = useContext(MathJaxReadyContext);
  const mathJaxContext = useContext(MathJaxBaseContext);
  const canUseMathJax = Boolean(mathJaxContext && mathJaxStatus === 'ready');
  const segments = useMemo(() => tokenizeMathText(text || ''), [text]);

  if (!text) return null;

  const renderPlain = (plain: string, keyPrefix: string) => {
    if (!preserveLineBreaks || !plain.includes('\n')) {
      return <React.Fragment key={keyPrefix}>{plain}</React.Fragment>;
    }
    const lines = plain.split('\n');
    return (
      <React.Fragment key={keyPrefix}>
        {lines.map((line, i) => (
          <React.Fragment key={`${keyPrefix}-${i}`}>
            {line}
            {i < lines.length - 1 && <br />}
          </React.Fragment>
        ))}
      </React.Fragment>
    );
  };

  if (segments.length === 0) {
    return <span className={className}>{renderPlain(text, 'plain')}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return renderPlain(seg.content, `txt-${idx}`);
        }

        if (canUseMathJax) {
          if (seg.type === 'display') {
            return (
              <span key={`mjx-disp-${idx}`} dir="ltr" className="math-display-block">
                <MathJax dynamic>{`\\[${seg.content}\\]`}</MathJax>
              </span>
            );
          }
          return (
            <span key={`mjx-inl-${idx}`} dir="ltr" className="math-inline-node">
              <MathJax dynamic inline>{`\\(${seg.content}\\)`}</MathJax>
            </span>
          );
        }

        const html = renderKatexHtml(seg.content, seg.type === 'display');
        if (seg.type === 'display') {
          return (
            <span
              key={`disp-${idx}`}
              dir="ltr"
              className="math-display-block"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={`inl-${idx}`}
            dir="ltr"
            className="math-inline-node"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};

export default MathText;
