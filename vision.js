/*
 * 题炼 · 图片试卷识别
 * 把页面图片压缩后交给支持视觉的 OpenAI 兼容模型，并把返回的 JSON 规范成题炼题目。
 * 该文件不读写界面或 localStorage，方便单独测试。
 */
(function () {
  'use strict';

  const AI = globalThis.TilianAI;
  const MAX_IMAGES = 6;
  const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
  const MAX_IMAGE_EDGE = 1800;
  const TARGET_IMAGE_DATA_CHARS = 2800000;
  const VISION_TYPES = ['single', 'multi', 'judge', 'fill', 'essay'];

  const SYSTEM_PROMPT = [
    '你是一名严谨的试卷转录员。请把图片中的试题和答案原样转成 JSON，不要出题、改写或补写原卷没有的内容。',
    '只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。',
    '',
    '输出结构（二选一）：',
    '1. 同一套试卷：{"title":"试卷标题","subject":"课程名","questions":[题目,...]}',
    '2. 多套完整试卷：{"title":"文件标题","subject":"课程名","papers":[{"label":"试卷一","questions":[题目,...]},...]}',
    '',
    '每道题：',
    '{"type":"single|multi|judge|fill|essay","stem":"题干","options":["选项内容（不要带 A. 前缀）"],"answer":"...", "explanation":"...", "maxScore":10}',
    '- single：answer 填单个字母，如 "C"。options 按 A、B、C、D 顺序。',
    '- multi：answer 填字母数组，如 ["A","C"]。',
    '- judge：answer 填 true 或 false。',
    '- fill：answer 填答案文本或字符串数组；题干用 ____ 表示一个空，并且要把 ____ 写在 LaTeX 公式外面（例如：计算 \\(x+1\\) = ____。）。',
    '- essay：answer 填完整参考答案；maxScore 填满分；解析可写解题步骤。',
    '- 如果原题答案写在括号里（例如“（ C ）”），请把字母作为 answer，并从题干中删去该答案。',
    '- 如果图片中同时有题目和底部/后面的参考答案，请按题号对应还原到每道题。',
    '- 找不到答案时 answer 用 null，不要猜测；仍然照录题干。',
    '',
    '数学公式要求：',
    '- 所有公式都要保留，并使用 LaTeX。行内公式用 \\( ... \\) 包裹，独立公式用 \\[ ... \\] 包裹。',
    '- 矩阵、行列式、积分、分式、根号、上下标、向量和希腊字母都要写成 LaTeX，不要只写“略”或“见图”。',
    '- 中文说明文字放在公式外面。不要把整段中文放进 LaTeX。',
    '- 计算题/填空题的参考答案如果是公式，也请转成 LaTeX 放入 answer。',
    '- 原图有复杂几何图形而无法用文字准确表达时，在题干末尾加一句“[图：……]”描述其可见结构；不要凭空补图。',
    '',
    '忠实转录：保持题目顺序、题号、选项和数值；不要合并不同题目，不要跳过公式题。',
  ].join('\n');

  const USER_PROMPT = [
    '请识别这些试卷图片，按系统要求返回 JSON。',
    '如果是同一套试卷的题目页和答案页，请把答案按题号对应；如果是多套完整试卷，请用 papers 分开。',
    '请尽量逐题完整转录，公式全部转成 LaTeX。',
  ].join('\n');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function validateImageFile(file) {
    if (!file) throw new Error('没有选择图片。');
    const name = String(file.name || '图片');
    const extension = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
    const allowed = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'];
    if (!allowed.includes(extension) && !/^image\/(?:jpe?g|png|webp|bmp|gif)$/i.test(file.type || '')) {
      throw new Error('只支持 JPG、PNG、WebP、BMP 或 GIF 图片。请把试卷页面导出为图片后再上传。');
    }
    if (Number(file.size) > MAX_IMAGE_BYTES) throw new Error(`图片「${name}」超过 20 MB，请先压缩。`);
    return true;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败。'));
      reader.readAsDataURL(file);
    });
  }

  function loadImageElement(source) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('无法解码这张图片。请换成常见的 JPG 或 PNG。'));
      image.src = source;
    });
  }

  function canvasDataUrl(canvas, quality) {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) return webp;
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function prepareImage(file) {
    validateImageFile(file);
    const source = await readFileAsDataUrl(file);
    const image = await loadImageElement(source);
    const originalWidth = image.naturalWidth || image.width;
    const originalHeight = image.naturalHeight || image.height;
    if (!originalWidth || !originalHeight) throw new Error('图片尺寸无效。');
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(originalWidth, originalHeight));
    const width = Math.max(1, Math.round(originalWidth * scale));
    const height = Math.max(1, Math.round(originalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器无法处理图片画布。');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    let quality = 0.9;
    let dataUrl = canvasDataUrl(canvas, quality);
    while (dataUrl.length > TARGET_IMAGE_DATA_CHARS && quality > 0.45) {
      quality -= 0.1;
      dataUrl = canvasDataUrl(canvas, quality);
    }
    if (dataUrl.length > 8 * 1024 * 1024) {
      throw new Error('压缩后的图片仍然太大，请降低截图分辨率后重试。');
    }
    return {
      name: file.name || '图片',
      dataUrl,
      width,
      height,
      originalWidth,
      originalHeight,
    };
  }

  async function prepareImages(files, existingCount = 0) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) throw new Error('请选择试卷图片。');
    if (existingCount + list.length > MAX_IMAGES) {
      throw new Error(`一次最多识别 ${MAX_IMAGES} 张图片，请分批上传。`);
    }
    const images = [];
    for (const file of list) images.push(await prepareImage(file));
    return images;
  }

  function normalizeBooleanAnswer(value) {
    if (typeof value === 'boolean') return value;
    const text = String(value ?? '').trim().toLowerCase();
    if (['true', '对', '正确', '是', '√', 't'].includes(text)) return true;
    if (['false', '错', '错误', '否', '×', 'f'].includes(text)) return false;
    return null;
  }

  function normalizeRawQuestion(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const type = String(raw.type || '').trim().toLowerCase();
    if (!VISION_TYPES.includes(type)) return null;
    const stem = String(raw.stem ?? raw.question ?? '').trim();
    if (!stem) return null;
    let answer = raw.answer ?? raw.correctAnswer ?? raw.correct_answer ?? null;
    if (type === 'single' && typeof answer === 'string') {
      answer = answer.trim().toUpperCase().replace(/[^A-F]/g, '').slice(0, 1);
      if (!answer) return null;
    }
    if (type === 'multi') {
      if (typeof answer === 'string') {
        const letters = answer.toUpperCase().match(/[A-F]/g) || [];
        answer = [...new Set(letters)];
      } else if (Array.isArray(answer)) {
        answer = [...new Set(answer.map((item) => String(item).toUpperCase().replace(/[^A-F]/g, '').slice(0, 1)).filter(Boolean))];
      } else return null;
      if (answer.length < 2) return null;
    }
    if (type === 'judge') {
      answer = normalizeBooleanAnswer(answer);
      if (answer === null) return null;
    }
    if (type === 'single' || type === 'multi') {
      let options = raw.options ?? raw.choices;
      if (!Array.isArray(options) && options && typeof options === 'object') options = Object.values(options);
      if (!Array.isArray(options) || options.length < 2) return null;
    }
    if (type === 'fill') {
      if (answer === null || answer === '') return null;
      if (!Array.isArray(answer)) answer = [answer];
      answer = answer.map((item) => String(item ?? '').trim()).filter(Boolean);
      if (!answer.length) return null;
      const blanks = (stem.match(/_{2,}/g) || []).length;
      if (blanks > 1) return null;
    }
    if (type === 'essay') {
      if (!answer && !raw.keywords && !raw.keyPoints && !raw.keySteps) return null;
    }
    const normalized = AI.normalizeQuestion(
      {
        type,
        stem,
        options: raw.options,
        answer,
        explanation: raw.explanation ?? raw.analysis ?? '',
        keywords: raw.keywords ?? raw.keyPoints ?? raw.keySteps,
        maxScore: raw.maxScore ?? raw.max_score,
      },
      [type],
    );
    return normalized;
  }

  function normalizeVisionPayload(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('视觉模型没有返回有效的题目 JSON。');
    }
    const title = String(raw.title ?? raw.name ?? '').trim().slice(0, 80) || '图片试卷识别';
    const subject = String(raw.subject ?? raw.course ?? '').trim().slice(0, 60) || '图片识别';
    const papers = Array.isArray(raw.papers)
      ? raw.papers
      : Array.isArray(raw.questions)
        ? [{ label: '', questions: raw.questions }]
        : [];
    if (!papers.length) throw new Error('视觉模型返回的 JSON 里没有 questions 或 papers。');
    const questions = [];
    let skipped = 0;
    for (const paper of papers) {
      if (!paper || !Array.isArray(paper.questions)) continue;
      const label = String(paper.label ?? paper.name ?? paper.title ?? '').trim().slice(0, 24);
      for (const rawQuestion of paper.questions) {
        const question = normalizeRawQuestion(rawQuestion);
        if (!question) {
          skipped += 1;
          continue;
        }
        if (label) question.stem = `【${label}】${question.stem}`;
        questions.push(question);
      }
    }
    if (!questions.length) throw new Error('没有识别出可用的完整题目（每道题都需要题干和答案）。');
    return { title, subject, questions, skipped };
  }

  function buildMessages(images) {
    return [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: USER_PROMPT },
          ...images.map((image) => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
        ],
      },
    ];
  }

  async function recognizeExamImages({ images, config, proxy = true, signal, onProgress }) {
    if (!Array.isArray(images) || !images.length) throw new Error('请先添加试卷图片。');
    if (images.length > MAX_IMAGES) throw new Error(`一次最多识别 ${MAX_IMAGES} 张图片。`);
    if (!AI?.chatCompletion) throw new Error('AI 模块没有加载成功，请刷新页面。');
    if (typeof onProgress === 'function') onProgress({ stage: 'request' });
    const data = await AI.chatCompletion({
      config,
      proxy,
      messages: buildMessages(images),
      temperature: 0.1,
      maxTokens: 12000,
      signal,
    });
    if (typeof onProgress === 'function') onProgress({ stage: 'parse' });
    const extracted = AI.extractContent(data);
    if (!extracted.content || !extracted.content.trim()) {
      throw new Error('视觉模型没有返回内容。请确认所选模型支持图片输入。');
    }
    if (extracted.finishReason === 'length') {
      throw new Error('模型输出被截断。请减少一次上传的图片数量，或把多套试卷分开识别。');
    }
    let parsed;
    try {
      parsed = AI.parseModelJson(extracted.content);
    } catch {
      throw new Error(`模型返回的内容不是有效的题目 JSON：${extracted.content.slice(0, 160)}`);
    }
    return normalizeVisionPayload(parsed);
  }

  function humanizeVisionError(error) {
    if (!error) return '图片识别失败，请稍后重试。';
    if (error.name === 'AbortError') return '已取消识别。';
    const message = String(error.userMessage || error.message || error);
    if (/image|vision|multimodal|图片|image_url/i.test(message)) {
      return `${message}。请确认「AI 设置」中的图片识别模型支持视觉输入（例如 gpt-4o、qwen-vl-max、Qwen2.5-VL 等）。`;
    }
    return message;
  }

  globalThis.TilianVision = {
    MAX_IMAGES,
    checkVisionReady(config) {
      if (!config?.baseUrl) return { ready: false, text: '请先在「AI 设置」中填写 Base URL。' };
      if (!config?.model) return { ready: false, text: '请填写图片识别模型，或至少填写一个主模型。' };
      return { ready: true, text: `图片识别将使用：${config.model}（需要该模型支持图片输入）` };
    },
    humanizeVisionError,
    normalizeVisionPayload,
    prepareImages,
    recognizeExamImages,
    validateImageFile,
  };
})();
