/*
 * 题炼 · AI 出题模块
 * 负责：构造命题提示词、调用 OpenAI 兼容接口、解析并校验 JSON。
 * 该文件不直接读写界面或本地存储，方便单独测试。
 */
(function () {
  'use strict';

  const TYPE_ORDER = ['single', 'judge', 'fill'];
  const TYPE_LABELS = { single: '单选题', judge: '判断题', fill: '填空题' };
  const DIFFICULTY_LABELS = { easy: '简单', medium: '中等', hard: '困难' };
  const MAX_QUESTION_COUNT = 100;
  const MAX_BATCH_SIZE = 20;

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

  function allocateTypes(count, types) {
    const allowed = TYPE_ORDER.filter((type) => types.includes(type));
    const quotas = { single: 0, judge: 0, fill: 0 };
    if (!allowed.length) return quotas;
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

  function buildQuestionMessages({
    prompt,
    title,
    count,
    types,
    difficulty,
    material = '',
    fileName = '',
    courseHint = '',
  }) {
    const normalizedCount = normalizeQuestionCount(count);
    const allowedTypes = TYPE_ORDER.filter((type) => types.includes(type));
    if (!allowedTypes.length) {
      throw new AIError('请至少选择一种题型。', { code: 'AI_NO_TYPES' });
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
    const quotas = allocateTypes(normalizedCount, allowedTypes);
    const quotaText = allowedTypes.map((type) => `${TYPE_LABELS[type]} ${quotas[type]} 道`).join('、');
    const difficultyLabel = DIFFICULTY_LABELS[difficulty] || DIFFICULTY_LABELS.medium;

    const schemaItems = [];
    if (allowedTypes.includes('single')) {
      schemaItems.push(
        '{"type":"single","stem":"题干","options":["选项A","选项B","选项C","选项D"],"answer":0,"explanation":"解析"}',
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

    const typeNotes = [];
    if (allowedTypes.includes('single')) {
      typeNotes.push(
        '- single：options 恰好 4 个选项；answer 是正确选项在 options 中的下标，从 0 开始（0 表示第一个选项）；不要使用“以上都对”“以上都不对”之类的选项。',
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

    const system = [
      '你是一位严谨、经验丰富的中文命题老师。',
      '你的任务是围绕用户提供的题目、主题、知识点或课程文件，命制可用于反复练习的题目。',
      '如果用户提供的是从课程文件中提取的资料，请先判断它属于哪门课程，再围绕该课程的核心知识点和资料内容出题。',
      '你必须保证知识准确、题干清楚无歧义、答案唯一。',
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
          '5. 判断题的陈述必须明确，答案为 true 或 false。',
          '6. 填空题每题只挖一个空，用 ____ 表示；答案要简短、唯一，可给出可接受的同义答案。',
          '7. 解析简洁说明正确答案的理由，或指出常见误区。',
          '8. 不要编造资料中没有依据的事实；如果资料不足以支持相应数量，就生成你能保证准确的题目，不要用低质量题目凑数。',
          '9. 只输出一个 JSON 对象，不要输出 Markdown 代码块、注释或额外解释。',
        ]
      : [
          '1. 题目必须准确、清晰，覆盖输入内容中的不同知识点，避免多道题只是换一种说法重复考查同一个点。',
          '2. 如果用户输入的是一道题或一个问题，请围绕它涉及的核心概念扩展成一套题，而不是只考原题本身。',
          '3. 单选题必须恰好有 4 个选项，且只有一个正确选项；不要使用“以上都对”“以上都不对”这类选项。',
          '4. 判断题的陈述必须明确，答案为 true 或 false。',
          '5. 填空题每题只挖一个空，用 ____ 表示；答案要简短、唯一，可给出可接受的同义答案。',
          '6. 解析简洁说明正确答案的理由，或指出常见误区。',
          '7. 不要编造输入中无法确定的事实；如果输入内容不足以支持相应数量的题目，就生成你能保证准确的题目，不要用低质量题目凑数。',
          '8. 只输出一个 JSON 对象，不要输出 Markdown 代码块、注释或额外解释。',
        ];

    const user = [
      ...inputBlock,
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
    if (value.includes('单选') || ['single', 'single_choice', 'choice', 'mcq'].includes(value)) return 'single';
    if (value.includes('判断') || ['judge', 'true_false', 'truefalse', 'tf', 'boolean'].includes(value)) return 'judge';
    if (value.includes('填空') || ['fill', 'blank', 'fill_blank', 'cloze', 'completion'].includes(value)) return 'fill';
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

  function normalizeQuestion(raw, allowedTypes) {
    if (!raw || typeof raw !== 'object') return null;
    let type = normalizeType(raw.type);
    if (!type) {
      if (Array.isArray(raw.options)) type = 'single';
      else if (typeof raw.answer === 'boolean') type = 'judge';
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
    title,
    count,
    types,
    difficulty,
    config,
    proxy,
    signal,
    onProgress = null,
  }) {
    const normalizedCount = normalizeQuestionCount(count);
    const allowedTypes = TYPE_ORDER.filter((type) => types.includes(type));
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

    // 一次让模型生成 100 题容易超出输出长度被截断。
    // 题目较多时自动拆成多批，再合并并去重，界面会收到进度回调。
    if (normalizedCount > MAX_BATCH_SIZE) {
      const questions = [];
      const seen = new Set();
      let firstResult = null;
      let batchIndex = 0;
      const batchTotal = Math.ceil(normalizedCount / MAX_BATCH_SIZE);
      for (let remaining = normalizedCount; remaining > 0; remaining -= MAX_BATCH_SIZE) {
        const batchCount = Math.min(MAX_BATCH_SIZE, remaining);
        batchIndex += 1;
        const batch = await generateQuestionsWithAI({
          prompt,
          material,
          fileName,
          courseHint,
          title,
          count: batchCount,
          types: allowedTypes,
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
      difficulty,
      material,
      fileName,
      courseHint,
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
    allocateTypes,
    buildChatEndpoint,
    buildQuestionMessages,
    chatCompletion,
    extractContent,
    generateQuestionsWithAI,
    humanizeAiError,
    normalizeAiQuestions,
    normalizeQuestion,
    parseModelJson,
    testConnection,
  };
})();
