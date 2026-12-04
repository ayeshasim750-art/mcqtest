import type { MathJax3Config } from 'better-react-mathjax';

export const MATHJAX_SCRIPT_URL =
  'https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js';

export const CAMBRIDGE_KATEX_MACROS: Record<string, string> = {
  '\\dd': '\\mathrm{d}',
  '\\ee': '\\mathrm{e}',
  '\\ii': '\\mathrm{i}',
  '\\lg': '\\operatorname{lg}',
  '\\ln': '\\operatorname{ln}',
  '\\arcsin': '\\operatorname{arcsin}',
  '\\arccos': '\\operatorname{arccos}',
  '\\arctan': '\\operatorname{arctan}',
  '\\vecb': '\\mathbf{#1}',
  '\\mat': '\\mathbf{#1}',
  '\\RR': '\\mathbb{R}',
  '\\NN': '\\mathbb{N}',
  '\\ZZ': '\\mathbb{Z}',
  '\\QQ': '\\mathbb{Q}',
  '\\CC': '\\mathbb{C}',
};

export const mathJaxConfig: MathJax3Config = {
  tex: {
    inlineMath: [
      ['$', '$'],
      ['\\(', '\\)'],
    ],
    displayMath: [
      ['$$', '$$'],
      ['\\[', '\\]'],
    ],
    processEscapes: true,
    macros: {
      // Upright differentials & constants (Cambridge Mathematics convention)
      dd: ['\\mathrm{d}', 0],
      ee: ['\\mathrm{e}', 0],
      ii: ['\\mathrm{i}', 0],

      // Logarithms & inverse trigonometric operators
      lg: ['\\operatorname{lg}', 0],
      ln: ['\\operatorname{ln}', 0],
      arcsin: ['\\operatorname{arcsin}', 0],
      arccos: ['\\operatorname{arccos}', 0],
      arctan: ['\\operatorname{arctan}', 0],

      // Vectors & matrices
      vecb: ['\\mathbf{#1}', 1],
      mat: ['\\mathbf{#1}', 1],

      // Number sets
      RR: ['\\mathbb{R}', 0],
      NN: ['\\mathbb{N}', 0],
      ZZ: ['\\mathbb{Z}', 0],
      QQ: ['\\mathbb{Q}', 0],
      CC: ['\\mathbb{C}', 0],
    },
  },
  chtml: {
    scale: 1.06,
    matchFontHeight: true,
  },
};
