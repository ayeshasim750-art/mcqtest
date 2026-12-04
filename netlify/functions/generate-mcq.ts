import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const VALID_GRADES = ['9th', '10th', '1st A', '2nd Year'] as const;
const VALID_SUBJECTS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Math',
  'Computer Science',
  'English',
  'Urdu',
  'Islamiat',
  'Pakistan Studies',
  'General Science',
  'General Math',
  'Civics',
  'Economics',
  'Education',
  'Islamic Studies',
  'History',
  'Geography',
  'Sociology',
  'Psychology',
  'Home Economics',
] as const;
const VALID_DIFFICULTIES = ['Standard', 'Conceptual', 'Board Exam'] as const;

type GradeOption = (typeof VALID_GRADES)[number];
type SubjectOption = (typeof VALID_SUBJECTS)[number];
type DifficultyOption = (typeof VALID_DIFFICULTIES)[number];

interface GeneratedQuestion {
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  topicTag: string;
  scenarioId?: string;
  scenarioTitle?: string;
  scenarioText?: string;
}

interface GeneratedSubjectiveQuestion {
  prompt: string;
  suggestedAnswer: string;
  marks: number;
  topicTag: string;
  orPrompt?: string;
  orSuggestedAnswer?: string;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const NETLIFY_DEADLINE_MS = 8200;

class FunctionTimeoutError extends Error {
  constructor() {
    super('Generation timed out before Netlify 10-second limit.');
    this.name = 'FunctionTimeoutError';
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new FunctionTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const startedAt = Date.now();

  try {
    const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
      return jsonResponse({ error: 'GEMINI_API_KEY is not configured on Netlify.' }, 500);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const grade = body.grade as GradeOption;
    const subject = body.subject as SubjectOption;
    const difficulty = (VALID_DIFFICULTIES.includes(body.difficulty as DifficultyOption)
      ? body.difficulty
      : 'Standard') as DifficultyOption;
    const rawTopic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 500) : '';

    const rawCount = body.questionCount === undefined ? 10 : Number(body.questionCount);
    const questionCount = Number.isInteger(rawCount)
      ? Math.min(Math.max(rawCount, 0), 50)
      : 10;

    const rawShortCount = Number(body.shortQuestionCount);
    const shortQuestionCount = Number.isInteger(rawShortCount)
      ? Math.min(Math.max(rawShortCount, 0), 25)
      : 0;

    const rawLongCount = Number(body.longQuestionCount);
    const longQuestionCount = Number.isInteger(rawLongCount)
      ? Math.min(Math.max(rawLongCount, 0), 15)
      : 0;

    const includeShortOr = body.includeShortOr === true;
    const includeLongOr = body.includeLongOr === true;

    const rawShortMarks = Number(body.shortMarks);
    const shortMarks = Number.isFinite(rawShortMarks) && rawShortMarks >= 1 && rawShortMarks <= 10
      ? Math.round(rawShortMarks * 100) / 100
      : 3;

    const rawLongMarks = Number(body.longMarks);
    const longMarks = Number.isFinite(rawLongMarks) && rawLongMarks >= 1 && rawLongMarks <= 25
      ? Math.round(rawLongMarks * 100) / 100
      : 8;

    const longMarksList: number[] = Array.isArray(body.longMarksList)
      ? body.longMarksList
          .map((v: unknown) => Number(v))
          .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 25)
          .map((n: number) => Math.round(n * 100) / 100)
          .slice(0, longQuestionCount)
      : [];

    const rawFbiseExclusionClause =
      typeof body.fbiseExclusionClause === 'string'
        ? body.fbiseExclusionClause.trim().slice(0, 2600)
        : '';

    const mcqGenerationMode =
      body.mcqGenerationMode === 'general_only' || body.mcqGenerationMode === 'scenario_set'
        ? body.mcqGenerationMode
        : undefined;
    const rawScenarioIndex = Number(body.scenarioIndex);
    const scenarioIndex =
      Number.isInteger(rawScenarioIndex) && rawScenarioIndex >= 1 && rawScenarioIndex <= 30
        ? rawScenarioIndex
        : 1;
    const rawScenarioPassage =
      typeof body.scenarioPassage === 'string' ? body.scenarioPassage.trim().slice(0, 1600) : '';
    const rawScenarioTitle =
      typeof body.scenarioTitle === 'string' ? body.scenarioTitle.trim().slice(0, 160) : '';
    const needsNewScenarioSchema =
      mcqGenerationMode === 'scenario_set' && questionCount > 0 && !rawScenarioPassage;

