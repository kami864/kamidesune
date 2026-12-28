/*
 * 题炼 · AI 出题模块
 * 负责：构造命题提示词、调用 OpenAI 兼容接口、解析并校验 JSON。
 * 该文件不直接读写界面或本地存储，方便单独测试。
 */
(function () {
  'use strict';

  const TYPE_ORDER = ['single', 'multi', 'judge', 'fill', 'essay'];
  const TYPE_LABELS = { single: '单选题', multi: '多选题', judge: '判断题', fill: '填空题', essay: '大题' };
  const DIFFICULTY_LABELS = { easy: '简单', medium: '中等', hard: '困难' };
  const MAX_QUESTION_COUNT = 100;
  const MAX_BATCH_SIZE = 20;
  const ESSAY_BATCH_SIZE = 8;

  class AIError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = 'AIError';
      this.status = options.status || 0;
      this.code = options.code || 'AI_ERROR';
      this.detail = options.detail || '';
      this.rawContent = options.rawContent || '';
      this.retryable = Boolean(options.retryable);
      this.userMessage = options.userMessage || '';
    }
  }

  function localId(prefix) {
    try {
      if (globalThis.crypto?.randomUUID) return `${prefix}_${globalThis.crypto.randomUUID()}`;
    } catch {
      // ignore
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function normalizeTypeCounts(typeCounts, types = TYPE_ORDER) {
    if (!typeCounts || typeof typeCounts !== 'object' || Array.isArray(typeCounts)) return null;
    const allowed = TYPE_ORDER.filter((type) => types.includes(type));
    const quotas = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
    let total = 0;
    for (const type of allowed) {
      const value = Math.max(0, Math.floor(Number(typeCounts[type]) || 0));
      quotas[type] = value;
      total += value;
    }
    return total > 0 ? quotas : null;
  }

  function allocateTypes(count, types, typeCounts = null) {
    const allowed = TYPE_ORDER.filter((type) => types.includes(type));
    const quotas = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
    if (!allowed.length) return quotas;
    const fixed = normalizeTypeCounts(typeCounts, allowed);
    if (fixed) return fixed;
    const base = Math.floor(count / allowed.length);
    let remainder = count % allowed.length;
    for (const type of allowed) {
      quotas[type] = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    }
    return quotas;
  }

  function truncateText(text, max) {
    const value = String(text || '').replace(/\s+/g, ' ').trim();
    return value.length > max ? `${value.slice(0, max)}…` : value;
  }

  function normalizeQuestionCount(count) {
    return Math.max(1, Math.min(MAX_QUESTION_COUNT, Number(count) || 10));
  }

  function buildGenerationDescription({ material, fileName, prompt, subject, difficultyLabel, count }) {
    if (String(material || '').trim()) {
      return `根据课程文件「${truncateText(fileName || '未命名文件', 32)}」由 AI 生成，识别课程：${subject}。难度：${difficultyLabel}，共 ${count} 道题。`;
    }
    return `围绕「${truncateText(prompt, 38)}」由 AI 生成，难度：${difficultyLabel}。共 ${count} 道题。`;
  }

  function analysisText(value, max = 400) {
    return truncateText(value, max);
  }

  function normalizeLevel(value, fallback = 'medium') {
    const text = String(value ?? '').trim().toLowerCase();
    if (!text) return fallback;
    if (/high|高|核心|重点|急需|严重/.test(text)) return 'high';
    if (/low|低|了解|选学|轻/.test(text)) return 'low';
    return 'medium';
  }

  function normalizeDifficulty(value) {
    const text = String(value ?? '').trim().toLowerCase();
    if (/easy|易|基础|入门|简单/.test(text)) return 'easy';
    if (/hard|难|挑战|复杂/.test(text)) return 'hard';
    return 'medium';
  }

  function normalizeStringList(value, maxItems, maxLength) {
    const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
    const result = [];
    const seen = new Set();
    for (const item of list) {
      const text = analysisText(
        typeof item === 'object' && item !== null ? item.text ?? item.name ?? item.content ?? '' : item,
        maxLength,
      );
      if (!text) continue;
      const key = normalizeForMatch(text);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(text);
      if (result.length >= maxItems) break;
    }
    return result;
  }

  function normalizeKnowledgeAnalysis(raw, fallbackCourse = '') {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const list = Array.isArray(raw.knowledgePoints) ? raw.knowledgePoints : Array.isArray(raw.points) ? raw.points : [];
    const points = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const name = analysisText(item.name ?? item.title ?? item.knowledgePoint ?? item.point, 60);
      if (!name) continue;
      const point = {
        name,
        importance: normalizeLevel(item.importance ?? item.level, 'medium'),
        difficulty: normalizeDifficulty(item.difficulty),
        summary: analysisText(item.summary ?? item.description ?? item.detail, 320),
        tip: analysisText(item.tip ?? item.suggestion ?? item.advice, 320),
      };
      if (points.some((existing) => normalizeForMatch(existing.name) === normalizeForMatch(point.name))) continue;
      points.push(point);
      if (points.length >= 10) break;
    }
    if (!points.length) return null;
    return {
      course: analysisText(raw.course ?? fallbackCourse, 60),
      overview: analysisText(raw.overview ?? raw.summary, 500),
      knowledgePoints: points,
      learningPath: normalizeStringList(raw.learningPath ?? raw.path ?? raw.studyPath, 6, 180),
      examFocus: normalizeStringList(raw.examFocus ?? raw.focus ?? raw.examTips, 6, 180),
    };
  }

  function normalizeWeakAnalysis(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const list = Array.isArray(raw.weakPoints)
      ? raw.weakPoints
      : Array.isArray(raw.weaknesses)
        ? raw.weaknesses
        : Array.isArray(raw.points)
          ? raw.points
          : [];
    const weakPoints = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const name = analysisText(item.name ?? item.knowledgePoint ?? item.point ?? item.title, 60);
      if (!name) continue;
      const point = {
        name,
        level: normalizeLevel(item.level ?? item.importance, 'medium'),
        evidence: analysisText(item.evidence ?? item.reason ?? item.basis, 320),
        suggestion: analysisText(item.suggestion ?? item.tip ?? item.advice, 320),
      };
      if (weakPoints.some((existing) => normalizeForMatch(existing.name) === normalizeForMatch(point.name))) continue;
      weakPoints.push(point);
      if (weakPoints.length >= 5) break;
    }
    const summary = analysisText(raw.summary ?? raw.overview ?? raw.comment, 500);
    const nextSteps = normalizeStringList(raw.nextSteps ?? raw.next_steps ?? raw.suggestions ?? raw.actions, 4, 180);
    if (!weakPoints.length && !summary && !nextSteps.length) return null;
    return {
      summary,
      weakPoints,
      nextSteps,
    };
  }

  function formatKnowledgeQuestions(questions = []) {
    return questions
      .slice(0, 45)
      .map((question, index) => {
        const lines = [`${index + 1}. [${question.typeLabel || '题目'}] ${question.stem || ''}`];
        if (question.correctAnswer) lines.push(`   答案：${analysisText(question.correctAnswer, 120)}`);
        if (question.explanation) lines.push(`   解析：${analysisText(question.explanation, 160)}`);
        return lines.join('\n');
      })
      .join('\n');
  }

  async function requestAnalysisJson({ messages, config, proxy, signal, normalize, maxTokens = 3200 }) {
    let current = messages;
    let lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let content = '';
      let finishReason = '';
      try {
        const data = await chatCompletion({
          config,
          proxy,
          messages: current,
          temperature: 0.25,
          maxTokens,
          signal,
        });
        const extracted = extractContent(data);
        content = extracted.content;
        finishReason = extracted.finishReason;
        if (!content.trim()) {
          throw new AIError('模型没有返回分析内容。', {
            code: 'AI_EMPTY',
            retryable: true,
            userMessage: '模型没有返回分析内容，请稍后重试。',
          });
        }
        if (finishReason === 'length') {
          throw new AIError('分析输出被截断。', {
            code: 'AI_TRUNCATED',
            retryable: true,
            rawContent: content,
            userMessage: '模型输出被截断，请减少分析范围后重试。',
          });
        }
        let parsed;
        try {
          parsed = parseModelJson(content);
        } catch {
          throw new AIError('分析结果不是有效 JSON。', {
            code: 'AI_ANALYSIS_PARSE',
            retryable: true,
            rawContent: content,
            userMessage: '模型返回的分析结果不是有效 JSON，请重新生成。',
          });
        }
        const normalized = normalize(parsed);
        if (!normalized) {
          throw new AIError('分析结果缺少必要字段。', {
            code: 'AI_ANALYSIS_INVALID',
            retryable: true,
            rawContent: content,
            userMessage: '模型返回的分析内容不完整，请重新生成。',
          });
        }
        return normalized;
      } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted) throw error;
        lastError = error;
        if (attempt === 0 && error instanceof AIError && error.retryable) {
          current = [
            ...messages,
            { role: 'assistant', content: String(content || error.rawContent || '').slice(0, 7000) },
            {
              role: 'user',
              content:
                '上一次输出不符合要求。请只输出一个严格合法的 JSON 对象，不要使用 Markdown 代码块，不要添加额外说明；字段和数量必须遵守前面的要求。',
            },
          ];
          continue;
        }
        throw error;
      }
    }
    throw lastError || new AIError('分析失败，请稍后重试。');
  }

  async function analyzeCourseKnowledge({
    course = '',
    title = '',
    subject = '',
    material = '',
    questions = [],
    config,
    proxy,
    signal,
  }) {
    const materialText = String(material || '').trim();
    const questionText = formatKnowledgeQuestions(questions);
    if (!materialText && !questionText) {
      throw new AIError('没有足够的课程内容可供分析。', {
        code: 'AI_ANALYSIS_NO_INPUT',
        userMessage: '还没有足够的课程内容。请先上传课程文件，或先让题炼生成题目。',
      });
    }
    const courseName = analysisText(course || subject || title || '当前课程', 60);
    const system = [
      '你是一位严谨的课程教学设计专家。',
      '你的任务是从课程资料或题库中梳理知识结构，而不是出题、答题或写营销文案。',
      '只输出一个严格合法的 JSON 对象，不输出 Markdown 代码块、注释或任何额外说明。',
      '不要编造资料中完全没有依据的考点；如果内容有限，就概括你能确定的主题。',
    ].join('\n');
    const user = [
      '请为下面的课程整理一份知识结构图，供学生复习使用。',
      '',
      `【课程】${courseName}`,
      title ? `【题库 / 资料标题】${analysisText(title, 80)}` : '',
      materialText ? `\n【课程资料摘录】\n${analysisText(materialText, 12000)}` : '',
      questionText ? `\n【题库题目（用于识别知识点）】\n${questionText}` : '',
      '',
      '【任务要求】',
      '1. 归纳 4 到 8 个最核心的知识点；内容较少时可少于 4 个。',
      '2. 每个知识点都要有名称、重要程度、难度、简要说明和学习建议。',
      '3. 学习路径要按由浅入深或先修关系排序，2 到 5 步。',
      '4. examFocus 写 2 到 5 条常见考点或易错点，每条一句话。',
      '5. importance 只能是 high / medium / low；difficulty 只能是 easy / medium / hard。',
      '6. 语言简洁、准确、适合中文学生阅读。',
      '',
      '【JSON 结构】',
      '{',
      '  "course": "课程名称",',
      '  "overview": "课程内容概述",',
      '  "knowledgePoints": [',
      '    {"name": "知识点名称", "importance": "high", "difficulty": "medium", "summary": "核心内容", "tip": "学习或复习建议"}',
      '  ],',
      '  "learningPath": ["第一步", "第二步", "第三步"],',
      '  "examFocus": ["常见考点或易错点"]',
      '}',
    ]
      .filter(Boolean)
      .join('\n');
    const result = await requestAnalysisJson({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      config,
      proxy,
      signal,
      normalize: (parsed) => normalizeKnowledgeAnalysis(parsed, courseName),
    });
    return { ...result, generatedAt: new Date().toISOString() };
  }

  async function generateCourseOutline({ course = '', config, proxy, signal } = {}) {
    const courseName = analysisText(course, 60);
    if (!courseName) {
      throw new AIError('请先输入课程名称。', {
        code: 'AI_NO_COURSE',
        userMessage: '请先输入课程名称，例如「高等数学」。',
      });
    }
    const system = [
      '你是一位经验丰富的课程规划老师，熟悉中学与大学各学科的通行的课程体系。',
      '你的任务是根据用户输入的课程名称，梳理这门课程通常需要学习的核心知识模块（章节级知识点），帮助学生建立学习路线，并据此进一步生成练习题。',
      '只输出一个严格合法的 JSON 对象，不输出 Markdown 代码块、注释或任何额外说明。',
      '请使用准确、通行的课程体系；如果课程名称比较宽泛或存在多个版本，就按最常见的理解给出通用框架，并在 overview 中说明以教材和课程大纲为准。',
    ].join('\n');
    const user = [
      '请根据下面的课程名称，整理一份课程知识地图。',
      '',
      `【课程名称】${courseName}`,
      '',
      '【任务要求】',
      '1. 归纳 8 到 10 个最核心的知识模块（章节级知识点），按通常的学习顺序排列；如果课程内容确实较少，可以少于 8 个。',
      '2. 每个知识点都要有 name（简洁的模块名称）、importance（high / medium / low）、difficulty（easy / medium / hard）、summary（核心内容与典型问题，1 到 2 句话）和 tip（学习建议或易错点）。',
      '3. overview 用 2 到 3 句话概述这门课程学什么、难点在哪里。',
      '4. learningPath 给出 4 到 6 步由浅入深的学习路径。',
      '5. examFocus 给出 3 到 6 条常见考点或易错点，每条一句话。',
      '6. 知识点名称要适合直接作为出题主题，避免过于宽泛（例如不要只写“基础知识”）。',
      '7. 内容要准确、通用，不绑定某一本教材的页码或某位老师的讲法。',
      '8. 只输出一个 JSON 对象，不要输出 Markdown 代码块、注释或额外解释。',
      '',
      '【JSON 结构】',
      '{',
      '  "course": "课程名称",',
      '  "overview": "课程概述",',
      '  "knowledgePoints": [',
      '    {"name": "知识模块名称", "importance": "high", "difficulty": "medium", "summary": "核心内容与典型问题", "tip": "学习建议或易错点"}',
      '  ],',
      '  "learningPath": ["第一步", "第二步", "第三步"],',
      '  "examFocus": ["常见考点或易错点"]',
      '}',
    ].join('\n');
    const result = await requestAnalysisJson({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      config,
      proxy,
      signal,
      normalize: (parsed) => normalizeKnowledgeAnalysis(parsed, courseName),
      maxTokens: 3600,
    });
    return { ...result, course: courseName, generatedAt: new Date().toISOString() };
  }

  async function analyzeWeakKnowledge({
    bankTitle = '',
    subject = '',
    totalQuestions = 0,
    attempts = 0,
    answers = 0,
    accuracy = null,
    questions = [],
    config,
    proxy,
    signal,
  }) {
    if (!attempts) {
      throw new AIError('还没有练习记录。', {
        code: 'AI_NO_PRACTICE',
        userMessage: '这个题库还没有练习记录。先完成一次练习，AI 才能根据你的作答分析薄弱知识点。',
      });
    }
    if (!Array.isArray(questions) || !questions.length) {
      throw new AIError('没有可以分析的作答数据。', {
        code: 'AI_ANALYSIS_NO_INPUT',
        userMessage: '还没有可用于分析的作答数据，请先完成一次练习。',
      });
    }
    const accuracyLabel = accuracy === null || accuracy === undefined ? '暂无' : `${Math.round(accuracy * 100)}%`;
    const system = [
      '你是一位耐心的学习诊断老师。',
      '你的任务是根据学生的真实作答数据，归纳最需要巩固的知识点，并给出具体、可执行的复习建议。',
      '只输出一个严格合法的 JSON 对象，不输出 Markdown 代码块、注释或额外说明。',
      '不要只复述题目或按题号列清单；要把多道题反映出的问题归纳成知识点。',
      '证据不足时要明确说明样本有限，不要过度推断。',
    ].join('\n');
    const questionLines = questions
      .slice(0, 35)
      .map((question, index) => {
        const lines = [
          `${index + 1}. [${question.typeLabel || '题目'}] ${question.stem || ''}`,
          `   作答 ${question.attempts} 次，答对 ${question.correct} 次，答错 ${question.wrong} 次，正确率 ${
            question.accuracy === null || question.accuracy === undefined
              ? '—'
              : `${Math.round(question.accuracy * 100)}%`
          }；最近一次${question.lastCorrect ? '答对' : '答错'}。`,
        ];
        if (!question.lastCorrect) lines.push(`   最近作答：${analysisText(question.lastGiven || '未作答', 120)}`);
        if (question.correctAnswer) lines.push(`   正确答案：${analysisText(question.correctAnswer, 120)}`);
        if (question.explanation) lines.push(`   解析：${analysisText(question.explanation, 140)}`);
        return lines.join('\n');
      })
      .join('\n');
    const user = [
      '请根据以下题库与作答数据，分析学生的薄弱知识点。',
      '',
      `【题库】${analysisText(bankTitle || '未命名题库', 80)}`,
      `【课程 / 学科】${analysisText(subject || '未分类', 60)}`,
      `【题目总数】${totalQuestions}`,
      `【练习次数】${attempts}`,
      `【累计作答】${answers} 题次`,
      `【累计正确率】${accuracyLabel}`,
      '',
      '【已练习题目及作答统计】',
      questionLines,
      '',
      '【分析要求】',
      '1. 重点看错误率、最近一次是否答错、以及多道题是否指向同一个知识点。',
      '2. 如果有明确的薄弱点，归纳 2 到 5 个，按紧迫程度从高到低排列；不要把正确率很高的题强行说成薄弱点。',
      '   如果所有作答都很好、没有明显薄弱点，weakPoints 可以返回空数组，并在 summary 中说明掌握情况。',
      '3. 每个薄弱点给出 level（high / medium / low）、evidence（引用作答数据，避免大段复述题干）和 suggestion（具体到复习什么、怎么练）。',
      '4. 如果总作答次数少于 5 次，必须在 summary 中说明样本较少，结论仅供参考。',
      '5. nextSteps 给出 2 到 4 条下一步行动建议。',
      '6. 语言温和、具体，不制造焦虑。',
      '',
      '【JSON 结构】',
      '{',
      '  "summary": "总体评价",',
      '  "weakPoints": [',
      '    {"name": "薄弱知识点", "level": "high", "evidence": "从作答数据看出的依据", "suggestion": "具体复习建议"}',
      '  ],',
      '  "nextSteps": ["下一步行动"]',
      '}',
    ].join('\n');
    const result = await requestAnalysisJson({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      config,
      proxy,
      signal,
      normalize: normalizeWeakAnalysis,
    });
    return { ...result, generatedAt: new Date().toISOString() };
  }

  function buildQuestionMessages({
    prompt,
    title,
    count,
    types,
    typeCounts = null,
    difficulty,
    material = '',
    fileName = '',
    courseHint = '',
    existingQuestions = [],
  }) {
    const typeList = Array.isArray(types) ? types : [];
    const fixedTypeCounts = normalizeTypeCounts(typeCounts, typeList);
    const allowedTypes = fixedTypeCounts
      ? TYPE_ORDER.filter((type) => fixedTypeCounts[type] > 0)
      : TYPE_ORDER.filter((type) => typeList.includes(type));
    if (!allowedTypes.length) {
      throw new AIError('请至少选择一种题型。', { code: 'AI_NO_TYPES' });
    }
    const normalizedCount = fixedTypeCounts
      ? TYPE_ORDER.reduce((sum, type) => sum + fixedTypeCounts[type], 0)
      : normalizeQuestionCount(count);
    if (fixedTypeCounts && normalizedCount > MAX_QUESTION_COUNT) {
      throw new AIError('题目数量超过上限。', {
        code: 'AI_COUNT_LIMIT',
        userMessage: `单次最多生成 ${MAX_QUESTION_COUNT} 道题，请调低各题型数量后再试。`,
      });
    }
    const materialText = String(material || '').trim();
    const promptText = String(prompt || '').trim();
    const usingMaterial = Boolean(materialText);
    if (!usingMaterial && !promptText) {
      throw new AIError('请先输入题目、主题或提供课程文件。', {
        code: 'AI_NO_PROMPT',
        userMessage: '请先输入题目、主题或知识点。',
      });
    }
    const quotas = allocateTypes(normalizedCount, allowedTypes, fixedTypeCounts);
    const quotaText = allowedTypes.map((type) => `${TYPE_LABELS[type]} ${quotas[type]} 道`).join('、');
    const difficultyLabel = DIFFICULTY_LABELS[difficulty] || DIFFICULTY_LABELS.medium;

    const schemaItems = [];
    if (allowedTypes.includes('single')) {
      schemaItems.push(
        '{"type":"single","stem":"题干","options":["选项A","选项B","选项C","选项D"],"answer":0,"explanation":"解析"}',
      );
    }
    if (allowedTypes.includes('multi')) {
      schemaItems.push(
        '{"type":"multi","stem":"多选题题干","options":["选项A","选项B","选项C","选项D"],"answer":[0,2],"explanation":"解析"}',
      );
    }
    if (allowedTypes.includes('judge')) {
      schemaItems.push(
        '{"type":"judge","stem":"判断题题干","answer":true,"explanation":"解析"}',
      );
    }
    if (allowedTypes.includes('fill')) {
      schemaItems.push(
        '{"type":"fill","stem":"含 ____ 的填空题题干","answer":["参考答案","可接受的同义答案"],"explanation":"解析"}',
      );
    }
    if (allowedTypes.includes('essay')) {
      schemaItems.push(
        '{"type":"essay","stem":"大题题干","answer":"完整参考答案","keywords":[{"text":"关键词或关键步骤一","alternatives":["可接受同义表述"],"points":5},{"text":"关键词或关键步骤二","alternatives":[],"points":5}],"maxScore":10,"explanation":"评分说明"}',
      );
    }

    const typeNotes = [];
    if (allowedTypes.includes('single')) {
      typeNotes.push(
        '- single：options 恰好 4 个选项；answer 是正确选项在 options 中的下标，从 0 开始（0 表示第一个选项）；不要使用“以上都对”“以上都不对”之类的选项。',
      );
    }
    if (allowedTypes.includes('multi')) {
      typeNotes.push(
        '- multi：options 为 4 到 6 个选项；answer 是正确选项下标组成的数组，从 0 开始，按升序排列；至少包含 2 个正确下标，并且至少保留 1 个错误选项；不要使用“以上都对”“以上都不对”之类的选项。',
      );
    }
    if (allowedTypes.includes('judge')) {
      typeNotes.push('- judge：answer 只能是 true 或 false，不要写成“对/错”或字符串。');
    }
    if (allowedTypes.includes('fill')) {
      typeNotes.push(
        '- fill：题干用 ____ 表示唯一的一个空；answer 是可接受答案组成的数组，第一个写最标准的答案；答案要简短、唯一、没有歧义。',
      );
    }
    if (allowedTypes.includes('essay')) {
      typeNotes.push(
        '- essay：answer 是完整参考答案；keywords 是 3 到 5 个关键词或关键步骤，每项包含 text、alternatives（同义表述数组，可为空数组）和 points（正整数）；各评分点 points 合计 10 分。',
      );
    }

    const system = [
      '你是一位严谨、经验丰富的中文命题老师。',
      '你的任务是围绕用户提供的题目、主题、知识点或课程文件，命制可用于反复练习的题目。',
      '如果用户提供的是从课程文件中提取的资料，请先判断它属于哪门课程，再围绕该课程的核心知识点和资料内容出题。',
      '你必须保证知识准确、题干清楚无歧义、答案明确；多选题可以有多个正确选项，大题要给出可评分的关键词或关键步骤。',
      '你只输出一个严格合法的 JSON 对象，不输出 Markdown 代码块、注释或任何额外说明。',
    ].join('\n');

    const inputBlock = usingMaterial
      ? [
          '请根据下面的课程文件资料，生成一套可直接用于刷题的题库。',
          '',
          '【课程文件】',
          `文件名：${fileName || '未命名文件'}`,
          courseHint ? `初步识别到的课程：${courseHint}（如果你的判断更准确，请以资料实际内容为准，并在 subject 中填写最终课程名）` : '请根据资料内容判断它属于哪门课程。',
          '',
          '【课程资料摘录】',
          '以下内容由程序从文件中提取；资料较长时只选取了覆盖不同位置的片段。',
          materialText,
        ]
      : [
          '请根据下面的输入，生成一套可直接用于刷题的题库。',
          '',
          '【题目 / 主题 / 知识点】',
          promptText,
        ];

    const requirements = usingMaterial
      ? [
          '1. 请先判断这份资料所属的课程，并把具体的课程名称写入 subject（例如“C 语言程序设计”“数据结构”“高等数学”）。',
          '2. 题目必须准确、清晰，覆盖资料中的不同知识点，避免多道题只是换一种说法重复考查同一个点。',
          '3. 如果文件是试卷、习题或讲义，不要只复述原题；要围绕该课程的核心概念和资料中的知识点重新命题。',
          '4. 单选题必须恰好有 4 个选项，且只有一个正确选项；不要使用“以上都对”“以上都不对”这类选项。',
          '5. 多选题必须有 4 到 6 个选项，至少 2 个正确选项、至少 1 个错误选项；answer 是正确选项下标组成的数组，按升序排列；不要使用“以上都对”“以上都不对”这类选项。',
          '6. 判断题的陈述必须明确，答案为 true 或 false。',
          '7. 填空题每题只挖一个空，用 ____ 表示；答案要简短、唯一，可给出可接受的同义答案。',
          '8. 大题必须能通过文字作答；给出完整参考答案，并用 keywords 列出 3 到 5 个关键词或关键步骤，各评分点 points 合计 10 分。',
          '9. 解析简洁说明正确答案的理由，或指出常见误区。',
          '10. 不要编造资料中没有依据的事实；如果资料不足以支持相应数量，就生成你能保证准确的题目，不要用低质量题目凑数。',
          '11. 只输出一个 JSON 对象，不要输出 Markdown 代码块、注释或额外解释。',
        ]
      : [
          '1. 题目必须准确、清晰，覆盖输入内容中的不同知识点，避免多道题只是换一种说法重复考查同一个点。',
          '2. 如果用户输入的是一道题或一个问题，请围绕它涉及的核心概念扩展成一套题，而不是只考原题本身。',
          '3. 单选题必须恰好有 4 个选项，且只有一个正确选项；不要使用“以上都对”“以上都不对”这类选项。',
          '4. 多选题必须有 4 到 6 个选项，至少 2 个正确选项、至少 1 个错误选项；answer 是正确选项下标组成的数组，按升序排列；不要使用“以上都对”“以上都不对”这类选项。',
          '5. 判断题的陈述必须明确，答案为 true 或 false。',
          '6. 填空题每题只挖一个空，用 ____ 表示；答案要简短、唯一，可给出可接受的同义答案。',
          '7. 大题必须能通过文字作答；给出完整参考答案，并用 keywords 列出 3 到 5 个关键词或关键步骤，各评分点 points 合计 10 分。',
          '8. 解析简洁说明正确答案的理由，或指出常见误区。',
          '9. 不要编造输入中无法确定的事实；如果输入内容不足以支持相应数量的题目，就生成你能保证准确的题目，不要用低质量题目凑数。',
          '10. 只输出一个 JSON 对象，不要输出 Markdown 代码块、注释或额外解释。',
        ];

    const existingLines = [];
    const existingSeen = new Set();
    for (const item of Array.isArray(existingQuestions) ? existingQuestions : []) {
      const rawStem = typeof item === 'string' ? item : cleanStem(item);
      const stem = String(rawStem || '').replace(/^\uFEFF/, '').trim().slice(0, 1200);
      if (!stem) continue;
      const key = normalizeForMatch(stem);
      if (existingSeen.has(key)) continue;
      existingSeen.add(key);
      existingLines.push(`${existingLines.length + 1}. ${truncateText(stem, 160)}`);
      if (existingLines.length >= 50) break;
    }

    const user = [
      ...inputBlock,
      ...(existingLines.length
        ? [
            '',
            '【已有题目（本次是追加出题，禁止重复）】',
            '下面是题库中已经存在的题目。新题不得与它们题干相同，也不得只是换一种说法重复考查同一个知识点；请从新的角度、情境或知识点切入。',
            ...existingLines,
          ]
        : []),
      '',
      '【题库名称】',
      title ? String(title).trim() : '请根据内容拟一个简洁的标题（不超过 16 个字）',
      '',
      '【题目数量与题型】',
      `共 ${normalizedCount} 题：${quotaText}。请严格按这个数量和题型分配来出题。`,
      '',
      '【难度】',
      difficultyLabel,
      '',
      '【命题要求】',
      ...requirements,
      '',
      '【JSON 结构】',
      '{',
      '  "title": "题库标题",',
      '  "subject": "课程或学科名称（尽量具体）",',
      `  "questions": [${schemaItems.join(', ')}]`,
      '}',
      '',
      '【字段说明】',
      ...typeNotes,
      '- explanation：每道题都要有简洁的中文解析。',
    ].join('\n');

    return [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
  }

  function buildCorrectionMessages(messages, error) {
    const previous = error?.rawContent ? String(error.rawContent).slice(0, 7000) : '';
    const correction = [
      '你上一次的输出不符合要求，无法被程序解析成有效题库。',
      error?.code === 'AI_TRUNCATED'
        ? '原因：输出被截断了。'
        : error?.code === 'AI_NO_QUESTIONS'
          ? '原因：没有解析到符合题型要求的题目。'
          : '原因：输出不是严格合法的 JSON，或者字段不符合约定。',
      '请重新输出一个完整、严格合法的 JSON 对象，包含 title、subject、questions 三个字段，不要使用 Markdown 代码块，不要添加任何解释文字。',
    ].join('\n');

    if (previous) {
      return [
        ...messages,
        { role: 'assistant', content: previous },
        { role: 'user', content: correction },
      ];
    }
    return [...messages, { role: 'user', content: correction }];
  }

  function buildChatEndpoint(baseUrl) {
    let url = String(baseUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new AIError('Base URL 需要以 http:// 或 https:// 开头。', {
        code: 'INVALID_BASE_URL',
        userMessage: 'Base URL 格式不正确，请填写以 http:// 或 https:// 开头的完整地址。',
      });
    }
    url = url.replace(/\/+$/, '');
    if (!/\/chat\/completions$/i.test(url)) url += '/chat/completions';
    return url;
  }

  function sanitizeErrorDetail(message, apiKey) {
    let detail = String(message || '').trim();
    if (apiKey) detail = detail.split(apiKey).join('***');
    if (detail.length > 800) detail = `${detail.slice(0, 800)}…`;
    return detail;
  }

  async function chatCompletion({ config, proxy, messages, temperature = 0.7, maxTokens = 4096, signal }) {
    const baseUrl = String(config?.baseUrl || '').trim();
    const model = String(config?.model || '').trim();
    const apiKey = String(config?.apiKey || '').trim();

    if (!baseUrl) {
      throw new AIError('请先在 AI 设置中填写 Base URL。', {
        code: 'MISSING_BASE_URL',
        userMessage: '还没有填写接口地址（Base URL）。请到「AI 设置」中完善配置。',
      });
    }
    if (!model) {
      throw new AIError('请先在 AI 设置中填写模型名称。', {
        code: 'MISSING_MODEL',
        userMessage: '还没有填写模型名称。请到「AI 设置」中完善配置。',
      });
    }

    const payload = {
      model,
      messages,
      stream: false,
      temperature,
      max_tokens: maxTokens,
    };

    let response;
    let responseText = '';

    try {
      if (proxy) {
        response = await fetch(new URL('api/chat', document.baseURI), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseUrl,
            apiKey,
            model,
            messages,
            temperature,
            max_tokens: maxTokens,
          }),
          signal,
        });
      } else {
        const endpoint = buildChatEndpoint(baseUrl);
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal,
        });
      }
      responseText = await response.text();
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) {
        throw error;
      }
      if (error instanceof AIError) throw error;
      const isFile = typeof location !== 'undefined' && location.protocol === 'file:';
      throw new AIError(error?.message || '网络请求失败。', {
        code: 'NETWORK_ERROR',
        retryable: true,
        userMessage: isFile
          ? '无法连接到模型服务。当前是直接打开 index.html 的文件模式，浏览器可能拦截了跨域请求；请改用「启动题炼.bat」运行本地服务后再试。'
          : proxy
            ? '无法连接到本地服务。请确认启动脚本的窗口仍然开着，然后刷新页面重试。'
            : '无法连接到模型服务。请检查网络和 Base URL。若当前是 GitHub Pages 等静态版，浏览器直连可能被服务商的跨域策略拦截；可以改用支持跨域的接口，或使用题炼本地完整版。',
      });
    }

    let data = null;
    if (responseText) {
      try {
        data = JSON.parse(responseText);
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      let detail =
        (typeof data?.error === 'string' ? data.error : data?.error?.message) ||
        data?.message ||
        responseText.slice(0, 500) ||
        `HTTP ${response.status}`;
      detail = sanitizeErrorDetail(detail, apiKey);
      const code = data?.error?.code || (response.status === 404 && proxy ? 'PROXY_UNAVAILABLE' : 'HTTP_ERROR');
      const error = new AIError(`模型服务请求失败（HTTP ${response.status}）：${detail}`, {
        status: response.status,
        code,
        detail,
        retryable: response.status === 429 || response.status >= 500,
      });
      if (response.status === 404 && proxy) {
        error.userMessage =
          '本地服务不支持 AI 请求（接口返回 404）。请确认使用的是最新版启动脚本，并通过 http://127.0.0.1 地址访问。';
      }
      throw error;
    }

    if (!data || typeof data !== 'object') {
      throw new AIError('模型服务返回了无法解析的内容。', {
        code: 'BAD_RESPONSE',
        detail: responseText.slice(0, 300),
        retryable: true,
        userMessage: '模型服务返回了无法解析的内容。请稍后重试，或更换模型。',
      });
    }

    return data;
  }

  function extractContent(data) {
    const choice = data?.choices?.[0];
    let content = choice?.message?.content;
    if (Array.isArray(content)) {
      content = content
        .map((part) => (typeof part === 'string' ? part : part?.text || part?.content || ''))
        .join('');
    }
    if (content === null || content === undefined) content = choice?.text || '';
    const finishReason = choice?.finish_reason || '';
    return { content: String(content || ''), finishReason };
  }

  function parseModelJson(text) {
    if (typeof text !== 'string' || !text.trim()) {
      throw new AIError('模型没有返回内容。', {
        code: 'AI_EMPTY',
        retryable: true,
        userMessage: '模型没有返回内容，请重试。',
      });
    }

    let working = text.replace(/^\uFEFF/, '').trim();
    const candidates = [];
    const seenCandidates = new Set();

    function addCandidate(value) {
      const candidate = String(value || '').trim();
      if (!candidate || seenCandidates.has(candidate)) return;
      seenCandidates.add(candidate);
      candidates.push(candidate);
    }

    function collectCandidates(source) {
      const value = String(source || '').trim();
      if (!value) return;
      addCandidate(value);
      const objectStart = value.indexOf('{');
      const objectEnd = value.lastIndexOf('}');
      if (objectStart >= 0 && objectEnd > objectStart) addCandidate(value.slice(objectStart, objectEnd + 1));
      const arrayStart = value.indexOf('[');
      const arrayEnd = value.lastIndexOf(']');
      if (arrayStart >= 0 && arrayEnd > arrayStart) addCandidate(value.slice(arrayStart, arrayEnd + 1));
    }

    for (const match of working.matchAll(/```(?:json|JSON)?\s*([\s\S]*?)```/g)) {
      collectCandidates(match[1]);
    }
    collectCandidates(working);

    for (const candidate of candidates) {
      for (const version of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
        try {
          return JSON.parse(version);
        } catch {
          // 尝试下一个候选
        }
      }
    }

    throw new AIError('模型返回的 JSON 无法解析。', {
      code: 'AI_PARSE',
      retryable: true,
      rawContent: text,
    });
  }

  function normalizeType(rawType) {
    const value = String(rawType || '').trim().toLowerCase();
    if (!value) return '';
    if (
      value.includes('多选') ||
      value.includes('多项') ||
      value.includes('不定项') ||
      ['multi', 'multi_choice', 'multiple_select', 'multiple_selection', 'multi_select', 'multi_answer', 'multiple_answers', 'checkbox'].includes(value)
    ) {
      return 'multi';
    }
    if (value.includes('单选') || ['single', 'single_choice', 'choice', 'mcq'].includes(value)) return 'single';
    if (value.includes('判断') || ['judge', 'true_false', 'truefalse', 'tf', 'boolean'].includes(value)) return 'judge';
    if (value.includes('填空') || ['fill', 'blank', 'fill_blank', 'cloze', 'completion'].includes(value)) return 'fill';
    if (
      value.includes('大题') ||
      value.includes('主观') ||
      value.includes('简答') ||
      value.includes('论述') ||
      value.includes('问答') ||
      value.includes('材料题') ||
      value.includes('分析题') ||
      value.includes('计算题') ||
      value.includes('证明题') ||
      value.includes('作文') ||
      ['essay', 'subjective', 'short_answer', 'shortanswer', 'open_ended', 'openended', 'written', 'free_response', 'question_answer'].includes(value)
    ) {
      return 'essay';
    }
    return '';
  }

  function cleanExplanation(raw) {
    const value = raw?.explanation ?? raw?.analysis ?? raw?.reason ?? raw?.explain ?? '';
    if (Array.isArray(value)) return truncateText(value.join(' '), 1600) || '暂无解析。';
    if (value && typeof value === 'object') {
      return truncateText(value.text || value.content || JSON.stringify(value), 1600) || '暂无解析。';
    }
    return truncateText(value, 1600) || '暂无解析。';
  }

  function cleanStem(raw) {
    return String(raw?.stem ?? raw?.question ?? raw?.prompt ?? '')
      .replace(/^\uFEFF/, '')
      .trim()
      .slice(0, 1200);
  }

  function normalizeOptionText(option) {
    let text = option;
    if (option && typeof option === 'object') {
      text = option.text ?? option.content ?? option.value ?? option.label ?? '';
    }
    return String(text || '')
      .trim()
      .replace(/^[A-Fa-f][.．、:：)）]\s*/, '')
      .trim();
  }

  function normalizeForMatch(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[，。；：、！？,.!?;:'"“”‘’（）()【】\[\]]/g, '');
  }

  function parseJudgeAnswer(rawAnswer) {
    if (typeof rawAnswer === 'boolean') return rawAnswer;
    if (typeof rawAnswer === 'number') {
      if (rawAnswer === 1) return true;
      if (rawAnswer === 0) return false;
    }
    const value = String(rawAnswer ?? '').trim().toLowerCase();
    if (['true', 't', 'yes', 'y', '1', '对', '正确', '是', '√'].includes(value)) return true;
    if (['false', 'f', 'no', 'n', '0', '错', '错误', '否', '×'].includes(value)) return false;
    return null;
  }

  function parseSingleAnswer(rawQuestion, optionTexts, originalOptions) {
    let rawAnswer =
      rawQuestion.answer ??
      rawQuestion.correct_answer ??
      rawQuestion.correctAnswer ??
      rawQuestion.correct ??
      rawQuestion.right;
    if (rawAnswer && typeof rawAnswer === 'object' && !Array.isArray(rawAnswer)) {
      rawAnswer = rawAnswer.index ?? rawAnswer.answer ?? rawAnswer.value ?? rawAnswer.text ?? '';
    }

    if (typeof rawAnswer === 'number' && Number.isInteger(rawAnswer)) {
      return rawAnswer;
    }
    if (typeof rawAnswer === 'string') {
      const value = rawAnswer.trim();
      if (/^[A-Fa-f]$/.test(value)) return value.toUpperCase().charCodeAt(0) - 65;
      if (/^\d+$/.test(value)) return Number(value);
      const normalizedAnswer = normalizeForMatch(value);
      for (let i = 0; i < optionTexts.length; i += 1) {
        if (normalizeForMatch(optionTexts[i]) === normalizedAnswer) return i;
        if (normalizeForMatch(originalOptions[i] ?? '') === normalizedAnswer) return i;
      }
    }
    return -1;
  }

  function parseMultiAnswer(rawQuestion, optionTexts, originalOptions) {
    let rawAnswer =
      rawQuestion.answer ??
      rawQuestion.correct_answer ??
      rawQuestion.correctAnswer ??
      rawQuestion.correct ??
      rawQuestion.right ??
      rawQuestion.correct_answers ??
      rawQuestion.answers;
    if (rawAnswer && typeof rawAnswer === 'object' && !Array.isArray(rawAnswer)) {
      rawAnswer =
        rawAnswer.indexes ??
        rawAnswer.indices ??
        rawAnswer.answers ??
        rawAnswer.answer ??
        rawAnswer.values ??
        rawAnswer.value ??
        rawAnswer.text ??
        rawAnswer.index ??
        '';
    }

    let items = [];
    if (Array.isArray(rawAnswer)) items = rawAnswer.slice();
    else if (typeof rawAnswer === 'number') items = [rawAnswer];
    else if (typeof rawAnswer === 'string') {
      const text = rawAnswer.trim();
      if (/^[A-Fa-f](?:\s*[,，、;；/]?\s*[A-Fa-f])+$/.test(text)) items = text.match(/[A-Fa-f]/g) || [];
      else if (/^\d(?:\s*[,，、;；/]?\s*\d)+$/.test(text)) items = text.match(/\d/g) || [];
      else if (text) items = text.split(/[,，、;；/\s]+/).map((item) => item.trim()).filter(Boolean);
    } else if (rawAnswer !== undefined && rawAnswer !== null) items = [rawAnswer];

    const indexes = [];
    for (let item of items) {
      if (item && typeof item === 'object') item = item.index ?? item.answer ?? item.value ?? item.text ?? '';
      if (typeof item === 'number' && Number.isInteger(item)) {
        indexes.push(item);
        continue;
      }
      const value = String(item ?? '').trim();
      if (!value) continue;
      if (/^[A-Fa-f]$/.test(value)) {
        indexes.push(value.toUpperCase().charCodeAt(0) - 65);
        continue;
      }
      if (/^\d+$/.test(value)) {
        indexes.push(Number(value));
        continue;
      }
      const normalized = normalizeForMatch(value);
      let found = -1;
      for (let i = 0; i < optionTexts.length; i += 1) {
        if (normalizeForMatch(optionTexts[i]) === normalized || normalizeForMatch(originalOptions[i] ?? '') === normalized) {
          found = i;
          break;
        }
      }
      if (found >= 0) indexes.push(found);
    }

    return [...new Set(indexes.filter((index) => Number.isInteger(index) && index >= 0 && index < originalOptions.length))].sort((a, b) => a - b);
  }

  function allocateScorePoints(total, count) {
    const safeCount = Math.max(1, count);
    const safeTotal = Math.max(safeCount, Math.round(Number(total) || 0));
    const base = Math.floor(safeTotal / safeCount);
    let remainder = safeTotal % safeCount;
    return Array.from({ length: safeCount }, () => {
      const value = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
      return value;
    });
  }

  function cleanEssayKeyword(text) {
    return String(text || '')
      .replace(/^(?:[（(]?\s*\d{1,2}\s*[)）、.．]\s*)/, '')
      .replace(/^[①-⑩]\s*/, '')
      .replace(/^(?:答出|答到|写出|提到|包含|说明|指出|给出|讲到|强调)\s*/, '')
      .replace(/[（(\[]?\s*\d+(?:\.\d+)?\s*分\s*[）)\]]?/g, ' ')
      .replace(/^[：:，,。；;、\-\s]+|[：:，,。；;、\-\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  function normalizeEssayAnswerText(raw) {
    let value =
      raw.answer ??
      raw.referenceAnswer ??
      raw.reference_answer ??
      raw.standardAnswer ??
      raw.standard_answer ??
      raw.modelAnswer ??
      raw.sampleAnswer ??
      raw.reference ??
      '';
    if (Array.isArray(value)) {
      value = value
        .map((item) =>
          item && typeof item === 'object'
            ? String(item.text ?? item.content ?? item.value ?? '').trim()
            : String(item ?? '').trim(),
        )
        .filter(Boolean)
        .join('\n');
    } else if (value && typeof value === 'object') {
      value = value.text ?? value.content ?? value.answer ?? '';
    }
    return String(value ?? '').trim().slice(0, 3000);
  }

  function splitEssayItems(source) {
    let text = String(source || '')
      .replace(/(?:^|\n)\s*(?:\d{1,2}|[一二三四五六七八九十]+)\s*[.、．)）]\s*/g, '\n')
      .replace(/(?:^|\n)\s*[（(]\s*\d{1,2}\s*[)）]\s*/g, '\n')
      .replace(/(?:本题|满分|总分|共)\s*\d+(?:\.\d+)?\s*分/g, ' ');
    const pieces = [];
    for (const chunk of text.split(/\n|[；;]|→|->/)) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      const tokens = trimmed.split(/[、，,]/).map((item) => item.trim()).filter(Boolean);
      if (tokens.length > 1 && tokens.every((item) => item.length <= 24)) {
        pieces.push(...tokens);
      } else {
        pieces.push(trimmed);
      }
    }
    return pieces;
  }

  function normalizeEssayKeywords(raw, answerText, maxScoreRaw) {
    const sourceValues = [
      raw.keywords,
      raw.key_words,
      raw.keyPoints,
      raw.key_points,
      raw.keySteps,
      raw.key_steps,
      raw.scoringPoints,
      raw.scoring_points,
      raw.scoringCriteria,
      raw.scoring_criteria,
      raw.rubric,
      raw.score_points,
      raw.steps,
    ];
    let rawKeywords = sourceValues.find((value) => value !== undefined && value !== null && value !== '');
    let sourceText = '';
    let perPoint = 0;
    if (typeof rawKeywords === 'string') {
      sourceText = rawKeywords;
      const perMatch = sourceText.match(/每(?:点|项|个|答对一点|答对一项|答出一个)?\s*(\d+(?:\.\d+)?)\s*分/);
      if (perMatch) {
        perPoint = Number(perMatch[1]) || 0;
        sourceText = sourceText.replace(perMatch[0], ' ');
      }
      rawKeywords = splitEssayItems(sourceText);
    } else if (Array.isArray(rawKeywords)) {
      rawKeywords = rawKeywords.slice();
    } else if (rawKeywords && typeof rawKeywords === 'object') {
      rawKeywords = Object.values(rawKeywords);
    } else {
      rawKeywords = [];
    }

    const items = [];
    const seen = new Set();
    for (const entry of rawKeywords) {
      let text = '';
      let points = 0;
      let alternatives = [];
      if (entry && typeof entry === 'object') {
        text = cleanEssayKeyword(
          entry.text ?? entry.keyword ?? entry.step ?? entry.name ?? entry.point ?? entry.content ?? entry.title ?? '',
        );
        points = Number(entry.points ?? entry.score ?? entry.value ?? entry.pointValue ?? entry.point_value) || 0;
        alternatives = entry.alternatives ?? entry.aliases ?? entry.synonyms ?? entry.accept ?? entry.acceptable ?? [];
      } else {
        const source = String(entry ?? '').trim();
        const pointMatch = source.match(/(\d+(?:\.\d+)?)\s*分/);
        if (pointMatch) points = Number(pointMatch[1]) || 0;
        text = cleanEssayKeyword(source);
      }
      if (!text) continue;
      if (!(points > 0) && perPoint > 0) points = perPoint;
      let altList = [];
      if (Array.isArray(alternatives)) {
        altList = alternatives
          .map((item) =>
            item && typeof item === 'object'
              ? String(item.text ?? item.content ?? item.value ?? '').trim()
              : String(item ?? '').trim(),
          )
          .filter(Boolean);
      } else if (typeof alternatives === 'string') {
        altList = alternatives.split(/[、,，;；|/]/).map((item) => item.trim()).filter(Boolean);
      }
      const normalizedText = normalizeForMatch(text);
      if (!normalizedText || seen.has(normalizedText)) continue;
      seen.add(normalizedText);
      items.push({
        text,
        alternatives: [...new Set(altList.map(cleanEssayKeyword).filter((item) => item && normalizeForMatch(item) !== normalizedText))].slice(0, 5),
        points: points > 0 ? points : 0,
      });
      if (items.length >= 10) break;
    }

    if (!items.length && answerText) {
      const clauses = [];
      for (const chunk of String(answerText).split(/\n|。|！|？|!|\?|；|;|→|->|\|/)) {
        for (const part of chunk.split(/[，,]/)) {
          const text = cleanEssayKeyword(part.replace(/^(?:答|参考答案|答案)\s*[：:]\s*/, ''));
          const key = normalizeForMatch(text);
          if (text.length < 2 || !key || clauses.some((item) => normalizeForMatch(item.text) === key)) continue;
          clauses.push({ text, alternatives: [], points: 0 });
          if (clauses.length >= 8) break;
        }
        if (clauses.length >= 8) break;
      }
      items.push(...clauses);
    }
    if (!items.length) return { keywords: [], maxScore: 0 };

    const hint = Math.max(0, Math.round(Number(maxScoreRaw) || 0));
    let explicitSum = 0;
    for (const item of items) {
      if (item.points > 0) explicitSum += item.points;
    }
    const missing = items.filter((item) => !(item.points > 0));
    if (missing.length) {
      const target = Math.max(hint || 10, explicitSum + missing.length);
      const allocated = allocateScorePoints(target - explicitSum, missing.length);
      missing.forEach((item, index) => {
        item.points = allocated[index];
      });
    }
    for (const item of items) item.points = Math.max(1, Math.round(item.points));
    const keywords = items.map((item) => ({
      text: item.text,
      alternatives: item.alternatives,
      points: item.points,
    }));
    return {
      keywords,
      maxScore: keywords.reduce((sum, item) => sum + item.points, 0),
    };
  }

  function normalizeQuestion(raw, allowedTypes) {
    if (!raw || typeof raw !== 'object') return null;
    let type = normalizeType(raw.type);
    if (!type) {
      if (Array.isArray(raw.options)) {
        const inferredAnswer = raw.answer ?? raw.correct_answer ?? raw.correctAnswer ?? raw.correct;
        type = Array.isArray(inferredAnswer) && inferredAnswer.length > 1 ? 'multi' : 'single';
      }
      else if (typeof raw.answer === 'boolean') type = 'judge';
      else if (
        raw.keywords ||
        raw.keyPoints ||
        raw.key_points ||
        raw.keySteps ||
        raw.key_steps ||
        raw.rubric ||
        raw.scoringPoints ||
        raw.referenceAnswer
      ) {
        type = 'essay';
      }
      else if (Array.isArray(raw.answer)) type = 'fill';
    }
    if (!type || !allowedTypes.includes(type)) return null;

    const stem = cleanStem(raw);
    if (!stem) return null;
    const explanation = cleanExplanation(raw);

    if (type === 'single') {
      let rawOptions = raw.options ?? raw.choices ?? raw.answers;
      if (!Array.isArray(rawOptions) && rawOptions && typeof rawOptions === 'object') {
        rawOptions = Object.values(rawOptions);
      }
      if (!Array.isArray(rawOptions)) return null;
      const allOptions = rawOptions.map(normalizeOptionText);
      const answerIndex = parseSingleAnswer(raw, allOptions, allOptions);
      if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= allOptions.length) return null;

      const mapped = allOptions
        .map((text, index) => ({ text, index }))
        .filter((item) => item.text);
      if (mapped.length < 2) return null;
      const correctMappedIndex = mapped.findIndex((item) => item.index === answerIndex);
      if (correctMappedIndex < 0) return null;
      let finalOptions = mapped.map((item) => item.text);
      if (finalOptions.length > 6) {
        if (correctMappedIndex >= 6) return null;
        finalOptions = finalOptions.slice(0, 6);
      }
      if (new Set(finalOptions).size !== finalOptions.length) return null;

      return {
        id: localId('q'),
        type: 'single',
        stem,
        options: finalOptions,
        answer: correctMappedIndex,
        explanation,
      };
    }

    if (type === 'multi') {
      let rawOptions = raw.options ?? raw.choices ?? raw.answers;
      if (!Array.isArray(rawOptions) && rawOptions && typeof rawOptions === 'object') {
        rawOptions = Object.values(rawOptions);
      }
      if (!Array.isArray(rawOptions)) return null;
      const originalOptions = rawOptions.map(normalizeOptionText);
      const answerIndexes = parseMultiAnswer(raw, originalOptions, originalOptions);
      if (answerIndexes.length < 2) return null;

      const mapped = originalOptions
        .map((text, index) => ({ text, index }))
        .filter((item) => item.text);
      if (mapped.length < 3 || mapped.length > 6) return null;
      const finalOptions = mapped.map((item) => item.text);
      if (new Set(finalOptions).size !== finalOptions.length) return null;

      const finalAnswers = [
        ...new Set(
          answerIndexes
            .map((originalIndex) => mapped.findIndex((item) => item.index === originalIndex))
            .filter((index) => index >= 0),
        ),
      ].sort((a, b) => a - b);
      if (finalAnswers.length < 2 || finalAnswers.length >= finalOptions.length) return null;

      return {
        id: localId('q'),
        type: 'multi',
        stem,
        options: finalOptions,
        answer: finalAnswers,
        explanation,
      };
    }

    if (type === 'judge') {
      const answer = parseJudgeAnswer(raw.answer ?? raw.correct_answer ?? raw.correctAnswer ?? raw.correct);
      if (answer === null) return null;
      return {
        id: localId('q'),
        type: 'judge',
        stem,
        answer,
        explanation,
      };
    }

    if (type === 'essay') {
      const answerText = normalizeEssayAnswerText(raw);
      const maxScoreRaw = raw.maxScore ?? raw.max_score ?? raw.totalScore ?? raw.total_score ?? raw.score ?? 10;
      const parsedKeywords = normalizeEssayKeywords(raw, answerText, maxScoreRaw);
      if (!parsedKeywords.keywords.length) return null;
      return {
        id: localId('q'),
        type: 'essay',
        stem,
        answer: answerText || parsedKeywords.keywords.map((item) => item.text).join('；'),
        keywords: parsedKeywords.keywords,
        maxScore: parsedKeywords.maxScore,
        explanation,
      };
    }

    if (type === 'fill') {
      let rawAnswers = raw.answer ?? raw.answers ?? raw.correct_answer ?? raw.correctAnswer;
      if (rawAnswers === undefined || rawAnswers === null) return null;
      if (!Array.isArray(rawAnswers)) rawAnswers = [rawAnswers];
      const answers = [
        ...new Set(
          rawAnswers
            .map((item) =>
              typeof item === 'object' && item !== null
                ? String(item.text ?? item.content ?? item.value ?? '').trim()
                : String(item ?? '').trim(),
            )
            .filter(Boolean),
        ),
      ].slice(0, 8);
      if (!answers.length) return null;
      const blankCount = (stem.match(/_{2,}/g) || []).length;
      if (blankCount > 1) return null;
      return {
        id: localId('q'),
        type: 'fill',
        stem,
        answer: answers,
        explanation,
      };
    }

    return null;
  }

  function normalizeAiQuestions(rawQuestions, allowedTypes) {
    if (!Array.isArray(rawQuestions)) return [];
    const allowed = TYPE_ORDER.filter((type) => allowedTypes.includes(type));
    const seen = new Set();
    const questions = [];
    for (const raw of rawQuestions) {
      const question = normalizeQuestion(raw, allowed);
      if (!question) continue;
      const key = normalizeForMatch(question.stem);
      if (seen.has(key)) continue;
      seen.add(key);
      questions.push(question);
    }
    return questions;
  }

  async function requestQuestionsOnce({ messages, config, proxy, signal, types }) {
    const data = await chatCompletion({
      config,
      proxy,
      messages,
      temperature: 0.72,
      maxTokens: 4096,
      signal,
    });
    const { content, finishReason } = extractContent(data);
    if (!content.trim()) {
      throw new AIError('模型没有返回题目内容。', {
        code: 'AI_EMPTY',
        retryable: true,
        userMessage: '模型没有返回题目内容，请重试。',
      });
    }

    let parsed;
    try {
      parsed = parseModelJson(content);
    } catch (error) {
      if (finishReason === 'length') {
        throw new AIError('模型输出被截断。', {
          code: 'AI_TRUNCATED',
          rawContent: content,
          retryable: false,
          userMessage: '模型输出被截断了，请减少题目数量后重试。',
        });
      }
      if (error instanceof AIError) {
        error.rawContent = error.rawContent || content;
      }
      throw error;
    }

    let rawQuestions;
    if (Array.isArray(parsed)) rawQuestions = parsed;
    else rawQuestions = parsed?.questions ?? parsed?.data?.questions;

    if (!Array.isArray(rawQuestions)) {
      throw new AIError('JSON 中缺少 questions 数组。', {
        code: 'AI_PARSE',
        rawContent: content,
        retryable: true,
      });
    }

    const questions = normalizeAiQuestions(rawQuestions, types);
    if (!questions.length) {
      throw new AIError('没有解析出符合要求的题目。', {
        code: 'AI_NO_QUESTIONS',
        rawContent: content,
        retryable: true,
      });
    }

    return { parsed, questions, rawQuestions, content, finishReason };
  }

  async function generateQuestionsWithAI({
    prompt,
    material = '',
    fileName = '',
    courseHint = '',
    existingQuestions = [],
    title,
    count,
    types,
    typeCounts = null,
    difficulty,
    config,
    proxy,
    signal,
    onProgress = null,
  }) {
    const typeList = Array.isArray(types) ? types : [];
    const fixedTypeCounts = normalizeTypeCounts(typeCounts, typeList);
    const allowedTypes = fixedTypeCounts
      ? TYPE_ORDER.filter((type) => fixedTypeCounts[type] > 0)
      : TYPE_ORDER.filter((type) => typeList.includes(type));
    const normalizedCount = fixedTypeCounts
      ? TYPE_ORDER.reduce((sum, type) => sum + fixedTypeCounts[type], 0)
      : normalizeQuestionCount(count);
    const hasPrompt = Boolean(prompt && String(prompt).trim());
    const hasMaterial = Boolean(material && String(material).trim());
    if (!hasPrompt && !hasMaterial) {
      throw new AIError('请先输入题目、主题或提供课程文件。', {
        code: 'AI_NO_PROMPT',
        userMessage: '请先输入题目、主题或知识点，或者上传课程文件。',
      });
    }
    if (!allowedTypes.length) {
      throw new AIError('请至少选择一种题型。', {
        code: 'AI_NO_TYPES',
        userMessage: '请至少选择一种题型。',
      });
    }
    if (fixedTypeCounts && normalizedCount > MAX_QUESTION_COUNT) {
      throw new AIError('题目数量超过上限。', {
        code: 'AI_COUNT_LIMIT',
        userMessage: `单次最多生成 ${MAX_QUESTION_COUNT} 道题，请调低各题型数量后再试。`,
      });
    }
    const quotas = allocateTypes(normalizedCount, allowedTypes, fixedTypeCounts);

    // 一次让模型生成 100 题容易超出输出长度被截断。
    // 题目较多时自动拆成多批，再合并并去重，界面会收到进度回调。
    const batchLimit = allowedTypes.includes('essay') ? ESSAY_BATCH_SIZE : MAX_BATCH_SIZE;
    if (normalizedCount > batchLimit) {
      const questions = [];
      const seen = new Set();
      let firstResult = null;
      let batchIndex = 0;
      const batchTotal = Math.ceil(normalizedCount / batchLimit);
      const remainingQuotas = allocateTypes(normalizedCount, allowedTypes, fixedTypeCounts);
      let remainingTotal = normalizedCount;
      while (remainingTotal > 0) {
        let capacity = batchLimit;
        const batchQuotas = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
        for (const type of allowedTypes) {
          if (capacity <= 0) break;
          const take = Math.min(remainingQuotas[type], capacity);
          batchQuotas[type] = take;
          remainingQuotas[type] -= take;
          capacity -= take;
        }
        const batchTypes = TYPE_ORDER.filter((type) => batchQuotas[type] > 0);
        const batchCount = TYPE_ORDER.reduce((sum, type) => sum + batchQuotas[type], 0);
        if (!batchTypes.length || batchCount <= 0) break;
        remainingTotal -= batchCount;
        batchIndex += 1;
        const batch = await generateQuestionsWithAI({
          prompt,
          material,
          fileName,
          courseHint,
          existingQuestions,
          title,
          count: batchCount,
          types: batchTypes,
          typeCounts: batchQuotas,
          difficulty,
          config,
          proxy,
          signal,
        });
        if (!firstResult) firstResult = batch;
        for (const question of batch.questions) {
          const key = normalizeForMatch(question.stem);
          if (seen.has(key)) continue;
          seen.add(key);
          questions.push(question);
        }
        if (typeof onProgress === 'function') {
          try {
            onProgress({
              completed: questions.length,
              total: normalizedCount,
              batch: batchIndex,
              batches: batchTotal,
            });
          } catch {
            // 进度显示失败不应影响生成
          }
        }
      }

      const selected = questions.slice(0, normalizedCount);
      const subject = firstResult?.subject || courseHint || 'AI 出题';
      const difficultyLabel = DIFFICULTY_LABELS[difficulty] || DIFFICULTY_LABELS.medium;
      return {
        title: firstResult?.title || truncateText(title || courseHint || prompt, 60) || 'AI 练习题库',
        subject,
        description: buildGenerationDescription({
          material,
          fileName,
          prompt,
          subject,
          difficultyLabel,
          count: selected.length,
        }),
        questions: selected,
        requested: normalizedCount,
        typeCounts: quotas,
        warning:
          selected.length < normalizedCount
            ? `模型只返回了 ${selected.length} 道不重复的完整题目，少于你要求的 ${normalizedCount} 道。可以再生成一次补充。`
            : '',
      };
    }

    let messages = buildQuestionMessages({
      prompt,
      title,
      count: normalizedCount,
      types: allowedTypes,
      typeCounts: fixedTypeCounts,
      difficulty,
      material,
      fileName,
      courseHint,
      existingQuestions,
    });

    let lastError;
    let result = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        result = await requestQuestionsOnce({
          messages,
          config,
          proxy,
          signal,
          types: allowedTypes,
        });
        break;
      } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted) throw error;
        lastError = error;
        if (attempt === 0 && error instanceof AIError && error.retryable) {
          messages = buildCorrectionMessages(messages, error);
          continue;
        }
        throw error;
      }
    }

    if (!result) throw lastError || new AIError('生成失败。');

    const questions = result.questions.slice(0, normalizedCount);
    const fallbackTitle =
      truncateText(courseHint || String(fileName || '').replace(/\.[^.]+$/, '') || prompt, 24) ||
      'AI 练习题库';
    const finalTitle = truncateText(title || result.parsed?.title || fallbackTitle, 60).replace(/[。.!！?？；;]+$/, '') || fallbackTitle;
    const subject = truncateText(result.parsed?.subject || courseHint || 'AI 出题', 40);
    const difficultyLabel = DIFFICULTY_LABELS[difficulty] || DIFFICULTY_LABELS.medium;
    const description = buildGenerationDescription({
      material,
      fileName,
      prompt,
      subject,
      difficultyLabel,
      count: questions.length,
    });

    return {
      title: finalTitle,
      subject,
      description,
      questions,
      requested: normalizedCount,
      typeCounts: quotas,
      warning:
        questions.length < normalizedCount
          ? `模型只返回了 ${questions.length} 道完整题目，少于你要求的 ${normalizedCount} 道。可以再生成一次补充。`
          : '',
    };
  }

  async function testConnection({ config, proxy, signal }) {
    const data = await chatCompletion({
      config,
      proxy,
      messages: [
        { role: 'system', content: '你是一个连接测试助手。' },
        { role: 'user', content: '请只回复四个字：连接成功' },
      ],
      temperature: 0,
      maxTokens: 24,
      signal,
    });
    const { content } = extractContent(data);
    if (!content.trim()) {
      throw new AIError('模型返回了空内容。', {
        code: 'AI_EMPTY',
        userMessage: '连接成功，但模型没有返回可见内容。',
      });
    }
    return { content: content.trim() };
  }

  function humanizeAiError(error) {
    if (!error) return '生成失败，请稍后重试。';
    if (error.name === 'AbortError') return '已取消。';
    if (!(error instanceof AIError)) return error.message || '生成失败，请稍后重试。';
    if (error.userMessage) return error.userMessage;

    const detail = truncateText(error.detail, 180);
    const suffix = detail ? `（${detail}）` : '';
    const status = error.status;

    if (status === 401) return 'API Key 无效、已过期或没有权限。请到「AI 设置」中检查密钥是否填写正确。';
    if (status === 402) return '模型账户余额不足或额度已用尽，请到服务商控制台充值后再试。';
    if (status === 403) return `模型服务拒绝了这次请求（403），请检查 API Key 是否有权使用当前模型。${suffix}`;
    if (status === 404) {
      return `接口地址或模型名称不存在（404）。请检查 Base URL 和模型名称是否填写正确。${suffix}`;
    }
    if (status === 429) return '请求过于频繁，或账户额度已用尽（429）。稍等片刻再试。';
    if (status === 400) {
      return `请求被模型服务拒绝（400）。可以检查模型名称、Base URL，或减少题目数量后再试。${suffix}`;
    }
    if (status >= 500) {
      return `模型服务暂时不可用（${status}），请稍后重试。${suffix}`;
    }

    if (error.code === 'AI_PARSE' || error.code === 'AI_NO_QUESTIONS') {
      return '模型返回的内容不是有效的题库 JSON，自动重试一次后仍未成功。请再试一次，或更换一个指令遵循能力更好的模型。';
    }
    if (error.code === 'AI_EMPTY') return '模型没有返回题目内容，请重试。';
    if (error.code === 'NETWORK_ERROR') return '无法连接到模型服务，请检查网络和接口地址。';
    if (error.code === 'PROXY_UNAVAILABLE') return '本地服务未正确响应 AI 请求，请重新运行启动脚本。';
    if (error.code === 'MISSING_BASE_URL' || error.code === 'MISSING_MODEL' || error.code === 'INVALID_BASE_URL') {
      return error.message;
    }
    return `生成失败：${truncateText(error.message, 240)}`;
  }

  globalThis.TilianAI = {
    AIError,
    MAX_BATCH_SIZE,
    MAX_QUESTION_COUNT,
    analyzeCourseKnowledge,
    analyzeWeakKnowledge,
    allocateTypes,
    buildChatEndpoint,
    buildQuestionMessages,
    chatCompletion,
    extractContent,
    generateCourseOutline,
    generateQuestionsWithAI,
    humanizeAiError,
    normalizeKnowledgeAnalysis,
    normalizeAiQuestions,
    normalizeQuestion,
    normalizeTypeCounts,
    normalizeWeakAnalysis,
    parseModelJson,
    testConnection,
  };
})();
