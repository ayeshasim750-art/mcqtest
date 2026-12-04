import { Math as DocxMath, TextRun } from 'docx';
import { latexToMath } from 'docx/math';
import { tokenizeMathText } from '../components/MathText';

export interface WordRunOptions {
  size?: number;
  color?: string;
  bold?: boolean;
  font?: string;
  rightToLeft?: boolean;
  preserveLineBreaks?: boolean;
  fallbackFormatter?: (raw: string) => string;
}

export type WordParagraphRun = TextRun | DocxMath;

/**
 * Expands custom Cambridge Mathematics macros into standard LaTeX commands
 * understood natively by Microsoft Word OMML (`docx/math`'s `latexToMath`).
 */
export function expandCambridgeMacrosForWordOmml(rawLatex: string): string {
  let s = rawLatex.trim();
  if (!s) return '';

  // Remove outer delimiters if accidentally passed through
  if (
    (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) ||
    (s.startsWith('\\[') && s.endsWith('\\]') && s.length > 4) ||
    (s.startsWith('\\(') && s.endsWith('\\)') && s.length > 4)
  ) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('$') && s.endsWith('$') && s.length > 2) {
    s = s.slice(1, -1).trim();
  }

  // Expand braced \vecb{...} and \mat{...} (multi-pass for nested braces)
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\(?:vecb|mat)\s*\{([^{}]*)\}/g, '\\mathbf{$1}');
  }
  // Handle single-token unbraced \vecb u or \mat A
  s = s.replace(/\\(?:vecb|mat)\s+([A-Za-z0-9])/g, '\\mathbf{$1}');

  // Upright differentials & constants
  s = s.replace(/\\dd(?![a-zA-Z])/g, '\\mathrm{d}');
  s = s.replace(/\\ee(?![a-zA-Z])/g, '\\mathrm{e}');
  s = s.replace(/\\ii(?![a-zA-Z])/g, '\\mathrm{i}');

  // Number sets
  s = s.replace(/\\RR(?![a-zA-Z])/g, '\\mathbb{R}');
  s = s.replace(/\\NN(?![a-zA-Z])/g, '\\mathbb{N}');
  s = s.replace(/\\ZZ(?![a-zA-Z])/g, '\\mathbb{Z}');
  s = s.replace(/\\QQ(?![a-zA-Z])/g, '\\mathbb{Q}');
  s = s.replace(/\\CC(?![a-zA-Z])/g, '\\mathbb{C}');

  // Common LaTeX aliases
  s = s.replace(/\\lt(?![a-zA-Z])/g, '<');
  s = s.replace(/\\gt(?![a-zA-Z])/g, '>');
  s = s.replace(/\\Rarr(?![a-zA-Z])/g, '\\Rightarrow');
  s = s.replace(/\\Larr(?![a-zA-Z])/g, '\\Leftarrow');
  s = s.replace(/\\harr(?![a-zA-Z])/g, '\\Leftrightarrow');

  return s;
}

/**
 * Converts a single LaTeX math expression into a native Microsoft Word OMML
 * `Math` (`m:oMath`) element rendered by Word in Cambria Math.
 */
export function buildWordOmmlEquation(rawLatex: string): DocxMath | null {
  const expanded = expandCambridgeMacrosForWordOmml(rawLatex);
  if (!expanded) return null;
  try {
    const components = latexToMath(expanded);
    if (!components || components.length === 0) return null;
    return new DocxMath({
      children: [...components],
    });
  } catch {
    return null;
  }
}

function normalizePlainSegmentText(raw: string): string {
  return raw
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠');
}

/**
 * Splits text containing inline/display LaTeX into native Microsoft Word `Math`
 * (OMML Cambria Math) objects mixed seamlessly with `TextRun` prose runs.
 */
export function createWordMathOrTextRuns(
  rawText: string,
  options: WordRunOptions = {},
): WordParagraphRun[] {
  const {
    size = 20,
    color = '0F172A',
    bold = false,
    font = 'Calibri',
    rightToLeft = false,
    preserveLineBreaks = false,
    fallbackFormatter,
  } = options;

  if (!rawText) return [];

  const emitPlain = (plain: string, out: WordParagraphRun[], isFirstLineInBlock: boolean) => {
    const normalized = normalizePlainSegmentText(plain);
    if (!preserveLineBreaks || !normalized.includes('\n')) {
      if (normalized) {
        out.push(
          new TextRun({
            text: normalized,
            size,
            color,
            bold,
            font,
            rightToLeft,
          }),
        );
      }
      return;
    }

    const lines = normalized.split('\n');
    lines.forEach((line, idx) => {
      out.push(
        new TextRun({
          text: line,
          size,
          color,
          bold,
          font,
          rightToLeft,
          break: idx > 0 && !(idx === 0 && isFirstLineInBlock) ? 1 : undefined,
        }),
      );
    });
  };

  const segments = tokenizeMathText(rawText);
  if (segments.length === 0) {
    const out: WordParagraphRun[] = [];
    emitPlain(rawText, out, true);
    return out;
  }

  const runs: WordParagraphRun[] = [];
  segments.forEach((seg, segIdx) => {
    if (seg.type === 'text') {
      emitPlain(seg.content, runs, segIdx === 0);
      return;
    }

    const omml = buildWordOmmlEquation(seg.content);
    if (omml) {
      if (seg.type === 'display' && runs.length > 0) {
        // Add subtle line break before standalone display equations when embedded in a block
        const prev = runs[runs.length - 1];
        if (prev instanceof TextRun) {
          runs.push(new TextRun({ text: ' ', size, color, font }));
        }
      }
      runs.push(omml);
      if (seg.type === 'display' && segIdx < segments.length - 1) {
        runs.push(new TextRun({ text: ' ', size, color, font }));
      }
      return;
    }

    const fallbackText = fallbackFormatter ? fallbackFormatter(seg.content) : seg.content;
    runs.push(
      new TextRun({
        text: fallbackText,
        size,
        color,
        bold,
        font,
        rightToLeft,
      }),
    );
  });

  return runs;
}
