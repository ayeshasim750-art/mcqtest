import React, { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { MathJax, MathJaxBaseContext } from 'better-react-mathjax';
import { ExternalLink, FileDown, Loader2, Printer, RotateCcw, X } from 'lucide-react';
import { MathJaxReadyContext, MathText } from './MathText';
import { exportPaperToWord } from '../utils/paperExport';

interface CambridgeMathSampleModalProps {
  onClose: () => void;
}

const DEFAULT_SCRATCHPAD = `Solve the differential equation $\\dfrac{\\dd y}{\\dd x} = \\ee^{2x} - \\dfrac{1}{x}$ for $x \\in \\RR$, $x > 0$, given that $y = \\ln(\\ee)$ when $x = 1$.

\\[
y = \\frac{1}{2}\\ee^{2x} - \\ln x + \\left(1 - \\frac{\\ee^{2}}{2}\\right), \\qquad \\vecb{v} = \\mat{A}\\vecb{x} + \\ii\\vecb{u}
\\]`;

const MACRO_REFERENCE: Array<{ macro: string; meaning: string; sample: string }> = [
  { macro: '\\dd, \\ee, \\ii', meaning: 'Upright differential & constants', sample: '$\\dfrac{\\dd y}{\\dd x},\\; \\ee^{\\ii\\pi} + 1 = 0$' },
  { macro: '\\lg, \\ln, \\arcsin, \\arccos, \\arctan', meaning: 'Upright log & inverse trig', sample: '$\\lg(100) = 2,\\; \\arctan(1) = \\dfrac{\\pi}{4}$' },
  { macro: '\\vecb{u}, \\mat{M}', meaning: 'Bold vectors & matrices', sample: '$\\vecb{u} = \\mat{M}\\vecb{v}$' },
  { macro: '\\RR, \\NN, \\ZZ, \\QQ, \\CC', meaning: 'Blackboard number sets', sample: '$\\NN \\subset \\ZZ \\subset \\QQ \\subset \\RR \\subset \\CC$' },
];

export function CambridgeMathSampleModal({ onClose }: CambridgeMathSampleModalProps) {
  const mathJaxStatus = useContext(MathJaxReadyContext);
  const mathJaxContext = useContext(MathJaxBaseContext);
  const canUseMathJax = Boolean(mathJaxContext && mathJaxStatus === 'ready');
  const [scratchpad, setScratchpad] = useState(DEFAULT_SCRATCHPAD);
  const [exportingWord, setExportingWord] = useState(false);

  const handleDownloadSampleWord = async () => {
    setExportingWord(true);
    try {
      await exportPaperToWord({
        title: 'Mathematics Practice Paper — Cambridge & Microsoft Equations',
        board: 'fbise_nbf',
        schoolName: '',
        examLabel: 'Cambridge Mathematics Sample Paper',
        sessionLabel: 'SESSION 2026-2027',
        formattedDate: '',
        grade: '2nd Year',
        subject: 'Math',
        durationMinutes: 60,
        marksPerQuestion: 1,
        totalMarks: 15,
        mcqTotalMarks: 1,
        shortTotalMarks: 14,
        longTotalMarks: 0,
        questions: [
          {
            prompt:
              'What is the exact value of $\\dfrac{\\dd}{\\dd x}\\!\\left(\\arctan(\\ee^{2x})\\right)$ at $x = 0$?',
            options: ['$1$', '$\\dfrac{1}{2}$', '$2$', '$\\dfrac{\\ee}{2}$'],
            correctIndex: 0,
            explanation:
              'Using the chain rule: $\\dfrac{\\dd}{\\dd x}(\\arctan(\\ee^{2x})) = \\dfrac{2\\ee^{2x}}{1 + \\ee^{4x}}$, which evaluates to $\\dfrac{2}{2} = 1$ at $x = 0$.',
            topicTag: 'Calculus — Differentiation',
          },
        ],
        shortQuestions: [
          {
            prompt:
              'Differentiate $y = \\ee^{3x} \\ln(2x + 1)$ with respect to $x$, giving your answer in simplest form.',
            marks: 3,
            suggestedAnswer:
              '$$\\dfrac{\\dd y}{\\dd x} = 3\\ee^{3x}\\ln(2x + 1) + \\dfrac{2\\ee^{3x}}{2x + 1}$$',
            topicTag: 'Calculus — Product Rule',
          },
          {
            prompt:
              'Solve the inequality $2x^2 - 5x - 3 \\leqslant 0$ for $x \\in \\RR$, and identify all integer solutions in $\\ZZ$.',
            marks: 4,
            suggestedAnswer:
              '$$-\\dfrac{1}{2} \\leqslant x \\leqslant 3, \\qquad x \\in \\ZZ \\cap \\left[-\\dfrac{1}{2},\\, 3\\right] = \\{0, 1, 2, 3\\}$$',
            topicTag: 'Algebra — Quadratic Inequalities',
          },
          {
            prompt:
              'Given position vector $\\vecb{u} = 2\\vecb{i} - \\vecb{j} + 3\\vecb{k}$ and transformation matrix $\\mat{M} = \\begin{pmatrix} 2 & -1 \\\\ 3 & 4 \\end{pmatrix}$, find $\\det(\\mat{M})$ and evaluate $\\lg(100) + \\arcsin\\!\\left(\\dfrac{1}{2}\\right) + \\arccos(0) - \\arctan(1)$ for $n \\in \\NN$.',
            marks: 4,
            suggestedAnswer:
              '$$\\det(\\mat{M}) = (2)(4) - (-1)(3) = 11, \\qquad 2 + \\dfrac{5\\pi}{12}$$',
            topicTag: 'Vectors, Matrices & Trigonometry',
          },
          {
            prompt:
              'Express $z = \\dfrac{3 + 4\\ii}{1 - 2\\ii} \\in \\CC$ in the form $a + b\\ii$ where $a, b \\in \\QQ$, and evaluate $\\int_{0}^{\\pi/4} \\left(\\sec^2 x + \\ee^{-2x}\\right) \\dd x$.',
            marks: 3,
            suggestedAnswer:
              '$$z = -1 + 2\\ii, \\qquad 1 + \\dfrac{1 - \\ee^{-\\pi/2}}{2}$$',
            topicTag: 'Complex Numbers & Definite Integrals',
          },
          ...(scratchpad.trim()
            ? [
                {
                  prompt: scratchpad.trim(),
                  marks: 4,
                  suggestedAnswer: '',
                  topicTag: 'Custom Expression',
                },
              ]
            : []),
        ],
        longQuestions: [],
        shortChoiceNote: 'Attempt all parts using standard Cambridge / Microsoft Equation notation.',
        longChoiceNote: '',
        paperStyle: 'standard',
        paperSize: 'a4',
        compactLayout: false,
        sideBySideOr: false,
        twoColumnMcqs: false,
        showOmrGrid: false,
        showMonogram: false,
        separateSectionA: false,
        includeAnswerKey: true,
      });
    } finally {
      setExportingWord(false);
    }
  };

  const renderEquationContent = (content: string) => {
    if (canUseMathJax) {
      return <MathJax dynamic>{content}</MathJax>;
    }
    return <MathText text={content} preserveLineBreaks />;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 print-only-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Cambridge Mathematics Word-Style Typography Studio"
    >
      <div className="max-w-[900px] mx-auto space-y-4">
        {/* Controls Toolbar (Hidden on Print) */}
        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              Cambridge Mathematics — Cambria Word-Style Typography
            </h2>
            <p className="text-xs text-slate-600">
              MathJax 3 CHTML (scale 1.06, matchFontHeight) with Cambridge upright differentials, vectors, matrices &amp; number sets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/cambridge-math.html"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              Standalone HTML
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={handleDownloadSampleWord}
              disabled={exportingWord}
              className="px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              {exportingWord ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              Word (.docx) Equations
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Sheet
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Cambridge Math Preview"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Black-and-White Word-Style Sheet */}
        <article className="cambridge-paper-sheet border border-slate-300 print:border-none rounded-lg print:rounded-none shadow-sm print:shadow-none px-6 py-7 sm:px-10 sm:py-9">
          <h1 className="text-2xl">Mathematics Practice Paper — Cambridge Notation</h1>

          <div className="question-block">
            <p>
              <span className="marks">[3]</span>
              <strong>1.</strong>{' '}
              {renderEquationContent(
                'Differentiate $y = \\ee^{3x} \\ln(2x + 1)$ with respect to $x$, giving your answer in simplest form.',
              )}
            </p>
            <div>
              {renderEquationContent(
                '$$\\dfrac{\\dd y}{\\dd x} = 3\\ee^{3x}\\ln(2x + 1) + \\dfrac{2\\ee^{3x}}{2x + 1}$$',
              )}
            </div>
          </div>

          <div className="question-block">
            <p>
              <span className="marks">[4]</span>
              <strong>2.</strong>{' '}
              {renderEquationContent(
                'Solve the inequality $2x^2 - 5x - 3 \\leqslant 0$ for $x \\in \\RR$, and identify all integer solutions in $\\ZZ$.',
              )}
            </p>
            <div>
              {renderEquationContent(
                '$$-\\dfrac{1}{2} \\leqslant x \\leqslant 3, \\qquad x \\in \\ZZ \\cap \\left[-\\dfrac{1}{2},\\, 3\\right] = \\{0, 1, 2, 3\\}$$',
              )}
            </div>
          </div>

          <div className="question-block">
            <p>
              <span className="marks">[4]</span>
              <strong>3.</strong>{' '}
              {renderEquationContent(
                'Given position vector \\(\\vecb{u} = 2\\vecb{i} - \\vecb{j} + 3\\vecb{k}\\) and transformation matrix \\(\\mat{M} = \\begin{pmatrix} 2 & -1 \\\\ 3 & 4 \\end{pmatrix}\\), find \\(\\det(\\mat{M})\\) and evaluate \\(\\lg(100) + \\arcsin\\!\\left(\\dfrac{1}{2}\\right) + \\arccos(0) - \\arctan(1)\\) for $n \\in \\NN$.',
              )}
            </p>
            <div>
              {renderEquationContent(
                '\\[\\det(\\mat{M}) = (2)(4) - (-1)(3) = 11, \\qquad \\lg(100) + \\dfrac{\\pi}{6} + \\dfrac{\\pi}{2} - \\dfrac{\\pi}{4} = 2 + \\dfrac{5\\pi}{12}\\]',
              )}
            </div>
          </div>

          <div className="question-block">
            <p>
              <span className="marks">[3]</span>
              <strong>4.</strong>{' '}
              {renderEquationContent(
                'Express the complex number $z = \\dfrac{3 + 4\\ii}{1 - 2\\ii} \\in \\CC$ in the form $a + b\\ii$ where $a, b \\in \\QQ$, and evaluate the integral below.',
              )}
            </p>
            <div>
              {renderEquationContent(
                '$$z = -1 + 2\\ii, \\qquad \\int_{0}^{\\pi/4} \\left(\\sec^2 x + \\ee^{-2x}\\right) \\dd x = 1 + \\dfrac{1 - \\ee^{-\\pi/2}}{2}$$',
              )}
            </div>
          </div>

          <div className="question-block">
            <p>
              <span className="marks">[1]</span>
              <strong>5.</strong>{' '}
              {renderEquationContent(
                'What is the exact value of $\\dfrac{\\dd}{\\dd x}\\!\\left(\\arctan(\\ee^{2x})\\right)$ at $x = 0$?',
              )}
            </p>
            <div className="mcq-options">
              <div>
                <strong>A.</strong> {renderEquationContent('$1$')}
              </div>
              <div>
                <strong>B.</strong> {renderEquationContent('$\\dfrac{1}{2}$')}
              </div>
              <div>
                <strong>C.</strong> {renderEquationContent('$2$')}
              </div>
              <div>
                <strong>D.</strong> {renderEquationContent('$\\dfrac{\\ee}{2}$')}
              </div>
            </div>
          </div>

          {/* Interactive Scratchpad (Screen Only) */}
          <section className="no-print mt-8 pt-6 border-t border-slate-300 font-sans">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 border-none m-0 p-0">
                  Live Cambridge Equation Playground
                </h2>
                <p className="text-xs text-slate-600">
                  Test inline ($...$ or \(...\)) and display ($$...$$ or \[...\]) equations with Cambridge macros.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScratchpad(DEFAULT_SCRATCHPAD)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Sample
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <textarea
                value={scratchpad}
                onChange={(e) => setScratchpad(e.target.value)}
                rows={5}
                aria-label="LaTeX expression editor"
                className="w-full p-3 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <div className="cambridge-paper-sheet p-4 border border-slate-300 rounded-lg min-h-[130px] overflow-x-auto">
                {renderEquationContent(scratchpad)}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {MACRO_REFERENCE.map((item) => (
                <div
                  key={item.macro}
                  className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono font-semibold text-slate-900">{item.macro}</code>
                    <span className="text-slate-500">{item.meaning}</span>
                  </div>
                  <div className="cambridge-paper-sheet text-sm bg-transparent">
                    {renderEquationContent(item.sample)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </article>
      </div>
    </div>,
    document.body,
  );
}

export default CambridgeMathSampleModal;