    if (!VALID_GRADES.includes(grade)) {
      return jsonResponse({ error: 'Invalid grade. Choose 9th, 10th, 1st A, or 2nd Year.' }, 400);
    }
    if (!VALID_SUBJECTS.includes(subject)) {
      return jsonResponse({ error: 'Invalid subject selected for FBISE / NBF curriculum.' }, 400);
    }
    if (questionCount + shortQuestionCount + longQuestionCount < 1) {
      return jsonResponse({ error: 'Please request at least 1 MCQ, Short Question, or Long Question.' }, 400);
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const board = body.board === 'punjab_ptb' ? 'punjab_ptb' : 'fbise_nbf';
    const isPunjab = board === 'punjab_ptb';

    const gradeCurriculumLabel = isPunjab
      ? grade === '9th'
        ? '9th Class (SSC-I — Punjab Board BISE / Punjab Textbook Board PTB)'
        : grade === '10th'
          ? '10th Class (SSC-II — Punjab Board BISE / Punjab Textbook Board PTB)'
          : grade === '1st A'
            ? '11th Class / 1st Year (HSSC-I — Punjab Board BISE / Punjab Textbook Board PTB Book I & III)'
            : '12th Class / 2nd Year (HSSC-II — Punjab Board BISE / Punjab Textbook Board PTB Book II & Mr. Chips)'
      : grade === '9th'
        ? '9th Class (SSC-I — Federal Board FBISE / National Book Foundation NBF)'
        : grade === '10th'
          ? '10th Class (SSC-II — Federal Board FBISE / National Book Foundation NBF)'
          : grade === '1st A'
            ? '1st Year / 1st A (HSSC-I — Federal Board FBISE / National Book Foundation NBF)'
            : '2nd Year (HSSC-II — Federal Board FBISE / National Book Foundation NBF)';

    const rawSelectedChapters = Array.isArray(body.selectedChapters)
      ? body.selectedChapters
          .filter((item: unknown): item is string => typeof item === 'string')
          .map((item: string) => item.trim().slice(0, 120))
          .filter((item: string) => item.length > 0)
          .slice(0, 30)
      : [];

    const rawSyllabusChapters = Array.isArray(body.syllabusChapters)
      ? body.syllabusChapters
          .filter((item: unknown): item is string => typeof item === 'string')
          .map((item: string) => item.trim().slice(0, 120))
          .filter((item: string) => item.length > 0)
          .slice(0, 30)
      : [];

    const boardShortName = isPunjab
      ? 'Punjab Board (BISE / PTB - PCTB)'
      : 'Federal Board (FBISE / NBF)';

    const normalizeChapterKey = (val: string): string =>
      val
        .toLowerCase()
        .replace(/^(?:chapter|ch\.?|unit|lesson)\s*\d+\s*[:.\-–—]?\s*/i, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

    const selectedChapterEntries = rawSelectedChapters.map((name) => ({
      raw: name,
      key: normalizeChapterKey(name),
    }));
    const selectedChapterKeySet = new Set(
      selectedChapterEntries.map((entry) => entry.key).filter(Boolean),
    );
    const unselectedChapters =
      rawSelectedChapters.length > 0
        ? rawSyllabusChapters.filter((ch) => {
            const key = normalizeChapterKey(ch);
            return Boolean(key) && !selectedChapterKeySet.has(key);
          })
        : [];
    const unselectedChapterEntries = unselectedChapters.map((name) => ({
      raw: name,
      key: normalizeChapterKey(name),
    }));

    const nbfChaptersClause =
      rawSelectedChapters.length === 0 && rawSyllabusChapters.length > 0
        ? `Official ${boardShortName} Units for ${grade} ${subject} (use ONLY these units): ${rawSyllabusChapters.join(' | ')}.`
        : '';

    const excludedChaptersClause =
      rawSelectedChapters.length > 0 && unselectedChapters.length > 0
        ? `STRICTLY FORBIDDEN / UNSELECTED CHAPTERS (ZERO QUESTIONS ALLOWED): The user intentionally did NOT select these chapters — NEVER ask any MCQ, Scenario, Short Question, Long Question, or OR choice from: ${unselectedChapters.join(' | ')}.`
        : '';

    const topicClause =
      rawSelectedChapters.length > 0
        ? `STRICT SELECTED CHAPTERS ONLY (${rawSelectedChapters.length} unit${rawSelectedChapters.length === 1 ? '' : 's'} allowed from ${boardShortName}): Generate EVERY question EXCLUSIVELY from ONLY these selected chapters/units and distribute evenly across them: ${rawSelectedChapters.join(' | ')}. Set each item's "topicTag" to the EXACT chapter name from this allowed list.${rawTopic ? ` Focus summary: "${rawTopic}".` : ''}`
        : rawTopic
          ? `Focus specifically on the ${boardShortName} unit or topic: "${rawTopic}".`
          : !isPunjab && subject === 'English'
            ? `Follow the official FBISE Assessment Framework competencies for ${gradeCurriculumLabel} English (SLO grammar & literary devices, unseen prose comprehension passage, poetry stanza analysis, applied grammar/correction, and formal writing tasks) rather than rote chapter recall.`
            : !isPunjab && subject === 'Urdu'
              ? `فیڈرل بورڈ اسیسمنٹ فریم ورک (${gradeCurriculumLabel} اردو) کے مطابق غیر درسی نثری تفہیمِ عبارت، شعری تفہیم، قواعد، علمِ بیان و محاورات اور خط/درخواست/مضمون پر مبنی پرچہ تیار کریں — اسباق کی کہانی کے رٹے والے سوالات ہرگز نہ بنائیں۔`
              : `Cover high-yield units ONLY from the official ${boardShortName} textbook for ${gradeCurriculumLabel} ${subject}.`;

    const languageRule =
      subject === 'Urdu'
        ? `IMPORTANT: Because the subject is Urdu, write EVERY MCQ, option, short question, long question, and model answer in clean, accurate Urdu script (اردو) aligned with the ${boardShortName} Urdu framework.`
        : `Ensure accurate ${boardShortName} curriculum facts, terminology, definitions, or formulas for both Science and Arts/Humanities streams.`;

    const mathNotationRule =
      subject === 'Math' ||
      subject === 'General Math' ||
      subject === 'Physics' ||
      subject === 'Chemistry' ||
      subject === 'General Science'
        ? 'MATHEMATICAL NOTATION RULE (STRICT MICROSOFT WORD / CAMBRIDGE LATEX): Format EVERY mathematical expression, equation, variable with exponent/subscript, fraction, radical, inequality, derivative, integral, limit, summation, matrix, determinant, vector, set expression, Greek symbol, angle, and chemical equation in valid LaTeX wrapped in $...$ (inline) or $$...$$ (display) inside JSON strings (double-escaped like "\\\\dfrac{\\\\dd y}{\\\\dd x}"). Always use professional math symbols and operators: \\dfrac{a}{b} for stacked fractions, \\sqrt{x} and \\sqrt[n]{x} for radicals, \\pm / \\mp / \\times / \\div / \\cdot for arithmetic operators, \\leqslant / \\geqslant / \\neq / \\approx / \\equiv / \\propto for relations, \\in / \\notin / \\subset / \\subseteq / \\cup / \\cap / \\emptyset / \\forall / \\exists / \\Rightarrow / \\Leftrightarrow / \\therefore for sets and logic, \\dd for upright differentials ($\\dfrac{\\dd y}{\\dd x}$, $\\int_{a}^{b} f(x)\\,\\dd x$), \\sum_{k=1}^{n}, \\lim_{x \\to 0}, \\partial, \\infty for calculus/series, \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} and \\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} for matrices/determinants, \\begin{cases}...\\end{cases} for piecewise functions, \\ee for Euler constant, \\ii for imaginary unit, \\RR / \\NN / \\ZZ / \\QQ / \\CC for number sets ($x \\in \\RR$), \\vecb{F} / \\mat{A} for vectors/matrices, ^{\\\\circ} for degrees, and upright \\ln / \\lg / \\sin / \\cos / \\tan / \\arcsin / \\arccos / \\arctan. NEVER output raw ASCII math like x^2, dy/dx, <=, >=, !=, +-, *, sqrt(x), or a/b outside $...$ delimiters.'
        : '';

    const subjectStyleRule =
      subject === 'Physics' ||
      subject === 'Chemistry' ||
      subject === 'Biology' ||
      subject === 'Computer Science' ||
      subject === 'General Science'
        ? `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} SLO-based model papers — Section-B short questions must test conceptual reasoning, definitions/laws with formulas or biological mechanisms, and short calculations/code/diagrams; Section-C long questions (${longMarks} marks) should follow the board two-part or structured style (e.g. "(a) ... (b) ..." combining theory/mechanism with analytical, numerical, or application sub-parts when appropriate).`
        : subject === 'Math' || subject === 'General Math'
          ? `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} model papers — include exact LaTeX equations/proofs/theorems and multi-step numerical/algebraic problem solving appropriate for ${longMarks}-mark Section-C questions and ${shortMarks}-mark Section-B parts.`
          : subject === 'English'
            ? !isPunjab
              ? `SUBJECT PAPER STYLE (${grade} English — FBISE ASSESSMENT FRAMEWORK): Strictly follow FBISE Competency-Based English Model Paper (NEVER ask rote textbook lesson-story trivia): (1) Section-A MCQs MUST test SLO grammar & literary competence (parts of speech, noun/adjective/adverb/prepositional phrases & clauses, conditionals, active/passive, direct/indirect narration, transitional devices, figures of speech, contextual vocabulary). (2) Section-B Short Questions MUST begin with a cohesive UNSEEN PROSE COMPREHENSION PASSAGE embedded in the first part (labeled [UNSEEN PASSAGE]) followed by comprehension/inference/vocabulary questions, plus a short POETRY STANZA comprehension (paraphrase/theme/poetic devices) and Applied Grammar/Sentence Correction/Punctuation parts. (3) Section-C Long Questions (${longMarks} marks) MUST test structured composition with OR choice: Formal Letter/Application/Report, Narrative/Expository Essay, and Dialogue/Précis/Translation.`
              : `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} model papers — MCQs on vocabulary, grammar, and textual comprehension; Section-B short parts on reading/stanza comprehension, literary devices, and grammar; Section-C long questions (${longMarks} marks) on structured composition (essay, formal letter/application, report, or critical literary analysis).`
            : subject === 'Urdu'
              ? !isPunjab
                ? `SUBJECT PAPER STYLE (${grade} Urdu — FBISE ASSESSMENT FRAMEWORK): فیڈرل بورڈ اردو ماڈل پیپر کے اسیسمنٹ فریم ورک کی مکمل پابندی کریں (سبق کی کہانی کے رٹے والے سوالات ہرگز نہ بنائیں)۔ تمام سوالات و جوابات معیاری اردو رسم الخط میں لکھیں: (1) حصہ معروضی: قواعد، مطابقت، مرکبات، علمِ بیان (تشبیہ، استعارہ، تلمیح، کنایہ)، علمِ بدیع، اصنافِ سخن اور محاورات؛ (2) حصہ دوم مختصر سوالات: ابتدا میں ایک مختصر غیر درسی نثری پیراگراف [تفہیمِ عبارت] مع تفہیمی سوالات، نظم و غزل کے اشعار کی تفہیم و مرکزی خیال اور عملی قواعد؛ (3) حصہ سوم تفصیلی سوالات (${longMarks} نمبر): اقتباس کی تشریح مع سیاق و سباق، اشعار کی تشریح، خط/درخواست/مکالمہ/روداد، تلخیص اور مضمون نویسی۔`
                : `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} Urdu model papers — write all stems in Urdu script covering حصہ معروضی (معروضی سوالات), حصہ دوم مختصر سوالات / تشریح اشعار و نثر / قواعد, and حصہ سوم مضمون، خط/درخواست یا تفصیلی سوالات.`
              : subject === 'Islamiat' || subject === 'Islamic Studies' || subject === 'Pakistan Studies'
                ? `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} model papers — base Section-B short parts on concise SLO concepts, Quranic/Hadith or historical/constitutional analysis, and Section-C long questions (${longMarks} marks) on comprehensive analytical answers.`
                : `SUBJECT PAPER STYLE (${grade} ${subject}): Match authentic ${boardShortName} Arts & Humanities model papers — prioritize SLO Cognitive Balance (Understanding, Analytical Reasoning, and Pakistan/Real-World Case Application rather than rote memorization) with concise concepts in Section-B and structured ${longMarks}-mark analytical essays in Section-C.`;

    const boardLockRule = isPunjab
      ? rawSelectedChapters.length > 0
        ? 'STRICT SYLLABUS LOCK (PUNJAB BOARD PTB / PCTB / PECTAA — SELECTED CHAPTERS ONLY): Use ONLY the official Punjab Textbook Board (PTB / PCTB / PECTAA) content for the user-selected chapters ONLY. NEVER include Federal Board (NBF) units or any unselected chapter.'
        : 'STRICT SYLLABUS LOCK (PUNJAB BOARD PTB / PCTB / PECTAA ONLY): Use ONLY the official Punjab Curriculum and Textbook Board (PTB / PCTB / PECTAA) textbooks prescribed by Punjab BISE Boards (Lahore, Rawalpindi, Multan, Gujranwala, Faisalabad, Sargodha, Bahawalpur). Follow ONLY the Punjab Board unit sequence provided in syllabusChapters across Sciences (Physics, Chemistry, Biology, Math, Computer Science), Compulsory subjects (English, Urdu, Islamiat, Pakistan Studies), and Arts/Humanities. For 11th/1st Year English use Book I & Book III Plays/Poems; for 12th English use Book II & Goodbye Mr. Chips; for 10th Computer Science use C Language; for 9th Computer Science use Computer Science & Entrepreneurship; for 11th/12th Computer Science use PTB IT/Database & C Language. NEVER use Federal Board National Book Foundation (NBF) chapters.'
      : rawSelectedChapters.length > 0
        ? 'STRICT SYLLABUS LOCK (FEDERAL BOARD NBF — SELECTED CHAPTERS ONLY): Use ONLY the official National Book Foundation (NBF / FBISE Islamabad) SLO-based content for the user-selected chapters ONLY. NEVER include Punjab Board (PTB) units or any unselected NBF chapter.'
        : 'STRICT SYLLABUS LOCK (FEDERAL BOARD NBF ONLY): Use ONLY the new National Book Foundation (NBF / FBISE Islamabad) SLO-based textbook units. NEVER generate questions from Punjab Textbook Board (PTB / PCTB), Sindh Board, or old pre-SNC syllabi (for example, in 11th/1st Year English NEVER use "Button, Button", "Clearing in the Sky", "Dark They Were", "Responsibilities of Youth", "His First Flight", "Good Timber", or "Mr. Chips" — use ONLY the official NBF units like Family Values in Pakistan, Shooting Stars, The Wind, Butterflies, Clean Water and Sanitation, The Darkling Thrush, World Heritage Sites in Pakistan, Social Media, Sunshine After Rain, The Small Woman, The Three Questions, Break Break Break, Blow Blow Thou Winter Wind, Choice of a Profession, The Ninny, Fourteen, The Last Leaf).';

    const fbiseCoreBaselineRule = !isPunjab
      ? rawFbiseExclusionClause ||
        'FBISE ASSESSMENT FRAMEWORK RULE: Include ONLY "Summative for Theory" (or "Summative for Theory and PBA") SLOs. Strictly EXCLUDE Formative-only topics, practical lab-only PBA skills (Domain N/G/X lab bench tasks, vernier calipers/screw gauge handling, titration practicals; in 9th Chemistry NEVER ask from Empirical Data Collection, Separation Techniques, Qualitative Analysis, or Chromatography unless explicitly selected), speaking/oral drills in English/Urdu, and separate Tarjuma-tul-Quran chapters in Islamiat.'
      : '';

    const longMarksDesc =
      longMarksList.length > 0
        ? `marks per question in order: [${longMarksList.join(', ')}] (match depth & sub-parts such as "(a) ... (b) ..." cleanly to each question's marks)`
        : `${longMarks} marks each`;

    const sectionRequirements: string[] = [];
    if (questionCount > 0) {
      if (mcqGenerationMode === 'scenario_set' && rawScenarioPassage) {
        sectionRequirements.push(
          `- "questions": Using strictly the GIVEN SCENARIO PASSAGE below, generate exactly ${questionCount} new MCQ directly based on that scenario (with 4 distinct options without "A)" prefix, accurate correctIndex 0-3, 1-sentence explanation, and topicTag). Do NOT repeat already-generated prompts.\nGIVEN SCENARIO (${rawScenarioTitle || `Scenario ${scenarioIndex}`}): "${rawScenarioPassage}"`,
        );
      } else if (mcqGenerationMode === 'scenario_set') {
        sectionRequirements.push(
          `- "scenarioTitle": Concise 3-6 word topic title for Scenario #${scenarioIndex} (distinct from any already-covered topics).\n- "scenarioText": Write ONE authentic FBISE 50/50 Pattern Scenario / Real-World Context / Experimental Data / Problem Stimulus (3-5 crisp sentences with specific numerical values, measurements, reaction/circuit details, or data from ${boardShortName} ${grade} ${subject}).\n- "questions": Generate exactly ${questionCount} linked MCQs strictly based on "scenarioText" (progressing from comprehension to calculation/application/analysis of the scenario), each with 4 distinct options (without "A)" prefix), accurate correctIndex (0-3), 1-sentence explanation, and topicTag. Keep each MCQ stem concise—do NOT repeat the full scenario passage inside each question.`,
        );
      } else if (mcqGenerationMode === 'general_only') {
        sectionRequirements.push(
          `- "questions": Generate exactly ${questionCount} standalone General Section-A MCQs (conceptual, factual, formula, or numerical textbook SLO MCQs). Every MCQ MUST be completely self-contained without needing a shared multi-question passage, with 4 distinct options (without "A)" prefix), accurate correctIndex (0-3), 1-sentence explanation, and topicTag.`,
        );
      } else {
        sectionRequirements.push(
          `- "questions": Generate exactly ${questionCount} rigorous exam MCQs, each with 4 distinct options (without "A)" prefix), accurate correctIndex (0-3), 1-2 sentence explanation, and topicTag.`,
        );
      }
    } else {
      sectionRequirements.push('- "questions": Return an empty array [].');
    }

    if (questionCount + shortQuestionCount + longQuestionCount > 0) {
      sectionRequirements.push(
        'SPEED & CONCISENESS RULE: Keep explanations crisp (1 sentence, <= 18 words), short answers concise (2-4 lines, <= 50 words), and long answers focused marking-scheme key points (<= 90 words) so JSON stays clean and fast.',
      );
    }

    if (shortQuestionCount > 0) {
      sectionRequirements.push(
        includeShortOr
          ? `- "shortQuestions": Generate exactly ${shortQuestionCount} ${boardShortName} Short Answer Questions (${shortMarks} marks each, concise 2–4 line textbook answer). For EVERY short question, provide BOTH primary "prompt" ("suggestedAnswer") AND distinct alternative "orPrompt" ("orSuggestedAnswer") for an "OR" choice, plus "topicTag".`
          : `- "shortQuestions": Generate exactly ${shortQuestionCount} ${boardShortName} Short Answer Questions (${shortMarks} marks each, concise 2–4 line textbook answer), with "prompt", concise marking-scheme "suggestedAnswer", and "topicTag".`,
      );
    } else {
      sectionRequirements.push('- "shortQuestions": Return an empty array [].');
    }

    if (longQuestionCount > 0) {
      sectionRequirements.push(
        includeLongOr
          ? `- "longQuestions": Generate exactly ${longQuestionCount} ${boardShortName} Board-standard Long / Descriptive Questions (${longMarksDesc}, detailed analytical, numerical, or essay question). For EVERY long question, provide BOTH a primary "prompt" (with "suggestedAnswer") AND a distinct alternative "orPrompt" (with "orSuggestedAnswer") from the syllabus so students get an "OR" (ya yeh / ya woh) choice on each question, plus "topicTag".`
          : `- "longQuestions": Generate exactly ${longQuestionCount} ${boardShortName} Board-standard Long / Descriptive Questions (${longMarksDesc}, detailed analytical, numerical, or essay question), with a clear "prompt", structured marking-points "suggestedAnswer", and "topicTag".`,
      );
    } else {
      sectionRequirements.push('- "longQuestions": Return an empty array [].');
    }

    const fbiseMcqCognitiveRule =
      mcqGenerationMode === 'general_only'
        ? 'FBISE GENERAL SECTION-A RULE: Generate ONLY independent standalone textbook SLO MCQs (definitions, laws, conceptual application, crisp numericals). Never mention "refer to the scenario".'
        : mcqGenerationMode === 'scenario_set'
          ? 'FBISE 50/50 SCENARIO SET RULE: All 4 questions MUST directly depend on and test the provided scenario (concept, calculation/application, inference/reasoning). Ensure each of the 4 MCQs tests a distinct angle of the same scenario.'
          : !isPunjab && questionCount >= 10
            ? 'FBISE 2026-27 MCQ COGNITIVE MIX: Make ~30% of Section-A MCQs stimulus, experimental/real-world scenario, data-interpretation, or conceptual application based, and ~70% crisp direct conceptual/numerical/factual textbook SLO MCQs.'
            : '';

    const prompt = [
      `Create a structured assessment paper strictly aligned with the ${boardShortName} textbook curriculum:`,
      `- Examination Board & Textbook: ${boardShortName}`,
      `- Academic Level: ${gradeCurriculumLabel}`,
      `- Subject: ${subject}`,
      `- Difficulty Tier: ${difficulty}`,
      `- Syllabus Focus: ${topicClause}`,
      ...(excludedChaptersClause ? [`- ${excludedChaptersClause}`] : []),
      ...(nbfChaptersClause ? [`- ${nbfChaptersClause}`] : []),
      '',
      'Required Paper Sections:',
      ...sectionRequirements,
      '',
      'Quality Rules:',
      `1. Align terminology, formulas, units, definitions, dates, and concepts strictly with the ${boardShortName} curriculum.`,
      '2. Avoid ambiguous "All of the above" or "None of the above" MCQ options unless strictly appropriate.',
      `3. ${languageRule}`,
      `4. ${subjectStyleRule}`,
      `5. ${boardLockRule}`,
      ...(mathNotationRule ? [`6. ${mathNotationRule}`] : []),
      ...(fbiseCoreBaselineRule ? [`${mathNotationRule ? 7 : 6}. ${fbiseCoreBaselineRule}`] : []),
      ...(fbiseMcqCognitiveRule ? [`- ${fbiseMcqCognitiveRule}`] : []),
      ...(Array.isArray(body.avoidPrompts) && body.avoidPrompts.length > 0
        ? [
            `- Do NOT repeat or paraphrase any of these already-generated stems: ${body.avoidPrompts
              .filter((item: unknown): item is string => typeof item === 'string')
              .map((item: string) => item.trim().slice(0, 75))
              .filter(Boolean)
              .slice(0, 35)
              .join(' | ')}`,
          ]
        : []),
    ].join('\n');

    const selectedScopeGuard =
      rawSelectedChapters.length > 0
        ? ` CRITICAL SCOPE LOCK: Restrict 100% of questions exclusively to ONLY these user-selected chapters: [${rawSelectedChapters.join(' | ')}]. Any question from any other chapter is strictly forbidden.`
        : '';

    const systemInstruction = (
      isPunjab
        ? 'You are a senior Punjab Board (BISE Lahore / Rawalpindi) paper setter specializing in Punjab Textbook Board (PTB / PCTB) textbooks across Sciences, Compulsory subjects, and Arts/Humanities for 9th, 10th, 1st Year (11th), and 2nd Year (12th). Return strictly valid JSON matching the schema.'
        : 'You are a senior Federal Board (FBISE, Islamabad) paper setter specializing in National Book Foundation (NBF) SLO-based textbooks across Sciences, Compulsory subjects, and Arts/Humanities for 9th (SSC-I), 10th (SSC-II), 1st Year / 1st A (HSSC-I), and 2nd Year (HSSC-II). Return strictly valid JSON matching the schema.'
    ) + selectedScopeGuard;

    const topicTagDescription =
      rawSelectedChapters.length > 0
        ? `Exact chapter name strictly from the selected list: ${rawSelectedChapters.join(' | ')}`
        : 'Chapter or topic name.';

    const modelsToTry = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;
    let response;
    let lastApiErr: unknown = null;
    const modelErrorDetails: string[] = [];
    let timedOut = false;
    let anyMinuteQuotaHit = false;
    let anyDailyQuotaHit = false;
    let bestRetryAfterSeconds: number | null = null;

    const extractCompactErrorDetail = (raw: string): string => {
      const noKey = raw
        .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[KEY]')
        .replace(/AQ\.[0-9A-Za-z._-]{15,}/g, '[KEY]');
      const compact = noKey
        .replace(/You exceeded your current quota, please check your plan and billing details\.?/gi, '')
        .replace(/For more information on this error, head to:\s*https?:\/\/\S+/gi, '')
        .replace(/To monitor your current usage, head to:\s*https?:\/\/\S+/gi, '')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/\\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return compact.slice(0, 200);
    };

    const parseRetryAfterSeconds = (raw: string): number | null => {
      const matchRetryIn = raw.match(/retry in\s*([\d.]+)\s*s/i);
      if (matchRetryIn?.[1]) {
        const parsed = Math.ceil(Number(matchRetryIn[1]));
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      const matchDelay = raw.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
      if (matchDelay?.[1]) {
        const parsed = Math.ceil(Number(matchDelay[1]));
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      return null;
    };

    for (const modelName of modelsToTry) {
      const remainingMs = NETLIFY_DEADLINE_MS - (Date.now() - startedAt);
      if (remainingMs < 1500) {
        timedOut = true;
        break;
      }
      const attemptTimeoutMs =
        modelName === 'gemini-3.1-flash-lite' ? Math.min(remainingMs, 6400) : remainingMs;

      try {
        response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              ...(modelName === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  suggestedTitle: {
                    type: Type.STRING,
                    description: 'Concise descriptive assessment title (max 100 characters).',
                  },
                  ...(needsNewScenarioSchema
                    ? {
                        scenarioTitle: {
                          type: Type.STRING,
                          description: 'Short 3-6 word title for this scenario set.',
                        },
                        scenarioText: {
                          type: Type.STRING,
                          description: '3-5 sentence curriculum-aligned scenario / experimental / case-study passage shared across the 4 linked MCQs.',
                        },
                      }
                    : {}),
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        prompt: {
                          type: Type.STRING,
                          description: 'The MCQ stem.',
                        },
                        options: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                          description: 'Exactly 4 answer choices.',
                        },
                        correctIndex: {
                          type: Type.INTEGER,
                          description: 'Zero-based index (0 to 3) of the correct option.',
                        },
                        explanation: {
                          type: Type.STRING,
                          description: 'Crisp 1-sentence academic explanation (max 25 words).',
                        },
                        topicTag: {
                          type: Type.STRING,
                          description: topicTagDescription,
                        },
                      },
                      required: ['prompt', 'options', 'correctIndex', 'explanation', 'topicTag'],
                    },
                  },
                  shortQuestions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        prompt: {
                          type: Type.STRING,
                          description: 'Short answer question prompt.',
                        },
                        suggestedAnswer: {
                          type: Type.STRING,
                          description: 'Concise 2-4 line marking-scheme answer.',
                        },
                        ...(includeShortOr
                          ? {
                              orPrompt: {
                                type: Type.STRING,
                                description: 'Distinct alternative OR short question prompt.',
                              },
                              orSuggestedAnswer: {
                                type: Type.STRING,
                                description: 'Concise 2-4 line marking-scheme answer for the OR prompt.',
                              },
                            }
                          : {}),
                        topicTag: {
                          type: Type.STRING,
                          description: topicTagDescription,
                        },
                      },
                      required: includeShortOr
                        ? ['prompt', 'suggestedAnswer', 'orPrompt', 'orSuggestedAnswer', 'topicTag']
                        : ['prompt', 'suggestedAnswer', 'topicTag'],
                    },
                  },
                  longQuestions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        prompt: {
                          type: Type.STRING,
                          description: 'Long / descriptive question prompt.',
                        },
                        suggestedAnswer: {
                          type: Type.STRING,
                          description: 'Concise structured key points / solution outline.',
                        },
                        ...(includeLongOr
                          ? {
                              orPrompt: {
                                type: Type.STRING,
                                description: 'Distinct alternative OR long/descriptive question prompt.',
                              },
                              orSuggestedAnswer: {
                                type: Type.STRING,
                                description: 'Concise structured key points for the OR prompt.',
                              },
                            }
                          : {}),
                        topicTag: {
                          type: Type.STRING,
                          description: topicTagDescription,
                        },
                      },
                      required: includeLongOr
                        ? ['prompt', 'suggestedAnswer', 'orPrompt', 'orSuggestedAnswer', 'topicTag']
                        : ['prompt', 'suggestedAnswer', 'topicTag'],
                    },
                  },
                },
                required: needsNewScenarioSchema
                  ? ['suggestedTitle', 'scenarioTitle', 'scenarioText', 'questions', 'shortQuestions', 'longQuestions']
                  : ['suggestedTitle', 'questions', 'shortQuestions', 'longQuestions'],
              },
            },
          }),
          attemptTimeoutMs,
        );
        if (response) break;
      } catch (apiErr) {
        if (apiErr instanceof FunctionTimeoutError) {
          timedOut = true;
          break;
        }
        lastApiErr = apiErr;
        const msg = apiErr instanceof Error ? apiErr.message : String(apiErr);
        modelErrorDetails.push(`${modelName}: ${extractCompactErrorDetail(msg)}`);
        const isQuotaOrRate =
          msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
        if (isQuotaOrRate) {
          const retrySec = parseRetryAfterSeconds(msg);
          if (retrySec !== null) {
            bestRetryAfterSeconds =
              bestRetryAfterSeconds === null ? retrySec : Math.min(bestRetryAfterSeconds, retrySec);
          }
          const isZero = /limit\s*[:=]\s*['"]?0\b|"quotaValue"\s*:\s*"0"/i.test(msg);
          const isDaily = /perday|per_day|requests_per_day|\brpd\b/i.test(msg);
          if (isZero || isDaily) {
            anyDailyQuotaHit = true;
          } else {
            anyMinuteQuotaHit = true;
          }
        }
        const isTransient =
          msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
        const isModelNotFound = msg.includes('404') || msg.includes('NOT_FOUND');
        if (isQuotaOrRate || isTransient || isModelNotFound) {
          continue;
        }
        if (
          msg.includes('API_KEY_INVALID') ||
          msg.includes('API key not valid') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('403')
        ) {
          return jsonResponse(
            {
              error:
                'GEMINI_API_KEY on Netlify appears invalid or lacks permission. Please verify your Gemini API key in Netlify Environment variables and redeploy.',
            },
            403,
          );
        }
        throw apiErr;
      }
    }

    if (timedOut && !response) {
      return jsonResponse(
        {
          error:
            'AI batch exceeded Netlify 10-second limit; automatically retrying with a smaller batch.',
        },
        504,
      );
    }

    if (!response) {
      const lastMsg = lastApiErr instanceof Error ? lastApiErr.message : String(lastApiErr ?? '');
      const combinedDetails = modelErrorDetails.join(' | ').slice(0, 420);
      if (anyMinuteQuotaHit || anyDailyQuotaHit || lastMsg.includes('429') || lastMsg.includes('RESOURCE_EXHAUSTED') || lastMsg.includes('quota')) {
        // Only classify as non-retryable daily exhaustion if NO model hit a recoverable per-minute limit
        const isEffectiveDaily = !anyMinuteQuotaHit && anyDailyQuotaHit;
        const isZeroQuota =
          isEffectiveDaily &&
          (/limit\s*[:=]\s*['"]?0\b/i.test(lastMsg) ||
            /"quotaValue"\s*:\s*"0"/i.test(lastMsg) ||
            /limit\s*[:=]\s*['"]?0\b/i.test(combinedDetails));
        const reasonSuffix = combinedDetails ? ` (${combinedDetails})` : '';
        return jsonResponse(
          {
            quotaScope: isEffectiveDaily ? 'daily' : 'minute',
            ...(bestRetryAfterSeconds !== null ? { retryAfterSeconds: bestRetryAfterSeconds } : {}),
            error: isZeroQuota
              ? `This Google project has 0 free Gemini quota (make sure you create a key in a NEW project at aistudio.google.com/apikey or enable billing).${reasonSuffix}`
              : isEffectiveDaily
                ? `Daily AI free-tier request limit reached for today on this Google project. Create a key in a NEW project at aistudio.google.com/apikey or wait for daily reset.${reasonSuffix}`
                : `AI per-minute rate limit reached temporarily. Waiting automatically before resuming...${reasonSuffix}`,
          },
          429,
        );
      }
      return jsonResponse(
        {
          error:
            'Google AI servers are temporarily busy (high demand). Please wait 15–30 seconds and click Generate again, or add questions manually below.',
        },
        503,
      );
    }

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return jsonResponse({ error: 'Model returned an empty response.' }, 502);
    }

    const cleanedText = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsed: {
      suggestedTitle?: string;
      scenarioTitle?: string;
      scenarioText?: string;
      questions?: Array<{
        prompt?: string;
        options?: string[];
        correctIndex?: number;
        explanation?: string;
        topicTag?: string;
      }>;
      shortQuestions?: Array<{
        prompt?: string;
        suggestedAnswer?: string;
        orPrompt?: string;
        orSuggestedAnswer?: string;
        topicTag?: string;
      }>;
      longQuestions?: Array<{
        prompt?: string;
        suggestedAnswer?: string;
        orPrompt?: string;
        orSuggestedAnswer?: string;
        topicTag?: string;
      }>;
    };
    try {
      parsed = JSON.parse(cleanedText) as typeof parsed;
    } catch {
      return jsonResponse({ error: 'AI returned incomplete JSON. Retrying batch...' }, 502);
    }

    const resolvedScenarioText =
      mcqGenerationMode === 'scenario_set'
        ? (rawScenarioPassage || String(parsed.scenarioText ?? '').trim()).slice(0, 1600)
        : '';
    const resolvedScenarioTitle =
      mcqGenerationMode === 'scenario_set'
        ? (
            rawScenarioTitle ||
            String(parsed.scenarioTitle ?? '').trim() ||
            `Scenario ${scenarioIndex}`
          ).slice(0, 160)
        : '';
    const resolvedScenarioId =
      mcqGenerationMode === 'scenario_set' && resolvedScenarioText
        ? `scen-${scenarioIndex}`
        : '';

    const matchesAnyChapter = (normText: string, entries: Array<{ raw: string; key: string }>): boolean => {
      if (!normText || entries.length === 0) return false;
      return entries.some(({ key }) => {
        if (!key) return false;
        if (normText === key) return true;
        if (normText.length >= 4 && key.length >= 4 && (normText.includes(key) || key.includes(normText))) {
          return true;
        }
        return false;
      });
    };

    const isFromUnselectedChapter = (
      topicTagRaw: string,
      promptText: string,
      orPromptText?: string,
    ): boolean => {
      if (rawSelectedChapters.length === 0 || unselectedChapterEntries.length === 0) {
        return false;
      }
      const normTag = normalizeChapterKey(topicTagRaw);
      const tagMatchesSelected = matchesAnyChapter(normTag, selectedChapterEntries);
      if (!tagMatchesSelected && matchesAnyChapter(normTag, unselectedChapterEntries)) {
        return true;
      }

      const combinedPromptNorm = normalizeChapterKey(
        `${promptText} ${orPromptText ?? ''}`,
      );
      if (!tagMatchesSelected) {
        const promptMentionsUnselected = unselectedChapterEntries.some(
          ({ key }) => key.length >= 10 && combinedPromptNorm.includes(key),
        );
        if (promptMentionsUnselected) {
          return true;
        }
      }
      return false;
    };

    const sanitizedQuestions: GeneratedQuestion[] = questionCount > 0
      ? (parsed.questions ?? [])
          .filter((q) => typeof q.prompt === 'string' && Array.isArray(q.options) && q.options.length >= 4)
          .filter(
            (q) =>
              !isFromUnselectedChapter(
                String(q.topicTag ?? ''),
                String(q.prompt ?? ''),
              ),
          )
          .slice(0, questionCount)
          .map((q) => {
            const opts = q.options!.slice(0, 4).map((opt) => String(opt).trim().slice(0, 300)) as [
              string,
              string,
              string,
              string,
            ];
            const idx = Number.isInteger(q.correctIndex) && q.correctIndex! >= 0 && q.correctIndex! <= 3
              ? q.correctIndex!
              : 0;
            return {
              prompt: String(q.prompt).trim().slice(0, 800),
              options: opts,
              correctIndex: idx,
              explanation: String(q.explanation ?? 'Verified curriculum answer.').trim().slice(0, 600),
              topicTag: String(q.topicTag ?? subject).trim().slice(0, 120),
              ...(resolvedScenarioText
                ? {
                    scenarioId: resolvedScenarioId,
                    scenarioTitle: resolvedScenarioTitle,
                    scenarioText: resolvedScenarioText,
                  }
                : {}),
            };
          })
      : [];

    const sanitizedShortQuestions: GeneratedSubjectiveQuestion[] = shortQuestionCount > 0
      ? (parsed.shortQuestions ?? [])
          .filter((q) => typeof q.prompt === 'string' && q.prompt.trim().length > 0)
          .filter(
            (q) =>
              !isFromUnselectedChapter(
                String(q.topicTag ?? ''),
                String(q.prompt ?? ''),
                typeof q.orPrompt === 'string' ? q.orPrompt : '',
              ),
          )
          .slice(0, shortQuestionCount)
          .map((q) => {
            const orPrompt = typeof q.orPrompt === 'string' ? q.orPrompt.trim().slice(0, 800) : '';
            const orSuggestedAnswer = typeof q.orSuggestedAnswer === 'string'
              ? q.orSuggestedAnswer.trim().slice(0, 1200)
              : '';
            return {
              prompt: String(q.prompt).trim().slice(0, 800),
              suggestedAnswer: String(q.suggestedAnswer ?? 'Refer to textbook explanation.').trim().slice(0, 1200),
              marks: shortMarks,
              topicTag: String(q.topicTag ?? subject).trim().slice(0, 120),
              ...(orPrompt ? { orPrompt } : {}),
              ...(orPrompt && orSuggestedAnswer ? { orSuggestedAnswer } : {}),
            };
          })
      : [];

    const sanitizedLongQuestions: GeneratedSubjectiveQuestion[] = longQuestionCount > 0
      ? (parsed.longQuestions ?? [])
          .filter((q) => typeof q.prompt === 'string' && q.prompt.trim().length > 0)
          .filter(
            (q) =>
              !isFromUnselectedChapter(
                String(q.topicTag ?? ''),
                String(q.prompt ?? ''),
                typeof q.orPrompt === 'string' ? q.orPrompt : '',
              ),
          )
          .slice(0, longQuestionCount)
          .map((q, idx) => {
            const orPrompt = typeof q.orPrompt === 'string' ? q.orPrompt.trim().slice(0, 1200) : '';
            const orSuggestedAnswer = typeof q.orSuggestedAnswer === 'string'
              ? q.orSuggestedAnswer.trim().slice(0, 2400)
              : '';
            const itemMarks = longMarksList[idx] ?? longMarks;
            return {
              prompt: String(q.prompt).trim().slice(0, 1200),
              suggestedAnswer: String(q.suggestedAnswer ?? 'Refer to textbook detailed answer.').trim().slice(0, 2400),
              marks: itemMarks,
              topicTag: String(q.topicTag ?? subject).trim().slice(0, 120),
              ...(orPrompt ? { orPrompt } : {}),
              ...(orPrompt && orSuggestedAnswer ? { orSuggestedAnswer } : {}),
            };
          })
      : [];

    if (
      sanitizedQuestions.length === 0 &&
      sanitizedShortQuestions.length === 0 &&
      sanitizedLongQuestions.length === 0
    ) {
      return jsonResponse({ error: 'Generated items fell outside selected chapters; retrying strictly within selected chapters.' }, 502);
    }

    const fallbackTitle = rawTopic
      ? `${grade} ${subject} — ${rawTopic}`
      : `${grade} ${subject} (${difficulty})`;

    return jsonResponse({
      title: (parsed.suggestedTitle || fallbackTitle).trim().slice(0, 140),
      questions: sanitizedQuestions,
      shortQuestions: sanitizedShortQuestions,
      longQuestions: sanitizedLongQuestions,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate paper.';
    console.error('Netlify paper generation error:', err);
    return jsonResponse({ error: message }, 500);
  }
}
