/*
 * 题炼 · 前端主程序
 * 原生 JavaScript，无构建步骤。数据保存在浏览器 localStorage。
 */
(function () {
  'use strict';

  const { generateFromLocalMaterial, shuffle: shuffleList } = globalThis.TilianGenerator;
  const AI = globalThis.TilianAI;
  const Extractor = globalThis.TilianExtractor;
  const QuestionParser = globalThis.TilianQuestionParser;
  const Vision = globalThis.TilianVision;

  const APP_VERSION = '1.9.2';
  const DATA_KEY = 'tilian.data.v1';
  const SETTINGS_KEY = 'tilian.settings.v1';
  const LAN_TOKEN_KEY = 'tilian.lan.token.v1';
  const ANNOUNCEMENT_SEEN_KEY = 'tilian.announcement.seen.v1';
  const TYPE_ORDER = ['single', 'multi', 'judge', 'fill', 'essay'];
  const MODE_LABELS = { practice: '练习模式', exam: '考试模式' };
  const NAV_TITLES = {
    home: '学习台',
    banks: '我的题库',
    new: '新建题库',
    bank: '题库详情',
    courses: '课程知识地图',
    vision: '图片试卷',
    wrong: '错题本',
    stats: '数据统计',
    sync: '手机同步',
    settings: 'AI 设置',
  };

  const TYPE_META = {
    single: { label: '单选题', short: '单选', mark: '单', desc: '四个选项中选一个', barClass: '' },
    multi: { label: '多选题', short: '多选', mark: '多', desc: '选出所有正确选项', barClass: 'multi' },
    judge: { label: '判断题', short: '判断', mark: '判', desc: '判断说法对或错', barClass: 'judge' },
    fill: { label: '填空题', short: '填空', mark: '填', desc: '自己填写关键词', barClass: 'fill' },
    essay: { label: '大题', short: '大题', mark: '大', desc: '按关键词或关键步骤给分', barClass: 'essay' },
  };

  const KIND_META = {
    ai: { label: 'AI 生成', icon: 'sparkles' },
    local: { label: '资料生成', icon: 'layers' },
    vision: { label: '图片识别', icon: 'eye' },
    demo: { label: '示例题库', icon: 'book' },
    import: { label: '导入题库', icon: 'upload' },
  };

  const DIFFICULTY_META = {
    easy: { label: '简单', hint: '概念记忆与直接应用' },
    medium: { label: '中等', hint: '理解辨析与简单综合' },
    hard: { label: '困难', hint: '综合应用与推理' },
  };

  const KNOWLEDGE_IMPORTANCE_META = {
    high: { label: '核心', hint: '优先掌握' },
    medium: { label: '重要', hint: '需要理解' },
    low: { label: '了解', hint: '拓展认识' },
  };

  const WEAK_LEVEL_META = {
    high: { label: '急需巩固', hint: '错误最集中' },
    medium: { label: '需要加强', hint: '仍有提升空间' },
    low: { label: '继续巩固', hint: '保持手感' },
  };

  const PROVIDERS = {
    deepseek: {
      label: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      needsKey: true,
      keyHint: '在 DeepSeek 开放平台创建 API Key。',
      keyUrl: 'https://platform.deepseek.com/api_keys',
    },
    openai: {
      label: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      needsKey: true,
      keyHint: '在 OpenAI 平台创建 API Key。',
      keyUrl: 'https://platform.openai.com/api-keys',
    },
    qwen: {
      label: '通义千问',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-plus',
      needsKey: true,
      keyHint: '在阿里云百炼控制台创建 API Key。',
      keyUrl: 'https://bailian.console.aliyun.com/',
    },
    siliconflow: {
      label: '硅基流动',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'deepseek-ai/DeepSeek-V3',
      needsKey: true,
      keyHint: '在硅基流动控制台的账户设置中创建 API Key。',
      keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    },
    ollama: {
      label: 'Ollama（本地模型）',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5:7b',
      needsKey: false,
      keyHint: '无需 API Key。请先在本机安装并启动 Ollama，并提前拉取所用模型。',
    },
    custom: {
      label: '自定义（OpenAI 兼容）',
      baseUrl: '',
      model: '',
      needsKey: false,
      keyHint: '填写任意兼容 OpenAI Chat Completions 协议的服务地址；如果该服务不校验密钥，可以留空。',
    },
  };

  const MAX_GENERATE_QUESTIONS = 100;
  const MAX_IMPORT_QUESTIONS = QuestionParser?.MAX_QUESTIONS || 500;
  const MAX_QUESTION_FIGURES = 4;
  const MAX_FIGURE_DATA_URL_CHARS = 1500000;
  const MAX_QUESTION_FIGURE_CHARS = 2800000;
  const MAX_QUESTION_FORMULAS = 80;
  const MAX_INLINE_FORMULA_CHARS = 1200000;
  const MAX_QUESTION_INLINE_CHARS = 5000000;
  const AI_TOPIC_EXAMPLES = [
    'C 语言指针与数组',
    'TCP 三次握手与四次挥手',
    '高中化学 氧化还原反应',
    '英语语法 虚拟语气',
  ];

  const CHANGELOG = [
    {
      version: '1.9.2',
      date: '2026-12-29',
      title: '在线公式组件加载修复',
      summary: '修复在线静态版首次转换时公式转换组件偶发加载失败的问题，加载公式组件时会自动重试。',
      items: [
        '在线版会先下载公式转换组件，再在页面内执行；组件下载最多自动重试 3 次，每次最长等待 25 秒，网络波动时不再直接放弃转换。',
        '下载成功后通过浏览器本地 Blob 执行，避免模块 MIME、跨域策略或脚本加载顺序导致的导入失败；本地完整版仍优先使用本机公式转换服务。',
        '转换失败时会显示具体原因，并继续停止这份文件的原题导入，不会把缺少公式的试卷保存成残缺题库。',
      ],
    },
    {
      version: '1.9.1',
      date: '2026-12-29',
      title: '在线版也能转换公式试卷',
      summary: '在线静态版现在同样可以把 Word 中的 WMF / EMF 公式图转成 PNG，公式试卷可直接原题导入。',
      items: [
        '在线静态版新增浏览器内公式转换：随页面分发的 emf-converter 会把 WMF / EMF 公式重放成 PNG，不再需要本地 Node 服务。',
        '公式图会按题干、选项和答案的原位置保留，同样支持括号答案、下划线填空、Word 自动编号和多套试卷按套匹配答案区。',
        '本地完整版仍优先使用本机转换服务；服务不可用时会自动回退到浏览器内转换。两种方式都按公式在试卷中的显示尺寸生成 2～3 倍分辨率的 PNG。',
        '公式试卷在在线版实测：线性代数 B 卷 17 题、高数 7 套 137 题均可完整导入。在线转换依赖浏览器 Canvas，若浏览器过旧或公式图损坏，会停止导入并提示而不是生成残缺题库。',
      ],
    },
    {
      version: '1.9.0',
      date: '2026-12-29',
      title: '公式试卷原题导入与图片试卷识别',
      summary: 'Word 公式图可以转成图片后放回题目原位，多套公式试卷按套匹配答案；同时新增用视觉模型识别试卷截图的入口。',
      items: [
        '本地完整版新增 WMF / EMF → PNG 公式转换：Word 里的公式图会按原位置放回题干、选项、答案和解析中，不再因为公式是图片而整份试卷无法导入。',
        '支持 Word 自动编号、括号内选择题答案、下划线填空答案，以及「计算题」中无编号或用错编号的题目，按题目顺序还原。',
        '新增多套试卷按套拆分与答案区匹配：高数 7 套试卷实测可导入 137 道题（35 单选 + 42 填空 + 60 大题），线性代数 B 卷实测可导入 17 道题（5 单选 + 5 填空 + 7 大题）。',
        '公式图会作为题目的一部分保存在题库中，在答题页、结果页、错题本和题库详情中显示；图片公式题不再复制成文字，仍是原始公式外观。',
        '新增「图片试卷」页面：上传试卷页面图片，交给支持视觉的模型转成题目，公式用 LaTeX 渲染，可核对后保存为题库。',
        'AI 设置新增「图片识别模型」：可单独填写 gpt-4o、qwen-vl-max、Qwen2.5-VL 等视觉模型，不影响原有的文字出题模型。',
        '视觉识别只会保留题干和答案都识别到的题目，缺失答案的题会跳过提示；图片会发送给配置的模型服务，识别结果可能存在公式或数字转写误差。',
      ],
    },
    {
      version: '1.8.2',
      date: '2026-12-29',
      title: 'Word 题图与整图选项识别',
      summary: '原题导入开始识别 Word 题目配图，整图选项的选择题也可以直接导入和作答；公式嵌入对象会给出提示。',
      items: [
        '上传 Word 文档时，内嵌的 JPG / PNG / GIF / WebP / BMP 图片会按原位置保留为当前题目的配图，并显示在答题页、结果页、错题本和题库详情中。',
        '选择题的选项如果是一整张图片、没有可提取的文字选项，会识别为「整图题」：保留原始题图并生成图 A / 图 B / 图 C / 图 D 选项，底部答案串继续按字母判分。',
        '题图和整图题会随题库保存和导出备份，刷新后仍可作答；图片的大小、数量和每题配图数有上限，超出会提示。',
        '检测到 Word 公式 / 嵌入对象（如 Equation 3.0、KSEE3 的 WMF / EMF 预览）时会提示无法读取公式内容，避免把缺少公式的试卷误导入成残缺题库。',
      ],
    },
    {
      version: '1.8.1',
      date: '2026-12-29',
      title: '题单集中答案区识别修复',
      summary: '修复上传习题集时，选择题答案集中在底部按题号排列却无法识别的问题。',
      items: [
        '题单原题导入支持集中答案区：可以读取「1-10 ABBAD ADCAB，11-20 …」这种题号范围 + 答案串，并把答案按题号精确对回每道选择题。',
        '支持「答案：」下面用「1．答案：……」「2答案：……」逐题列出的简答 / 材料分析题答案；小问（1）（2）保留在同一道题中。',
        '兼容全角选项字母、无空格连排或空格分隔的选项（如 A．甲B．乙、A 甲 B 乙）；Word 表格里的 11．7% 等数值不会再被误认为新的题号。',
        '选择题如果只有嵌入图片作为选项、没有可提取文字，会跳过该题并给出提示，不会误导入成填空题；目前不做 OCR。',
      ],
    },
    {
      version: '1.8.0',
      date: '2026-12-29',
      title: '题库原题导入、大题评分与按题型出题',
      summary: '上传题单可以直接原题建库；新增大题按关键词 / 关键步骤给分；出题时可以分别指定各题型数量。',
      items: [
        '上传文件后自动识别是否为题库 / 题单：识别成功时默认「原题导入」，保留原题干、选项、答案、解析和大题评分点。',
        '题单会按识别出的各题型数量自动填好导入数量，也可以自行修改；原题导入按原顺序选取，不调用 AI，不改写题目。',
        '新增「大题」题型：作答后按关键词或关键步骤自动给分，支持同义表述、部分得分和得分点明细；AI 出题、本地出题、文件出题、课程知识地图和继续加题都支持。',
        '出题时改为分别填写单选题、多选题、判断题、填空题、大题的数量；AI 分批生成时会保持各题型的数量分配。',
        '练习记录、错题本、结果页、题型统计和大题得分点展示均已适配新题型；大题未拿满分时仍会进入错题本。',
        '手机同步页面与启动脚本补充说明：在另一台电脑上准备完整本地版、安装 Node.js、打开 启动题炼.bat（或运行 node server.mjs）以及双击 .bat 只打开记事本时的处理方法。',
      ],
    },
    {
      version: '1.7.0',
      date: '2026-12-29',
      title: '多选题上线，更新公告常驻',
      summary: '新增多选题，支持 AI / 本地出题、练习与统计；此后每次更新都会在「更新公告」里说明。',
      items: [
        '新增「多选题」：AI 出题、文件识别出题、课程知识地图出题、继续加题和本地资料出题都支持多选题。',
        '多选题可以选择多个选项；少选、多选或选错均不得分，提交后显示全部正确选项与你的选择。',
        '答题卡、错题本、结果页、数据统计、题型筛选、薄弱点分析和题库导入导出均已适配多选题。',
        '新增「更新公告」：首页展示最新更新，侧栏与公告弹窗可查看历史版本；更新到新版本后首次打开会自动提示一次。',
      ],
    },
    {
      version: '1.6.0',
      date: '2026-12-28',
      title: '练习日历与连续打卡',
      summary: '用日历点亮每一次练习，记录当前连续天数与最长连续天数。',
      items: [
        '数据统计页新增练习日历，按天显示练习次数，悬停可看题数和正确率。',
        '统计当前连续练习天数、最长连续、累计练习天数与累计练习次数；支持切换月份和回到本月。',
        '今天还没练习时，当前连续会保留到昨天并提醒续签。',
      ],
    },
    {
      version: '1.5.0',
      date: '2026-12-28',
      title: '手机同步（局域网扫码互传）',
      summary: '同一 Wi-Fi 下，手机与电脑扫码互传题库、答题记录和课程地图。',
      items: [
        '电脑本地版开启手机同步后显示二维码，手机扫码即可打开互传页。',
        '支持电脑 → 手机、手机 → 电脑双向传输，可选择合并导入或覆盖本机，并支持关闭同步。',
        '只传题库、答题记录和课程地图，不经过云端、不传 API Key 与 AI 设置。',
      ],
    },
    {
      version: '1.4.0',
      date: '2026-12-28',
      title: '课程知识地图、继续加题与樱花特效',
      summary: '输入课程名生成知识地图，从知识点直接建库，并给已有题库继续加题。',
      items: [
        '新增课程知识地图：输入课程名，AI 梳理知识点、学习路径和常见考点，每个知识点都能直接出题。',
        '题库详情新增「继续加题」，可选择数量、难度与题型，AI 会参考已有题目避免重复。',
        '首页与题炼加入鼠标点击樱花特效。',
      ],
    },
    {
      version: '1.3.0',
      date: '2026-12-28',
      title: 'Elysia 主题与 AI 学习分析',
      summary: '换成粉蓝星夜主题，并加入课程知识点与薄弱点分析。',
      items: [
        '题炼与主页采用 Elysia 粉蓝星夜主题，首页使用爱莉希雅主视觉。',
        '新增 AI 分析课程知识点与每个题库下方 AI 薄弱知识点分析入口。',
        '侧栏增加返回 kamidesune物语主页的链接。',
      ],
    },
  ];

  const SAMPLE_MATERIALS = {
    tcp: `TCP（传输控制协议）是一种面向连接的、可靠的传输层协议。TCP 在通信前通过三次握手建立连接，通信结束后通过四次挥手释放连接。TCP 提供流量控制和拥塞控制机制，能够避免发送方压垮接收方或网络。UDP（用户数据报协议）是一种无连接的传输层协议，它不保证数据可靠到达，但开销小、传输速度快。TCP 适用于对可靠性要求较高的场景，例如文件传输和网页浏览；UDP 适用于实时性要求较高的场景，例如视频会议和在线游戏。`,
    photosynthesis: `光合作用是指绿色植物利用光能，把二氧化碳和水转化成储存能量的有机物，并释放氧气的过程。光合作用主要发生在叶绿体中，叶绿体里的叶绿素能够吸收光能。光反应阶段需要光，产生 ATP 和 NADPH；暗反应阶段不直接需要光，利用 ATP 和 NADPH 将二氧化碳固定并还原成糖类。光合作用把光能转化为化学能，是地球上绝大多数生物能量和有机物的来源。`,
  };

  const SAMPLE_MATERIAL_TITLES = {
    tcp: '传输层协议 · 示例资料',
    photosynthesis: '光合作用 · 示例资料',
  };

  const SCORE_RING_RADIUS = 68;
  const SCORE_RING_CIRCUMFERENCE = 2 * Math.PI * SCORE_RING_RADIUS;

  let state = { version: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), banks: [], attempts: [], courseMaps: [] };
  let settings = defaultSettings();
  let lanUrlToken = '';
  const runtime = { proxy: false, fileMode: location.protocol === 'file:', checked: false };
  let emfConverterPromise = null;
  const ui = {
    route: { name: 'home' },
    genAbort: null,
    genTimer: null,
    genProgressText: '',
    aiAnalysisBusy: new Set(),
    lanPollTimer: null,
    calendarMonthKey: '',
    courseMapId: '',
    courseMapBusy: false,
    courseMapBusyCourse: '',
    courseMapAbort: null,
    fileExtractTimer: null,
    generating: false,
    confirmAction: null,
    quiz: null,
    vision: { images: [], result: null, busy: false, error: '', abort: null },
  };

  // ============================================================
  // 基础工具
  // ============================================================
  function $(selector, root = document) {
    return root.querySelector(selector);
  }

  function $$(selector, root = document) {
    return Array.from(root.querySelectorAll(selector));
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => {
      switch (char) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  function uid(prefix) {
    try {
      if (globalThis.crypto?.randomUUID) return `${prefix}_${globalThis.crypto.randomUUID()}`;
    } catch {
      // ignore
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function icon(name, extraClass = '') {
    return `<svg class="icon${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true"><use href="#ico-${name}"></use></svg>`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function truncate(value, max) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max)}…` : text;
  }

  function normalizeForCompare(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[，。,.!?！？；;：:'"“”‘’（）()【】\[\]《》<>]/g, '');
  }

  function textWithoutImageMarkers(value) {
    return String(value ?? '')
      .replace(/\[\[题炼图片:\d+\]\]/g, ' ')
      .replace(/\[\[题炼公式:\d+(?:\|[\d.]+\|[\d.]+)?\]\]/g, ' ')
      .replace(/\[\[u\]\]|\[\[\/u\]\]/g, '')
      .replace(/[ \t]+/g, ' ');
  }

  function normalizeFillAnswer(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[，。,.!?！？；;：:'"“”‘’（）()【】\[\]《》<>]/g, '');
  }

  function normalizeEssayText(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\p{S}\s]+/gu, '');
  }

  function essayKeywordsOf(question) {
    if (!Array.isArray(question?.keywords)) return [];
    return question.keywords
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const text = String(item.text ?? '').trim();
        if (!text) return null;
        const alternatives = Array.isArray(item.alternatives)
          ? item.alternatives.map((value) => String(value ?? '').trim()).filter(Boolean)
          : [];
        const points = Math.max(0, Number(item.points) || 0);
        return { text, alternatives, points };
      })
      .filter(Boolean);
  }

  function scoreEssayAnswer(question, given) {
    const keywords = essayKeywordsOf(question);
    const givenText = normalizeEssayText(given);
    const items = keywords.map((item) => {
      const accepted = [item.text, ...item.alternatives].map(normalizeEssayText).filter(Boolean);
      const matched = Boolean(givenText) && accepted.some((keyword) => givenText.includes(keyword));
      return { ...item, matched };
    });
    const earned = items.reduce((sum, item) => (item.matched ? sum + item.points : sum), 0);
    const keywordTotal = items.reduce((sum, item) => sum + item.points, 0);
    const maxScore = keywordTotal > 0 ? keywordTotal : Math.max(0, Number(question?.maxScore) || 0);
    return {
      earned,
      maxScore,
      items,
      matchedCount: items.filter((item) => item.matched).length,
    };
  }

  function isAnswerProvided(value) {
    if (value === null || value === undefined) return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }

  function normalizeGivenAnswer(question, raw) {
    if (raw === null || raw === undefined) return null;
    if (question.type === 'fill' || question.type === 'essay') {
      return typeof raw === 'string' ? raw.trim() || null : null;
    }
    if (question.type === 'judge') return typeof raw === 'boolean' ? raw : null;
    if (question.type === 'single') {
      const options = Array.isArray(question.options) ? question.options : [];
      const index = Number(raw);
      return Number.isInteger(index) && index >= 0 && index < options.length ? index : null;
    }
    if (question.type === 'multi') {
      if (!Array.isArray(raw)) return null;
      const options = Array.isArray(question.options) ? question.options : [];
      const indexes = [
        ...new Set(
          raw
            .map((value) => Number(value))
            .filter((value) => Number.isInteger(value) && value >= 0 && value < options.length),
        ),
      ].sort((a, b) => a - b);
      return indexes.length ? indexes : null;
    }
    return raw;
  }

  function isGivenCorrect(question, given) {
    if (!isAnswerProvided(given)) return false;
    if (question.type === 'single') return Number(given) === Number(question.answer) && Number.isInteger(Number(given));
    if (question.type === 'judge') return Boolean(given) === Boolean(question.answer);
    if (question.type === 'multi') {
      const chosen = normalizeGivenAnswer(question, given);
      const answer = Array.isArray(question.answer) ? question.answer : [];
      return Array.isArray(chosen) && chosen.length === answer.length && chosen.every((index) => answer.includes(index));
    }
    if (question.type === 'fill') {
      const target = normalizeFillAnswer(given);
      if (!target) return false;
      const accepted = (Array.isArray(question.answer) ? question.answer : [question.answer]).map(normalizeFillAnswer);
      if (accepted.includes(target)) return true;
      const targetNumber = Number(target);
      if (!Number.isNaN(targetNumber)) {
        for (const item of accepted) {
          const n = Number(item);
          if (!Number.isNaN(n) && n === targetNumber) return true;
        }
      }
      return false;
    }
    if (question.type === 'essay') {
      const score = scoreEssayAnswer(question, given);
      return score.maxScore > 0 && score.earned >= score.maxScore;
    }
    return false;
  }

  function gradeAnswerRecord(question, given) {
    const provided = isAnswerProvided(given);
    if (question.type === 'essay') {
      const score = scoreEssayAnswer(question, given);
      return {
        given,
        isCorrect: provided && score.maxScore > 0 && score.earned >= score.maxScore,
        earned: score.earned,
        maxScore: score.maxScore,
      };
    }
    return { given, isCorrect: provided && isGivenCorrect(question, given) };
  }

  function getDisplayOptions(question) {
    if (question.type === 'single' || question.type === 'multi') return Array.isArray(question.options) ? question.options : [];
    if (question.type === 'judge') return ['正确', '错误'];
    return [];
  }

  function getCorrectIndex(question) {
    if (question.type === 'single') return Number(question.answer);
    if (question.type === 'judge') return question.answer ? 0 : 1;
    return -1;
  }

  function optionLetter(index) {
    return String.fromCharCode(65 + index);
  }

  function correctAnswerDisplay(question) {
    if (question.type === 'essay') {
      const answer = String(question.answer ?? '').trim();
      if (answer) return answer;
      return essayKeywordsOf(question)
        .map((item) => item.text)
        .join('；');
    }
    if (question.type === 'fill') {
      const answers = Array.isArray(question.answer) ? question.answer : [question.answer];
      return answers.filter(Boolean).join(' / ') || '—';
    }
    if (question.type === 'multi') {
      const options = getDisplayOptions(question);
      const indexes = Array.isArray(question.answer)
        ? question.answer.filter((index) => Number.isInteger(index) && options[index])
        : [];
      if (!indexes.length) return '—';
      return indexes.map((index) => `${optionLetter(index)}. ${options[index]}`).join('；');
    }
    const options = getDisplayOptions(question);
    const index = getCorrectIndex(question);
    if (index < 0 || !options[index]) return '—';
    return `${optionLetter(index)}. ${options[index]}`;
  }

  function givenAnswerDisplay(question, given) {
    if (!isAnswerProvided(given)) return '未作答';
    if (question.type === 'fill' || question.type === 'essay') return String(given).trim();
    const options = getDisplayOptions(question);
    if (question.type === 'multi') {
      const indexes = Array.isArray(given)
        ? [...new Set(given.map((value) => Number(value)).filter((value) => Number.isInteger(value) && options[value]))].sort((a, b) => a - b)
        : [];
      if (!indexes.length) return '未作答';
      return indexes.map((index) => `${optionLetter(index)}. ${options[index]}`).join('；');
    }
    let index = -1;
    if (question.type === 'judge') index = given === true ? 0 : given === false ? 1 : -1;
    if (question.type === 'single') index = Number.isInteger(Number(given)) ? Number(given) : -1;
    if (index >= 0 && options[index]) return `${optionLetter(index)}. ${options[index]}`;
    return String(given);
  }

  function questionTypeBadge(type) {
    const meta = TYPE_META[type] || TYPE_META.fill;
    const className = TYPE_META[type] ? type : 'fill';
    return `<span class="q-type-pill q-type-${className}">${meta.label}</span>`;
  }

  function richText(value, question) {
    const formulas = Array.isArray(question?.formulas) ? question.formulas : [];
    const source = String(value ?? '');
    const imageHtml = (rawIndex) => {
      const formula = formulas[Number(rawIndex)];
      if (
        !formula ||
        typeof formula.dataUrl !== 'string' ||
        !/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(formula.dataUrl) ||
        formula.dataUrl.length > MAX_INLINE_FORMULA_CHARS
      ) {
        return '';
      }
      const width = Math.max(4, Math.min(1200, Number(formula.width) || 160));
      const height = Math.max(4, Math.min(1200, Number(formula.height) || 40));
      return `<img class="inline-formula" src="${esc(formula.dataUrl)}" width="${Math.round(width)}" height="${Math.round(height)}" alt="${esc(formula.alt || '公式')}">`;
    };
    const pattern = /\[\[公式:(\d+)\]\]|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g;
    let result = '';
    let lastIndex = 0;
    let match;
    while ((match = pattern.exec(source))) {
      result += esc(source.slice(lastIndex, match.index));
      if (match[1] !== undefined) {
        result += imageHtml(match[1]);
      } else {
        const displayMode = match[3] !== undefined;
        const latex = displayMode ? match[3] : match[2];
        const katex = globalThis.katex;
        if (katex?.renderToString) {
          try {
            result += katex.renderToString(latex, {
              displayMode,
              throwOnError: false,
              strict: 'ignore',
              trust: false,
            });
          } catch {
            result += `<code class="math-fallback">${esc(match[0])}</code>`;
          }
        } else {
          result += `<code class="math-fallback">${esc(match[0])}</code>`;
        }
      }
      lastIndex = pattern.lastIndex;
    }
    result += esc(source.slice(lastIndex));
    return result;
  }

  function renderStem(stem, question = null) {
    const source = String(stem ?? '');
    const pattern = /\[\[公式:\d+\]\]|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g;
    let prepared = '';
    let lastIndex = 0;
    let match;
    const blankToken = '\uE200';
    while ((match = pattern.exec(source))) {
      prepared += source.slice(lastIndex, match.index).replace(/_{2,}/g, blankToken);
      let segment = match[0];
      if (/^\\[(\[]/.test(segment)) {
        // 有些视觉模型会把填空下划线写进 LaTeX；换成一个可见的数学空位，避免 KaTeX 报错破坏 HTML。
        segment = segment.replace(/_{2,}/g, '\\underline{\\hspace{1.2em}}');
      }
      prepared += segment;
      lastIndex = pattern.lastIndex;
    }
    prepared += source.slice(lastIndex).replace(/_{2,}/g, blankToken);
    return richText(prepared, question).replace(new RegExp(blankToken, 'g'), '<span class="blank">　</span>');
  }

  function questionFiguresHtml(question) {
    const figures = Array.isArray(question?.figures)
      ? question.figures.filter(
          (item) =>
            typeof item === 'string' &&
            item.length <= MAX_FIGURE_DATA_URL_CHARS &&
            /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(item),
        ).slice(0, MAX_QUESTION_FIGURES)
      : [];
    if (!figures.length) return '';
    return `
      <div class="question-figures">
        ${figures
          .map(
            (source, index) =>
              `<img class="question-figure" src="${esc(source)}" alt="题目配图${figures.length > 1 ? ` ${index + 1}` : ''}">`,
          )
          .join('')}
      </div>
    `;
  }

  function toDate(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (value === null || value === undefined || value === '') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function validIso(value) {
    const date = toDate(value);
    return date ? date.toISOString() : null;
  }

  function localDayKey(value) {
    const date = value instanceof Date ? value : toDate(value);
    if (!date) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function formatDate(value) {
    const date = toDate(value);
    if (!date) return '—';
    const now = new Date();
    if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatDateTime(value) {
    const date = toDate(value);
    if (!date) return '—';
    const now = new Date();
    const todayKey = localDayKey(now);
    const key = localDayKey(date);
    const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    if (key === todayKey) return `今天 ${time}`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (key === localDayKey(yesterday)) return `昨天 ${time}`;
    if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }

  function formatClock(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remain = seconds % 60;
    if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(remain)}`;
    return `${pad2(minutes)}:${pad2(remain)}`;
  }

  function formatDurationText(totalSeconds) {
    const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (seconds < 60) return `${seconds} 秒`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
    return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
  }

  function durationParts(totalSeconds) {
    const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (seconds < 60) return { value: String(seconds), unit: '秒' };
    if (seconds < 3600) return { value: String(Math.round(seconds / 60)), unit: '分钟' };
    return { value: (seconds / 3600).toFixed(1).replace(/\.0$/, ''), unit: '小时' };
  }

  function formatPercent(rate) {
    if (rate === null || rate === undefined || Number.isNaN(Number(rate))) return '—';
    return `${Math.round(Number(rate) * 100)}%`;
  }

  function todayLabel() {
    const now = new Date();
    return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAYS[now.getDay()]}`;
  }

  function greetingText() {
    const hour = new Date().getHours();
    if (hour < 6) return '夜深了';
    if (hour < 11) return '上午好';
    if (hour < 14) return '中午好';
    if (hour < 18) return '下午好';
    return '晚上好';
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // ============================================================
  // 设置
  // ============================================================
  function defaultSettings() {
    const provider = 'deepseek';
    return {
      provider,
      baseUrl: PROVIDERS[provider].baseUrl,
      model: PROVIDERS[provider].model,
      visionModel: '',
      apiKey: '',
    };
  }

  function normalizeSettings(raw) {
    const base = defaultSettings();
    if (!raw || typeof raw !== 'object') return base;
    const provider = Object.prototype.hasOwnProperty.call(PROVIDERS, raw.provider) ? raw.provider : base.provider;
    const defaults = PROVIDERS[provider] || PROVIDERS.custom;
    return {
      provider,
      baseUrl: typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl.trim() : defaults.baseUrl,
      model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : defaults.model,
      visionModel: typeof raw.visionModel === 'string' ? raw.visionModel.trim() : '',
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    };
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaultSettings();
      return normalizeSettings(JSON.parse(raw));
    } catch {
      return defaultSettings();
    }
  }

  function persistSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      return true;
    } catch {
      toast('设置保存失败：浏览器可能禁用了本地存储。', 'error', 5000);
      return false;
    }
  }

  function providerConfig(providerKey) {
    return PROVIDERS[providerKey] || PROVIDERS.custom;
  }

  function getAiStatus(candidate = settings) {
    const provider = providerConfig(candidate.provider);
    const hasBase = /^https?:\/\//i.test(String(candidate.baseUrl || '').trim());
    const hasModel = Boolean(String(candidate.model || '').trim());
    const hasKey = !provider.needsKey || Boolean(String(candidate.apiKey || '').trim());
    const ready = hasBase && hasModel && hasKey;

    let text = '';
    if (!hasBase) text = `还没有填写有效的 Base URL。请到「AI 设置」中配置 ${provider.label} 的接口地址。`;
    else if (!hasModel) text = '还没有填写模型名称。请到「AI 设置」中填写要使用的模型。';
    else if (!hasKey) text = `${provider.label} 需要 API Key，配置后就可以根据题目或主题自动出题。`;
    else text = `已就绪：${provider.label} · ${candidate.model}`;

    return {
      ready,
      tone: ready ? 'ready' : 'warn',
      text,
      provider,
      modeWarning:
        ready && runtime.fileMode
          ? '当前为文件直连模式；如果模型服务不允许跨域，请改用「启动题炼.bat」运行。'
          : ready && !runtime.proxy && !runtime.checked
            ? '正在检测本地服务…'
            : ready && !runtime.proxy
              ? '当前页面为浏览器直连（GitHub Pages 等静态版或本地服务未运行）。AI 请求会直接从浏览器发出；若服务商不允许跨域，请改用题炼本地完整版。'
              : '',
    };
  }

  function providerKeyHintHtml(providerKey) {
    const provider = providerConfig(providerKey);
    const link = provider.keyUrl
      ? ` <a href="${esc(provider.keyUrl)}" target="_blank" rel="noopener noreferrer">获取 API Key ${icon('external')}</a>`
      : '';
    return `${esc(provider.keyHint || '')}${link}`;
  }

  // ============================================================
  // 数据校验、读写
  // ============================================================
  function normalizeTypeKey(value) {
    const type = String(value || '').trim().toLowerCase();
    if (!type) return '';
    if (
      type.includes('多选') ||
      type.includes('多项') ||
      type.includes('不定项') ||
      ['multi', 'multi_choice', 'multiple_select', 'multiple_selection', 'multi_select', 'multi_answer', 'multiple_answers', 'checkbox'].includes(type)
    ) {
      return 'multi';
    }
    if (type.includes('单选') || type === 'single') return 'single';
    if (type.includes('判断') || type === 'judge') return 'judge';
    if (type.includes('填空') || type === 'fill') return 'fill';
    if (
      type.includes('大题') ||
      type.includes('主观') ||
      type.includes('简答') ||
      type.includes('论述') ||
      type.includes('问答') ||
      type.includes('作文') ||
      type.includes('材料题') ||
      type.includes('分析题') ||
      type.includes('计算题') ||
      type === 'essay'
    ) {
      return 'essay';
    }
    return '';
  }

  function parseAnswerIndex(value, length) {
    if (Number.isInteger(value) && value >= 0 && value < length) return value;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (/^[A-Fa-f]$/.test(trimmed)) {
        const index = trimmed.toUpperCase().charCodeAt(0) - 65;
        return index < length ? index : -1;
      }
      if (/^\d+$/.test(trimmed)) {
        const index = Number(trimmed);
        return index < length ? index : -1;
      }
    }
    return -1;
  }

  function parseMultiAnswerIndices(value, length) {
    const items = [];
    if (Array.isArray(value)) items.push(...value);
    else if (typeof value === 'number') items.push(value);
    else if (typeof value === 'string') {
      const text = value.trim();
      if (!text) return [];
      if (/^[A-Fa-f](?:\s*[,，、;；/]?\s*[A-Fa-f])+$/.test(text)) items.push(...(text.match(/[A-Fa-f]/g) || []));
      else if (/^\d(?:\s*[,，、;；/]?\s*\d)+$/.test(text)) items.push(...(text.match(/\d/g) || []));
      else items.push(...text.split(/[,，、;；/\s]+/).map((item) => item.trim()).filter(Boolean));
    }
    const indexes = [];
    for (const item of items) {
      let rawItem = item;
      if (rawItem && typeof rawItem === 'object') rawItem = rawItem.index ?? rawItem.answer ?? rawItem.value ?? rawItem.text ?? '';
      const index = parseAnswerIndex(typeof rawItem === 'string' ? rawItem : Number(rawItem), length);
      if (index >= 0) indexes.push(index);
    }
    return [...new Set(indexes)].sort((a, b) => a - b);
  }

  function parseBooleanAnswer(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (value === 1) return true;
      if (value === 0) return false;
    }
    const text = String(value ?? '').trim().toLowerCase();
    if (['true', '1', '对', '正确', '是'].includes(text)) return true;
    if (['false', '0', '错', '错误', '否'].includes(text)) return false;
    return null;
  }

  function sanitizeQuestionFigures(raw) {
    if (!Array.isArray(raw?.figures)) return [];
    const figures = [];
    let totalChars = 0;
    for (const item of raw.figures) {
      if (typeof item !== 'string') continue;
      const source = item.trim();
      if (!/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(source)) continue;
      if (source.length > MAX_FIGURE_DATA_URL_CHARS) continue;
      if (totalChars + source.length > MAX_QUESTION_FIGURE_CHARS) break;
      if (figures.includes(source)) continue;
      figures.push(source);
      totalChars += source.length;
      if (figures.length >= MAX_QUESTION_FIGURES) break;
    }
    return figures;
  }

  function sanitizeQuestionFormulas(raw) {
    if (!Array.isArray(raw?.formulas)) return [];
    const formulas = [];
    let totalChars = 0;
    for (const item of raw.formulas) {
      if (!item || typeof item !== 'object') continue;
      const source = typeof item.dataUrl === 'string' ? item.dataUrl.trim() : '';
      if (!/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(source)) continue;
      if (source.length > MAX_INLINE_FORMULA_CHARS) continue;
      if (totalChars + source.length > MAX_QUESTION_INLINE_CHARS) break;
      formulas.push({
        dataUrl: source,
        width: Math.max(4, Math.min(1200, Number(item.width) || 160)),
        height: Math.max(4, Math.min(1200, Number(item.height) || 40)),
        alt: typeof item.alt === 'string' && item.alt.trim() ? item.alt.trim().slice(0, 20) : '公式',
      });
      if (formulas.length >= MAX_QUESTION_FORMULAS) break;
      totalChars += source.length;
    }
    return formulas;
  }

  function withQuestionFigures(question, figures, formulas = []) {
    if (figures.length) question.figures = figures;
    if (formulas.length) question.formulas = formulas;
    return question;
  }

  function sanitizeQuestion(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let type = normalizeTypeKey(raw.type);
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
      else type = 'fill';
    }
    const stem = typeof raw.stem === 'string' ? raw.stem.trim() : '';
    if (!stem) return null;
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid('q');
    const figures = sanitizeQuestionFigures(raw);
    const formulas = sanitizeQuestionFormulas(raw);
    const explanation =
      Array.isArray(raw.explanation)
        ? raw.explanation.join(' ')
        : typeof raw.explanation === 'string' && raw.explanation.trim()
          ? raw.explanation.trim()
          : '暂无解析。';

    if (type === 'single') {
      const options = Array.isArray(raw.options)
        ? raw.options.map((item) => String(item ?? '').trim()).filter(Boolean).slice(0, 6)
        : [];
      if (options.length < 2) return null;
      const answer = parseAnswerIndex(raw.answer, options.length);
      if (answer < 0) return null;
      return withQuestionFigures({ id, type, stem, options, answer, explanation }, figures, formulas);
    }
    if (type === 'multi') {
      const options = Array.isArray(raw.options)
        ? raw.options.map((item) => String(item ?? '').trim()).filter(Boolean).slice(0, 6)
        : [];
      if (options.length < 3) return null;
      const answer = parseMultiAnswerIndices(
        raw.answer ?? raw.correct_answer ?? raw.correctAnswer ?? raw.correct,
        options.length,
      );
      if (answer.length < 2 || answer.length >= options.length) return null;
      return withQuestionFigures({ id, type, stem, options, answer, explanation }, figures, formulas);
    }
    if (type === 'judge') {
      const answer = parseBooleanAnswer(raw.answer);
      if (answer === null) return null;
      return withQuestionFigures({ id, type, stem, answer, explanation }, figures, formulas);
    }
    if (type === 'essay') {
      const normalized = AI.normalizeQuestion({ ...raw, type: 'essay' }, ['essay']);
      if (!normalized) return null;
      return withQuestionFigures({
        id,
        type: 'essay',
        stem: normalized.stem || stem,
        answer: normalized.answer,
        keywords: normalized.keywords,
        maxScore: normalized.maxScore,
        explanation,
      }, figures, formulas);
    }
    const rawAnswers = Array.isArray(raw.answer) ? raw.answer : raw.answer === undefined || raw.answer === null ? [] : [raw.answer];
    const answers = [...new Set(rawAnswers.map((item) => String(item ?? '').trim()).filter(Boolean))].slice(0, 8);
    if (!answers.length) return null;
    return withQuestionFigures({ id, type, stem, answer: answers, explanation }, figures, formulas);
  }

  function sanitizeKnowledgeAnalysis(raw, fallbackCourse = '') {
    const normalized = AI.normalizeKnowledgeAnalysis(raw, fallbackCourse);
    if (!normalized) return null;
    return {
      ...normalized,
      generatedAt: validIso(raw.generatedAt) || new Date().toISOString(),
    };
  }

  function sanitizeCourseMap(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const course = typeof raw.course === 'string' ? raw.course.trim().slice(0, 60) : '';
    if (!course) return null;
    const normalized = AI.normalizeKnowledgeAnalysis(raw, course);
    if (!normalized) return null;
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid('map'),
      ...normalized,
      course,
      generatedAt: validIso(raw.generatedAt) || new Date().toISOString(),
    };
  }

  function sanitizeWeakAnalysis(raw) {
    const normalized = AI.normalizeWeakAnalysis(raw);
    if (!normalized) return null;
    const attemptCount = Number(raw.attemptCount);
    const answerCount = Number(raw.answerCount);
    return {
      ...normalized,
      attemptCount: Number.isFinite(attemptCount) && attemptCount > 0 ? Math.floor(attemptCount) : 0,
      ...(Number.isFinite(answerCount) && answerCount > 0 ? { answerCount: Math.floor(answerCount) } : {}),
      generatedAt: validIso(raw.generatedAt) || new Date().toISOString(),
    };
  }

  function sanitizeBank(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 100) : '';
    if (!title) return null;
    const kind = Object.prototype.hasOwnProperty.call(KIND_META, raw.kind) ? raw.kind : 'import';
    const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
    const questions = [];
    const usedQuestionIds = new Set();
    for (const item of rawQuestions) {
      const question = sanitizeQuestion(item);
      if (!question) continue;
      if (usedQuestionIds.has(question.id)) question.id = uid('q');
      usedQuestionIds.add(question.id);
      questions.push(question);
    }
    if (!questions.length) return null;
    const now = new Date().toISOString();
    const subject = typeof raw.subject === 'string' && raw.subject.trim() ? raw.subject.trim().slice(0, 60) : KIND_META[kind].label;
    const safeKnowledge = sanitizeKnowledgeAnalysis(raw.knowledgeAnalysis, subject);
    const safeWeak = sanitizeWeakAnalysis(raw.weakAnalysis);
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid('bank'),
      title,
      subject,
      description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : '',
      kind,
      createdAt: validIso(raw.createdAt) || now,
      updatedAt: validIso(raw.updatedAt) || validIso(raw.createdAt) || now,
      questions,
      ...(safeKnowledge ? { knowledgeAnalysis: safeKnowledge } : {}),
      ...(safeWeak ? { weakAnalysis: safeWeak } : {}),
    };
  }

  function sanitizeAttempt(raw, bankMap) {
    if (!raw || typeof raw !== 'object') return null;
    const bank = bankMap.get(raw.bankId);
    if (!bank) return null;
    const questionMap = new Map(bank.questions.map((question) => [question.id, question]));
    if (!Array.isArray(raw.answers) || !raw.answers.length) return null;

    const answers = [];
    const used = new Set();
    for (const item of raw.answers) {
      if (!item || typeof item !== 'object') continue;
      const question = questionMap.get(item.questionId);
      if (!question || used.has(item.questionId)) continue;
      used.add(item.questionId);

      const given = normalizeGivenAnswer(question, item.given ?? null);
      const record = gradeAnswerRecord(question, given);
      const answer = {
        questionId: question.id,
        given,
        isCorrect: record.isCorrect,
      };
      if (question.type === 'essay') {
        answer.earned = record.earned;
        answer.maxScore = record.maxScore;
      }
      answers.push(answer);
    }
    if (!answers.length) return null;

    const correct = answers.filter((answer) => answer.isCorrect).length;
    const startedAt = validIso(raw.startedAt) || validIso(raw.finishedAt) || new Date().toISOString();
    const finishedAt = validIso(raw.finishedAt) || startedAt;
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid('attempt'),
      bankId: bank.id,
      mode: raw.mode === 'exam' ? 'exam' : 'practice',
      questionIds: answers.map((answer) => answer.questionId),
      answers,
      total: answers.length,
      correct,
      durationSec: Math.max(0, Number(raw.durationSec) || 0),
      startedAt,
      finishedAt,
    };
  }

  function sanitizeData(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.banks) || !Array.isArray(raw.attempts)) {
      throw new Error('数据格式不正确，缺少题库或答题记录。');
    }
    const banks = [];
    const usedBankIds = new Set();
    for (const item of raw.banks) {
      const bank = sanitizeBank(item);
      if (!bank) continue;
      if (usedBankIds.has(bank.id)) bank.id = uid('bank');
      usedBankIds.add(bank.id);
      banks.push(bank);
    }
    if (raw.banks.length && !banks.length) {
      throw new Error('备份中没有可以读取的题库。');
    }
    const bankMap = new Map(banks.map((bank) => [bank.id, bank]));
    const attempts = [];
    for (const item of raw.attempts) {
      const attempt = sanitizeAttempt(item, bankMap);
      if (attempt) attempts.push(attempt);
    }
    const courseMaps = [];
    const usedMapIds = new Set();
    const usedMapCourses = new Set();
    for (const item of Array.isArray(raw.courseMaps) ? raw.courseMaps : []) {
      const map = sanitizeCourseMap(item);
      if (!map) continue;
      const courseKey = normalizeForCompare(map.course);
      if (!courseKey || usedMapCourses.has(courseKey)) continue;
      usedMapCourses.add(courseKey);
      if (usedMapIds.has(map.id)) map.id = uid('map');
      usedMapIds.add(map.id);
      courseMaps.push(map);
      if (courseMaps.length >= 24) break;
    }
    return {
      version: 1,
      createdAt: validIso(raw.createdAt) || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      banks,
      attempts,
      courseMaps,
    };
  }

  function createDemoBank() {
    const now = new Date().toISOString();
    const q = (id, type, stem, answer, explanation, options) => {
      const question = { id, type, stem, answer, explanation };
      if (options) question.options = options;
      return question;
    };
    return {
      id: 'demo-c-basics-v1',
      title: 'C 语言基础 · 示例题库',
      subject: '计算机 · C 语言',
      description: '10 道 C 语言入门题，覆盖变量、运算符、指针与基础语法，可以直接用来体验题库、刷题和错题统计。',
      kind: 'demo',
      createdAt: now,
      updatedAt: now,
      questions: [
        q(
          'demo-c-01',
          'single',
          '以下关于 C 语言变量的说法，正确的是？',
          0,
          '变量必须先声明后使用；标识符不能以数字开头；同一作用域内不能重复定义同名变量；未初始化的局部变量值是不确定的。',
          ['变量必须先声明后使用', '变量名可以以数字开头', '同一作用域内可以重复定义同名变量', '未初始化的局部变量会自动变为 0'],
        ),
        q('demo-c-02', 'judge', 'sizeof 是 C 语言的运算符，而不是函数。', true, 'sizeof 在编译时求值（变长数组除外），用于计算类型或对象占用的字节数，是 C 语言的运算符。'),
        q('demo-c-03', 'fill', '若 a 和 b 都是 int 类型，则表达式 7 / 2 的值是 ____。', ['3'], '两个整数相除，结果仍为整数，小数部分被截断，因此 7 / 2 的结果是 3。'),
        q(
          'demo-c-04',
          'single',
          '以下哪个是合法的 C 语言标识符？',
          0,
          '标识符只能由字母、数字和下划线组成，且不能以数字开头，也不能是关键字。因此 _total 合法。',
          ['_total', '2ndValue', 'int', 'a-b'],
        ),
        q('demo-c-05', 'judge', 'break 语句既可以用于循环语句，也可以用于 switch 语句。', true, '在循环中 break 用于提前结束循环，在 switch 中用于跳出当前分支。'),
        q('demo-c-06', 'fill', '字符串 "hello" 在内存中占 ____ 个字节（包含结尾的 \'\\0\'）。', ['6'], '五个可见字符加上结尾的空字符 \'\\0\'，共占 6 个字节。'),
        q(
          'demo-c-07',
          'single',
          '在 C 语言中，指针变量存储的是____。',
          1,
          '指针变量保存的是一个内存地址，也就是它所指向对象的位置。',
          ['变量的值', '变量的地址', '变量的类型', '变量的名称'],
        ),
        q('demo-c-08', 'judge', '若 int a = 5;，执行 int b = a++; 后，b 的值为 5，a 的值为 6。', true, 'a++ 是后置自增：先把 a 的当前值 5 赋给 b，再让 a 自增为 6。'),
        q('demo-c-09', 'fill', '语句 for (int i = 0; i < 3; i++) 的循环体执行 ____ 次。', ['3'], 'i 依次取 0、1、2，共执行 3 次循环体；当 i 等于 3 时条件不成立，循环结束。'),
        q(
          'demo-c-10',
          'single',
          '使用 printf 函数时，通常需要包含哪个头文件？',
          0,
          'printf 声明在 stdio.h 中。stdlib.h 主要提供通用工具函数，string.h 提供字符串函数，math.h 提供数学函数。',
          ['stdio.h', 'stdlib.h', 'string.h', 'math.h'],
        ),
      ],
    };
  }

  function makeInitialState() {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      banks: [createDemoBank()],
      attempts: [],
      courseMaps: [],
    };
  }

  function loadState() {
    let raw = null;
    try {
      raw = localStorage.getItem(DATA_KEY);
    } catch {
      return {
        state: makeInitialState(),
        fresh: true,
        warning: '浏览器禁用了本地存储，本次使用期间可以正常刷题，但关闭页面后数据可能无法保留。',
      };
    }
    if (!raw) return { state: makeInitialState(), fresh: true };
    try {
      const parsed = JSON.parse(raw);
      return { state: sanitizeData(parsed) };
    } catch {
      try {
        localStorage.setItem(`${DATA_KEY}.corrupt.${Date.now()}`, raw.slice(0, 50000));
      } catch {
        // ignore
      }
      return {
        state: makeInitialState(),
        warning: '本机题库数据无法读取，已恢复为初始示例。损坏的数据已尽量另存备份。',
      };
    }
  }

  function persistState() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(
        DATA_KEY,
        JSON.stringify({
          version: 1,
          createdAt: state.createdAt,
          updatedAt: state.updatedAt,
          banks: state.banks,
          attempts: state.attempts,
          courseMaps: state.courseMaps || [],
        }),
      );
      return true;
    } catch {
      toast('保存失败：浏览器本地存储空间不足或被禁用。请先导出备份。', 'error', 6000);
      return false;
    }
  }

  function updateChrome() {
    const bankCount = state.banks.length;
    const wrongCount = getAllWrongItems().length;
    const bankNode = $('#navBankCount');
    const wrongNode = $('#navWrongCount');
    if (bankNode) bankNode.textContent = bankCount ? String(bankCount) : '';
    if (wrongNode) wrongNode.textContent = wrongCount ? String(wrongCount) : '';
    updateConnectionPill();
  }

  function updateConnectionPill() {
    const pill = $('#connectionPill');
    const label = $('#connectionText');
    if (!pill || !label) return;
    pill.classList.toggle('is-file', !runtime.proxy);
    if (runtime.proxy) {
      label.textContent = '本地服务已连接';
      pill.title = 'AI 请求通过本机服务转发，数据仍只保存在此浏览器。';
    } else if (runtime.fileMode) {
      label.textContent = '文件直连模式';
      pill.title = '当前直接打开了页面文件，AI 请求需要浏览器直接跨域访问模型服务。';
    } else {
      label.textContent = '浏览器直连';
      pill.title = '当前页面未连接题炼本地服务（GitHub Pages 等静态版属于这种情况），AI 请求会直接从浏览器发出。';
    }
  }

  // ============================================================
  // 统计
  // ============================================================
  function getAttemptTotal(attempt) {
    if (Number.isFinite(Number(attempt.total))) return Number(attempt.total);
    return Array.isArray(attempt.answers) ? attempt.answers.length : 0;
  }

  function getAttemptCorrect(attempt) {
    if (Number.isFinite(Number(attempt.correct))) return Number(attempt.correct);
    return Array.isArray(attempt.answers) ? attempt.answers.filter((item) => item.isCorrect).length : 0;
  }

  function getAttemptAccuracy(attempt) {
    const total = getAttemptTotal(attempt);
    return total ? getAttemptCorrect(attempt) / total : 0;
  }

  function getAttemptTime(attempt) {
    const date = toDate(attempt.finishedAt) || toDate(attempt.startedAt);
    return date ? date.getTime() : 0;
  }

  function getBankStats(bankId) {
    let attemptsCount = 0;
    let total = 0;
    let correct = 0;
    let durationSec = 0;
    let lastAt = null;
    let lastTime = 0;
    for (const attempt of state.attempts) {
      if (attempt.bankId !== bankId) continue;
      attemptsCount += 1;
      const attemptTotal = getAttemptTotal(attempt);
      total += attemptTotal;
      correct += Math.min(getAttemptCorrect(attempt), attemptTotal);
      durationSec += Number(attempt.durationSec) || 0;
      const time = getAttemptTime(attempt);
      if (time > lastTime) {
        lastTime = time;
        lastAt = attempt.finishedAt || attempt.startedAt;
      }
    }
    const accuracy = total ? correct / total : null;
    return {
      attempts: attemptsCount,
      total,
      correct,
      wrong: total - correct,
      durationSec,
      lastAt,
      accuracy,
      errorRate: total ? (total - correct) / total : null,
    };
  }

  function getGlobalStats() {
    let total = 0;
    let correct = 0;
    let durationSec = 0;
    const practicedBanks = new Set();
    const practicedQuestions = new Set();
    const bankQuestionSets = new Map(state.banks.map((bank) => [bank.id, new Set(bank.questions.map((q) => q.id))]));
    for (const attempt of state.attempts) {
      total += getAttemptTotal(attempt);
      correct += getAttemptCorrect(attempt);
      durationSec += Number(attempt.durationSec) || 0;
      if (Array.isArray(attempt.answers) && attempt.answers.length) practicedBanks.add(attempt.bankId);
      for (const answer of attempt.answers || []) {
        const set = bankQuestionSets.get(attempt.bankId);
        if (set?.has(answer.questionId)) practicedQuestions.add(`${attempt.bankId}|${answer.questionId}`);
      }
    }
    return {
      attempts: state.attempts.length,
      total,
      correct,
      wrong: total - correct,
      durationSec,
      accuracy: total ? correct / total : null,
      errorRate: total ? (total - correct) / total : null,
      practicedBanks: practicedBanks.size,
      practicedQuestions: practicedQuestions.size,
    };
  }

  function getQuestionStats(bankId) {
    const bank = findBank(bankId);
    const map = new Map();
    if (!bank) return map;
    for (const question of bank.questions) {
      map.set(question.id, {
        attempts: 0,
        correct: 0,
        wrong: 0,
        lastAt: null,
        lastCorrect: null,
        lastGiven: null,
      });
    }
    const ordered = state.attempts
      .map((attempt, index) => ({ attempt, index }))
      .filter(({ attempt }) => attempt.bankId === bankId)
      .sort((a, b) => getAttemptTime(a.attempt) - getAttemptTime(b.attempt) || a.index - b.index);
    for (const { attempt } of ordered) {
      for (const answer of attempt.answers || []) {
        const stat = map.get(answer.questionId);
        if (!stat) continue;
        stat.attempts += 1;
        if (answer.isCorrect) stat.correct += 1;
        else stat.wrong += 1;
        stat.lastAt = attempt.finishedAt || attempt.startedAt;
        stat.lastCorrect = Boolean(answer.isCorrect);
        stat.lastGiven = answer.given;
      }
    }
    return map;
  }

  function getWrongIds(bankId) {
    const bank = findBank(bankId);
    if (!bank) return [];
    const stats = getQuestionStats(bankId);
    return bank.questions.filter((question) => stats.get(question.id)?.lastCorrect === false).map((question) => question.id);
  }

  function getAllWrongItems() {
    const items = [];
    for (const bank of state.banks) {
      const stats = getQuestionStats(bank.id);
      bank.questions.forEach((question, index) => {
        const stat = stats.get(question.id);
        if (stat && stat.lastCorrect === false) {
          items.push({ bank, question, stats: stat, position: index + 1 });
        }
      });
    }
    return items;
  }

  function getWeakQuestionItems(limit = 5) {
    const items = [];
    for (const bank of state.banks) {
      const stats = getQuestionStats(bank.id);
      bank.questions.forEach((question, index) => {
        const stat = stats.get(question.id);
        if (!stat || !stat.attempts) return;
        items.push({
          bank,
          question,
          stats: stat,
          position: index + 1,
          errorRate: stat.wrong / stat.attempts,
          accuracy: stat.correct / stat.attempts,
        });
      });
    }
    items.sort(
      (a, b) =>
        b.errorRate - a.errorRate ||
        b.stats.attempts - a.stats.attempts ||
        (toDate(b.stats.lastAt)?.getTime() || 0) - (toDate(a.stats.lastAt)?.getTime() || 0),
    );
    return items.slice(0, limit);
  }

  function weakAnalysisIsStale(analysis, stats) {
    if (!analysis) return false;
    if (stats.attempts > (Number(analysis.attemptCount) || 0)) return true;
    const answerCount = Number(analysis.answerCount);
    return Number.isFinite(answerCount) && stats.total > answerCount;
  }

  function getWeakAnalysisQuestions(bank) {
    const stats = getQuestionStats(bank.id);
    const list = [];
    bank.questions.forEach((question, index) => {
      const stat = stats.get(question.id);
      if (!stat || !stat.attempts) return;
      list.push({
        position: index + 1,
        stem: question.stem,
        type: question.type,
        typeLabel: TYPE_META[question.type]?.label || '题目',
        attempts: stat.attempts,
        correct: stat.correct,
        wrong: stat.wrong,
        accuracy: stat.attempts ? stat.correct / stat.attempts : null,
        lastCorrect: Boolean(stat.lastCorrect),
        lastGiven: givenAnswerDisplay(question, stat.lastGiven),
        correctAnswer: correctAnswerDisplay(question),
        explanation: question.explanation,
      });
    });
    list.sort(
      (a, b) =>
        b.wrong - a.wrong ||
        (a.accuracy ?? 1) - (b.accuracy ?? 1) ||
        b.attempts - a.attempts,
    );
    return list.slice(0, 40);
  }

  function getKnowledgeAnalysisQuestions(bank) {
    return bank.questions.slice(0, 45).map((question) => ({
      stem: question.stem,
      typeLabel: TYPE_META[question.type]?.label || '题目',
      correctAnswer: correctAnswerDisplay(question),
      explanation: question.explanation,
    }));
  }

  function getTypeStats() {
    const map = {
      single: { total: 0, correct: 0 },
      multi: { total: 0, correct: 0 },
      judge: { total: 0, correct: 0 },
      fill: { total: 0, correct: 0 },
      essay: { total: 0, correct: 0 },
    };
    const bankMap = new Map(state.banks.map((bank) => [bank.id, bank]));
    for (const attempt of state.attempts) {
      const bank = bankMap.get(attempt.bankId);
      if (!bank) continue;
      const questionMap = new Map(bank.questions.map((question) => [question.id, question]));
      for (const answer of attempt.answers || []) {
        const question = questionMap.get(answer.questionId);
        if (!question) continue;
        map[question.type].total += 1;
        if (answer.isCorrect) map[question.type].correct += 1;
      }
    }
    for (const type of TYPE_ORDER) {
      map[type].accuracy = map[type].total ? map[type].correct / map[type].total : null;
    }
    return map;
  }

  function getDailyStats(days = 7) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const list = [];
    const indexByKey = new Map();
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const key = localDayKey(date);
      const entry = {
        key,
        date,
        label: offset === 0 ? '今天' : WEEKDAYS[date.getDay()],
        dateLabel: `${date.getMonth() + 1}/${date.getDate()}`,
        total: 0,
        correct: 0,
        accuracy: null,
      };
      indexByKey.set(key, list.length);
      list.push(entry);
    }
    for (const attempt of state.attempts) {
      const date = toDate(attempt.finishedAt) || toDate(attempt.startedAt);
      if (!date) continue;
      const index = indexByKey.get(localDayKey(date));
      if (index === undefined) continue;
      list[index].total += getAttemptTotal(attempt);
      list[index].correct += getAttemptCorrect(attempt);
    }
    for (const entry of list) {
      entry.accuracy = entry.total ? entry.correct / entry.total : null;
    }
    return list;
  }

  function calendarMonthKey(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
  }

  function normalizeCalendarMonth(value) {
    const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year < 2000 || year > 2100 || month < 1 || month > 12) return '';
    return `${year}-${pad2(month)}`;
  }

  function calendarDaySerial(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  }

  function getPracticeDayMap() {
    const map = new Map();
    for (const attempt of state.attempts) {
      const date = toDate(attempt.finishedAt) || toDate(attempt.startedAt);
      if (!date) continue;
      const key = localDayKey(date);
      const entry = map.get(key) || { key, date, attempts: 0, questions: 0, correct: 0, durationSec: 0 };
      entry.attempts += 1;
      entry.questions += getAttemptTotal(attempt);
      entry.correct += Math.min(getAttemptCorrect(attempt), getAttemptTotal(attempt));
      entry.durationSec += Number(attempt.durationSec) || 0;
      map.set(key, entry);
    }
    return map;
  }

  function getPracticeStreaks(dayMap, now = new Date()) {
    const entries = [...dayMap.values()].sort((a, b) => calendarDaySerial(a.date) - calendarDaySerial(b.date));
    const serials = new Set(entries.map((entry) => calendarDaySerial(entry.date)));
    let longest = 0;
    let run = 0;
    let previous = null;
    for (const entry of entries) {
      const serial = calendarDaySerial(entry.date);
      run = previous !== null && serial === previous + 1 ? run + 1 : 1;
      if (run > longest) longest = run;
      previous = serial;
    }
    const todaySerial = calendarDaySerial(now);
    const activeToday = serials.has(todaySerial);
    let current = 0;
    let cursor = activeToday ? todaySerial : todaySerial - 1;
    while (serials.has(cursor)) {
      current += 1;
      cursor -= 1;
    }
    let totalAttempts = 0;
    let totalQuestions = 0;
    for (const entry of entries) {
      totalAttempts += entry.attempts;
      totalQuestions += entry.questions;
    }
    return { current, longest, totalDays: entries.length, activeToday, totalAttempts, totalQuestions };
  }

  function calendarSummaryHtml(streaks) {
    let hint;
    if (streaks.totalDays === 0) hint = '完成第一次练习，就能点亮今天。';
    else if (streaks.current > 0 && streaks.activeToday) hint = '今天已点亮，继续保持。';
    else if (streaks.current > 0) hint = '今天还没练习，练一次就能续上。';
    else hint = '今天练一次，重新开始连续记录。';
    return `
      <div class="streak-card">
        <span class="streak-label">${icon('flame')} 当前连续练习</span>
        <div class="streak-value">${streaks.current}<small>天</small></div>
        <p class="streak-hint">${hint}</p>
      </div>
      <div class="calendar-mini-stats">
        <div class="calendar-mini-stat"><span>最长连续</span><strong>${streaks.longest}<small>天</small></strong></div>
        <div class="calendar-mini-stat"><span>累计练习天数</span><strong>${streaks.totalDays}<small>天</small></strong></div>
        <div class="calendar-mini-stat"><span>累计练习次数</span><strong>${streaks.totalAttempts}<small>次</small></strong></div>
      </div>
    `;
  }

  function practiceCalendarCardHtml() {
    const now = new Date();
    const todayKey = localDayKey(now);
    const currentKey = calendarMonthKey(now);
    let monthKey = normalizeCalendarMonth(ui.calendarMonthKey) || currentKey;
    if (monthKey > currentKey) monthKey = currentKey;
    ui.calendarMonthKey = monthKey === currentKey ? '' : monthKey;
    const [year, month] = monthKey.split('-').map(Number);
    const dayMap = getPracticeDayMap();
    const streaks = getPracticeStreaks(dayMap, now);
    const firstDay = new Date(year, month - 1, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const todaySerial = calendarDaySerial(now);
    const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
    const cells = [];
    for (let index = 0; index < startOffset; index += 1) {
      cells.push('<div class="calendar-day is-blank" aria-hidden="true"></div>');
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(year, month - 1, day, 12);
      const key = localDayKey(date);
      const entry = dayMap.get(key);
      const attempts = entry?.attempts || 0;
      const serial = calendarDaySerial(date);
      const isToday = key === todayKey;
      const isFuture = serial > todaySerial;
      const level = attempts >= 5 ? 4 : attempts >= 3 ? 3 : attempts >= 2 ? 2 : attempts ? 1 : 0;
      const classes = ['calendar-day'];
      if (attempts) classes.push('is-active', `level-${level}`);
      if (isToday) classes.push('is-today');
      if (isFuture) classes.push('is-future');
      const accuracy = attempts && entry.questions ? entry.correct / entry.questions : null;
      const title = attempts
        ? `${year}年${month}月${day}日 · 练习 ${attempts} 次 · 共 ${entry.questions} 题 · 正确率 ${formatPercent(accuracy)}`
        : `${year}年${month}月${day}日 · 没有练习记录`;
      cells.push(`
        <div class="${classes.join(' ')}" title="${esc(title)}" aria-label="${esc(title)}">
          <span class="calendar-day-num">${day}</span>
          ${attempts ? `<span class="calendar-day-count">${attempts} 次</span>` : ''}
        </div>`);
    }
    while (cells.length < 42) cells.push('<div class="calendar-day is-blank" aria-hidden="true"></div>');
    const isCurrent = monthKey === currentKey;
    return `
      <section class="chart-card calendar-card" id="practiceCalendar" aria-label="练习日历">
        <div class="calendar-layout">
          <aside class="calendar-summary" aria-label="连续练习统计">
            ${calendarSummaryHtml(streaks)}
          </aside>
          <div class="calendar-main">
            <div class="calendar-toolbar">
              <div>
                <div class="calendar-title">${icon('calendar')} ${year} 年 ${month} 月</div>
                <div class="calendar-sub">有练习的日期会被点亮，数字是当天完成的练习次数。</div>
              </div>
              <div class="calendar-nav">
                ${isCurrent ? '' : '<button class="calendar-today-btn" type="button" data-action="calendar-today">回到本月</button>'}
                <button class="calendar-nav-btn" type="button" data-action="calendar-prev" aria-label="上个月" title="上个月">${icon('arrow-left')}</button>
                <button class="calendar-nav-btn" type="button" data-action="calendar-next" aria-label="下个月" title="下个月" ${isCurrent ? 'disabled' : ''}>${icon('arrow-right')}</button>
              </div>
            </div>
            <div class="calendar-weekdays" aria-hidden="true">${weekdays.map((day) => `<span>${day}</span>`).join('')}</div>
            <div class="calendar-grid">${cells.join('')}</div>
            <div class="calendar-legend">
              <span>练习次数</span>
              <span class="calendar-legend-item"><i class="calendar-swatch level-1"></i>1 次</span>
              <span class="calendar-legend-item"><i class="calendar-swatch level-2"></i>2 次</span>
              <span class="calendar-legend-item"><i class="calendar-swatch level-3"></i>3-4 次</span>
              <span class="calendar-legend-item"><i class="calendar-swatch level-4"></i>5 次+</span>
              <span class="calendar-legend-today"><i></i>今天</span>
            </div>
            <p class="calendar-note">${icon('info')} 连续天数按自然日计算；今天还没练习时，当前连续保留到昨天。未完成的练习不计入。</p>
          </div>
        </div>
      </section>
    `;
  }

  function getRecentAttempts(limit = 6) {
    return state.attempts
      .slice()
      .sort((a, b) => getAttemptTime(b) - getAttemptTime(a))
      .slice(0, limit);
  }

  function bankActivityTime(bank) {
    const stats = getBankStats(bank.id);
    const bankTime = toDate(bank.updatedAt)?.getTime() || toDate(bank.createdAt)?.getTime() || 0;
    return Math.max(bankTime, stats.lastAt ? toDate(stats.lastAt)?.getTime() || 0 : 0);
  }

  function getSortedBanks() {
    return state.banks.slice().sort((a, b) => bankActivityTime(b) - bankActivityTime(a));
  }

  function findBank(bankId) {
    return state.banks.find((bank) => bank.id === bankId) || null;
  }

  function findQuestion(bank, questionId) {
    return bank?.questions.find((question) => question.id === questionId) || null;
  }

  function getLastActiveBank() {
    const recent = getRecentAttempts(1)[0];
    if (recent) {
      const bank = findBank(recent.bankId);
      if (bank) return bank;
    }
    return getSortedBanks()[0] || null;
  }

  function getQuestionCounts(bank) {
    const counts = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
    for (const question of bank.questions) counts[question.type] += 1;
    return counts;
  }

  function getBankSearchText(bank) {
    return [
      bank.title,
      bank.subject,
      bank.description,
      KIND_META[bank.kind]?.label,
      ...bank.questions.map((question) => question.stem),
      ...(bank.knowledgeAnalysis?.knowledgePoints || []).map((point) => point.name),
      ...(bank.weakAnalysis?.weakPoints || []).map((point) => point.name),
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function averageTone(accuracy) {
    if (accuracy === null || accuracy === undefined) return '';
    if (accuracy >= 0.8) return '';
    if (accuracy >= 0.6) return 'mid';
    return 'low';
  }

  // ============================================================
  // 提示条
  // ============================================================
  function toast(message, type = 'success', duration = 3600) {
    const root = $('#toastRoot');
    if (!root) return;
    while (root.children.length >= 2) root.firstElementChild.remove();
    const element = document.createElement('div');
    element.className = `toast ${type}`;
    element.setAttribute('role', 'status');
    element.title = '点击关闭';
    const iconName = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'circle-check';
    element.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
    element.addEventListener('click', () => element.remove());
    root.appendChild(element);
    setTimeout(() => {
      element.classList.add('is-leaving');
      setTimeout(() => element.remove(), 260);
    }, duration);
  }

  function clearToasts() {
    const root = $('#toastRoot');
    if (root) root.innerHTML = '';
  }

  // ============================================================
  // 通用页面片段
  // ============================================================
  function renderPageHead({ eyebrow = '', title, desc = '', actions = '' }) {
    return `
      <div class="page-head">
        <div class="page-head-copy">
          ${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}
          <h1 class="page-title">${title}</h1>
          ${desc ? `<p class="page-desc">${desc}</p>` : ''}
        </div>
        ${actions ? `<div class="page-head-actions">${actions}</div>` : ''}
      </div>
    `;
  }

  function emptyStateHtml({ iconName = 'library', title, text, action = '', className = '' }) {
    return `
      <div class="empty ${className}">
        <span class="empty-mark">${icon(iconName)}</span>
        <h3>${title}</h3>
        <p>${text}</p>
        ${action}
      </div>
    `;
  }

  function statCardHtml({ label, value, unit = '', note = '', iconName, tone = '' }) {
    return `
      <div class="stat-card ${tone ? `tone-${tone}` : ''}">
        <div class="stat-top">${icon(iconName)}<span>${label}</span></div>
        <div class="stat-value">${value}${unit ? `<span class="unit">${unit}</span>` : ''}</div>
        <div class="stat-note">${note}</div>
      </div>
    `;
  }

  function kindMeta(kind) {
    return KIND_META[kind] || KIND_META.import;
  }

  function bankCardHtml(bank, stats) {
    const kind = kindMeta(bank.kind);
    const counts = getQuestionCounts(bank);
    const tags = TYPE_ORDER.filter((type) => counts[type] > 0)
      .map((type) => `<span class="pill">${TYPE_META[type].short} ${counts[type]}</span>`)
      .join('');
    const hasAttempts = stats.attempts > 0;
    const level = averageTone(stats.accuracy);
    const width = stats.accuracy === null ? 0 : Math.round(stats.accuracy * 100);
    return `
      <article class="bank-card" data-kind="${esc(bank.kind)}" data-search="${esc(getBankSearchText(bank))}">
        <div class="bank-top">
          <span class="bank-subject">${esc(bank.subject || kind.label)}</span>
          <span class="bank-kind">${icon(kind.icon)}${esc(kind.label)}</span>
        </div>
        <a class="bank-title" href="#/bank/${encodeURIComponent(bank.id)}">${esc(bank.title)}</a>
        <p class="bank-desc">${esc(bank.description || '还没有简介，点击查看题目。')}</p>
        <div class="bank-tags">${tags || `<span class="pill">共 ${bank.questions.length} 题</span>`}</div>
        <div class="bank-accuracy">
          <span class="bank-accuracy-label">正确率</span>
          <span class="bank-progress"><i class="${level}" style="width:${width}%"></i></span>
          <span class="bank-accuracy-value ${hasAttempts ? '' : 'is-empty'}">${hasAttempts ? formatPercent(stats.accuracy) : '未练习'}</span>
        </div>
        <div class="bank-extra">
          ${hasAttempts
            ? `<span>已练 <strong>${stats.attempts}</strong> 次</span><span>错误率 <strong>${formatPercent(stats.errorRate)}</strong></span>`
            : '<span>还没有练习记录</span>'}
        </div>
        <div class="bank-card-foot">
          <button class="btn btn-primary btn-sm" type="button" data-action="start-quiz" data-bank="${esc(bank.id)}" data-source="all">${icon('play')}开始练习</button>
          <a class="btn btn-ghost btn-sm" href="#/bank/${encodeURIComponent(bank.id)}">查看</a>
        </div>
        ${bankWeakAiCompactHtml(bank, stats)}
      </article>
    `;
  }

  function knowledgeAnalysisHtml(analysis) {
    if (!analysis) return '';
    const points = Array.isArray(analysis.knowledgePoints) ? analysis.knowledgePoints : [];
    const path = Array.isArray(analysis.learningPath) ? analysis.learningPath : [];
    const focus = Array.isArray(analysis.examFocus) ? analysis.examFocus : [];
    return `
      <div class="analysis-result knowledge-result">
        <div class="analysis-meta-row">
          <span class="ai-chip">${icon('sparkles')} AI 课程知识点</span>
          ${analysis.course ? `<span class="ai-course-name">${esc(analysis.course)}</span>` : ''}
          <span class="ai-timestamp">${esc(formatDateTime(analysis.generatedAt))}</span>
        </div>
        ${analysis.overview ? `<p class="analysis-overview">${esc(analysis.overview)}</p>` : ''}
        <div class="knowledge-points">
          ${points
            .map((point, index) => {
              const importance = KNOWLEDGE_IMPORTANCE_META[point.importance] || KNOWLEDGE_IMPORTANCE_META.medium;
              const difficulty = DIFFICULTY_META[point.difficulty] || DIFFICULTY_META.medium;
              return `
                <article class="knowledge-point is-${esc(point.importance || 'medium')}">
                  <div class="knowledge-point-head">
                    <span class="knowledge-index">${pad2(index + 1)}</span>
                    <strong>${esc(point.name)}</strong>
                  </div>
                  <div class="knowledge-tags">
                    <span class="analysis-level is-${esc(point.importance || 'medium')}">${esc(importance.label)}</span>
                    <span class="analysis-level is-soft">${esc(difficulty.label)}</span>
                  </div>
                  ${point.summary ? `<p>${esc(point.summary)}</p>` : ''}
                  ${point.tip ? `<div class="knowledge-tip">${icon('lightbulb')}<span>${esc(point.tip)}</span></div>` : ''}
                </article>
              `;
            })
            .join('')}
        </div>
        ${
          path.length
            ? `<div class="analysis-block">
                <h4 class="analysis-block-title">${icon('layers')} 学习路径</h4>
                <ol class="analysis-steps">${path.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
              </div>`
            : ''
        }
        ${
          focus.length
            ? `<div class="analysis-block">
                <h4 class="analysis-block-title">${icon('target')} 常见考点与易错点</h4>
                <div class="analysis-chips">${focus.map((item) => `<span>${esc(item)}</span>`).join('')}</div>
              </div>`
            : ''
        }
        <p class="analysis-disclaimer">${icon('info')} AI 根据课程内容归纳，建议结合教材或课程大纲核对。</p>
      </div>
    `;
  }

  function weakAnalysisMetaHtml(analysis, stats) {
    const parts = [];
    if (Number(analysis.attemptCount) > 0) parts.push(`${Number(analysis.attemptCount)} 次练习`);
    if (Number(analysis.answerCount) > 0) parts.push(`${Number(analysis.answerCount)} 题次`);
    if (analysis.generatedAt) parts.push(formatDateTime(analysis.generatedAt));
    const stale = weakAnalysisIsStale(analysis, stats);
    return `
      <div class="analysis-meta-line">
        <span>${esc(parts.join(' · ') || 'AI 已完成分析')}</span>
        ${stale ? '<span class="ai-stale">有新练习，结果可能已过期</span>' : ''}
      </div>
    `;
  }

  function weakAnalysisCompactHtml(analysis, stats) {
    const points = Array.isArray(analysis.weakPoints) ? analysis.weakPoints : [];
    const summary = analysis.summary || 'AI 已完成薄弱知识点分析。';
    return `
      <p class="analysis-summary">${esc(summary)}</p>
      ${
        points.length
          ? `<div class="weak-chips">${points
              .slice(0, 3)
              .map((point) => {
                const level = WEAK_LEVEL_META[point.level] || WEAK_LEVEL_META.medium;
                return `<span class="weak-chip is-${esc(point.level || 'medium')}">${esc(point.name)}<small>${esc(level.label)}</small></span>`;
              })
              .join('')}</div>`
          : ''
      }
      ${weakAnalysisMetaHtml(analysis, stats)}
    `;
  }

  function weakAnalysisFullHtml(analysis, stats) {
    const points = Array.isArray(analysis.weakPoints) ? analysis.weakPoints : [];
    const nextSteps = Array.isArray(analysis.nextSteps) ? analysis.nextSteps : [];
    const summary = analysis.summary || 'AI 已完成薄弱知识点分析。';
    return `
      <div class="analysis-result weak-result">
        <p class="analysis-overview">${esc(summary)}</p>
        ${
          points.length
            ? `<div class="weak-point-list">${points
                .map((point, index) => {
                  const level = WEAK_LEVEL_META[point.level] || WEAK_LEVEL_META.medium;
                  return `
                    <article class="weak-point-card is-${esc(point.level || 'medium')}">
                      <div class="weak-point-head">
                        <span class="weak-index">${pad2(index + 1)}</span>
                        <strong>${esc(point.name)}</strong>
                        <span class="analysis-level is-${esc(point.level || 'medium')}">${esc(level.label)}</span>
                      </div>
                      ${point.evidence ? `<p class="weak-evidence"><span>依据</span>${esc(point.evidence)}</p>` : ''}
                      ${point.suggestion ? `<div class="weak-advice">${icon('lightbulb')}<p>${esc(point.suggestion)}</p></div>` : ''}
                    </article>
                  `;
                })
                .join('')}</div>`
            : `<div class="weak-clear">${icon('circle-check')}从当前数据看，暂时没有发现明显的薄弱知识点。</div>`
        }
        ${
          nextSteps.length
            ? `<div class="analysis-block">
                <h4 class="analysis-block-title">${icon('arrow-right')} 下一步可以这样做</h4>
                <ol class="analysis-steps">${nextSteps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
              </div>`
            : ''
        }
        ${weakAnalysisMetaHtml(analysis, stats)}
        <p class="analysis-disclaimer">${icon('info')} AI 根据历史作答归纳，建议结合题目、答案与解析核对。</p>
      </div>
    `;
  }

  function bankWeakAiCompactHtml(bank, stats) {
    const analysis = bank.weakAnalysis;
    const stale = weakAnalysisIsStale(analysis, stats);
    const canAnalyze = stats.attempts > 0;
    const label = analysis ? '重新分析' : 'AI 分析薄弱知识点';
    return `
      <div class="bank-ai-compact" data-ai-weak-card="${esc(bank.id)}">
        <div class="bank-ai-head">
          <span class="ai-chip">${icon('sparkles')} AI 薄弱知识点</span>
          ${stale ? '<span class="ai-stale-pill">有新练习</span>' : ''}
        </div>
        ${
          analysis
            ? weakAnalysisCompactHtml(analysis, stats)
            : `<p class="ai-empty">${
                stats.attempts
                  ? '根据你的练习记录，找出最需要巩固的知识点。'
                  : '完成一次练习后，AI 会在这里分析你的薄弱知识点。'
              }</p>`
        }
        ${
          canAnalyze
            ? `<div class="bank-ai-actions">
                ${analysis ? `<a class="ai-more-link" href="#/bank/${encodeURIComponent(bank.id)}">完整分析 ${icon('arrow-right')}</a>` : ''}
                <button class="ai-analyze-btn" type="button" data-action="analyze-weakness" data-bank="${esc(bank.id)}" data-idle-label="${esc(label)}">
                  ${icon('sparkles')}<span class="ai-analyze-label">${esc(label)}</span>
                </button>
              </div>`
            : ''
        }
      </div>
    `;
  }

  function bankKnowledgePanelHtml(bank) {
    const analysis = bank.knowledgeAnalysis;
    const label = analysis ? '重新分析课程知识点' : 'AI 分析课程知识点';
    return `
      <section class="ai-panel ai-panel--knowledge" id="bankKnowledgeAnalysis" data-ai-panel="knowledge" data-bank-id="${esc(bank.id)}">
        <div class="ai-panel-head">
          <div class="ai-panel-heading">
            <span class="ai-kicker">${icon('sparkles')} AI COURSE MAP</span>
            <h2>AI 课程知识点</h2>
            <p>让 AI 把题库背后的课程结构梳理成知识点、学习路径与常见考点。</p>
          </div>
          <div class="ai-panel-actions">
            <button class="ai-analyze-btn ai-analyze-btn--panel" type="button" data-action="analyze-knowledge" data-bank="${esc(bank.id)}" data-idle-label="${esc(label)}">
              ${icon('sparkles')}<span class="ai-analyze-label">${esc(label)}</span>
            </button>
          </div>
        </div>
        <div class="ai-panel-body">
          ${
            analysis
              ? knowledgeAnalysisHtml(analysis)
              : `<div class="ai-empty-state">
                  <span class="ai-empty-icon">${icon('layers')}</span>
                  <div>
                    <strong>还没有课程知识点分析</strong>
                    <p>点击右上角的「AI 分析课程知识点」，让 AI 帮你梳理这套题背后的知识结构。</p>
                  </div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function bankWeakPanelHtml(bank) {
    const stats = getBankStats(bank.id);
    const analysis = bank.weakAnalysis;
    const label = analysis ? '重新分析薄弱知识点' : 'AI 分析薄弱知识点';
    const canAnalyze = stats.attempts > 0;
    return `
      <section class="ai-panel ai-panel--weak" id="bankWeakAnalysis" data-ai-panel="weak" data-bank-id="${esc(bank.id)}">
        <div class="ai-panel-head">
          <div class="ai-panel-heading">
            <span class="ai-kicker">${icon('sparkles')} AI LEARNING DIAGNOSIS</span>
            <h2>薄弱知识点分析</h2>
            <p>AI 会根据你的练习数据归纳薄弱知识点，并给出下一步的复习建议。</p>
          </div>
          <div class="ai-panel-actions">
            ${
              canAnalyze
                ? `<button class="ai-analyze-btn ai-analyze-btn--panel" type="button" data-action="analyze-weakness" data-bank="${esc(bank.id)}" data-idle-label="${esc(label)}">
                    ${icon('sparkles')}<span class="ai-analyze-label">${esc(label)}</span>
                  </button>`
                : ''
            }
          </div>
        </div>
        <div class="ai-panel-body">
          ${
            analysis
              ? weakAnalysisFullHtml(analysis, stats)
              : `<div class="ai-empty-state">
                  <span class="ai-empty-icon">${icon('target')}</span>
                  <div>
                    <strong>${canAnalyze ? '还没有进行 AI 薄弱点分析' : '先完成一次练习吧'}</strong>
                    <p>${
                      canAnalyze
                        ? '点击右上角的「AI 分析薄弱知识点」，AI 会结合你的正确率、最近一次作答和错题解析进行诊断。'
                        : '只有真实作答才能反映薄弱知识点。完成一次练习后，再回来让 AI 帮你分析。'
                    }</p>
                  </div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function weakListHtml(items) {
    if (!items.length) return '<p class="field-hint">目前还没有可以分析的题目，先去练几题吧。</p>';
    return `
      <div class="weak-list">
        ${items
          .map(
            (item) => `
          <a class="weak-item" href="#/bank/${encodeURIComponent(item.bank.id)}">
            <div>
              <div class="weak-stem">${esc(item.question.stem)}</div>
              <div class="weak-meta">${esc(truncate(item.bank.title, 22))} · 已练 ${item.stats.attempts} 次</div>
            </div>
            <div class="weak-rate">
              <strong>${formatPercent(item.errorRate)}</strong>
              <span>错误率</span>
            </div>
          </a>
        `,
          )
          .join('')}
      </div>
    `;
  }

  function recentAttemptsHtml(attempts) {
    if (!attempts.length) return '<p class="field-hint">还没有练习记录。完成一次测验后，这里会出现你的成绩。</p>';
    const items = [];
    for (const attempt of attempts) {
      const bank = findBank(attempt.bankId);
      if (!bank) continue;
      const accuracy = getAttemptAccuracy(attempt);
      const tone = accuracy >= 0.8 ? '' : accuracy >= 0.6 ? 'mid' : 'low';
      items.push(`
        <div class="recent-item">
          <div class="recent-score ${tone}">${Math.round(accuracy * 100)}%</div>
          <div class="recent-main">
            <a class="recent-title" href="#/bank/${encodeURIComponent(bank.id)}">${esc(bank.title)}</a>
            <div class="recent-meta">${MODE_LABELS[attempt.mode] || '练习'} · 答对 ${getAttemptCorrect(attempt)}/${getAttemptTotal(attempt)} 题</div>
          </div>
          <div class="recent-time">${formatDateTime(attempt.finishedAt || attempt.startedAt)}</div>
        </div>
      `);
    }
    if (!items.length) return '<p class="field-hint">练习记录暂时无法显示。</p>';
    return `<div class="recent-list">${items.join('')}</div>`;
  }

  function optionsStaticHtml(question, given, showGiven) {
    const options = getDisplayOptions(question);
    if (!options.length) return '';
    const correctIndexes = new Set(
      question.type === 'multi'
        ? Array.isArray(question.answer)
          ? question.answer
          : []
        : [getCorrectIndex(question)].filter((index) => index >= 0),
    );
    const givenIndexes = new Set();
    if (showGiven) {
      if (question.type === 'judge') {
        const givenIndex = given === true ? 0 : given === false ? 1 : -1;
        if (givenIndex >= 0) givenIndexes.add(givenIndex);
      } else if (question.type === 'single') {
        const givenIndex = Number.isInteger(Number(given)) ? Number(given) : -1;
        if (givenIndex >= 0) givenIndexes.add(givenIndex);
      } else if (question.type === 'multi' && Array.isArray(given)) {
        for (const value of given) {
          const index = Number(value);
          if (Number.isInteger(index) && index >= 0 && index < options.length) givenIndexes.add(index);
        }
      }
    }
    return `
      <div class="option-static">
        ${options
          .map((text, index) => {
            const classes = ['option-static-item'];
            if (correctIndexes.has(index)) classes.push('correct');
            else if (givenIndexes.has(index)) classes.push('wrong');
            return `
              <div class="${classes.join(' ')}">
                <span class="option-static-key">${optionLetter(index)}</span>
                <span>${richText(text, question)}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function answerLineHtml(question, given, showGiven) {
    const correctLabel = question.type === 'essay' ? '参考答案' : '正确答案';
    if (showGiven) {
      const right = isGivenCorrect(question, given);
      const essayScore = question.type === 'essay' ? scoreEssayAnswer(question, given) : null;
      return `
        <div class="answer-line">
          <span>${correctLabel}</span>
          <strong>${richText(correctAnswerDisplay(question), question)}</strong>
          <span>·</span>
          <span>你的答案</span>
          <span class="${right ? '' : 'your-wrong'}">${richText(givenAnswerDisplay(question, given), question)}</span>
          ${essayScore ? `<span>·</span><span>得分</span><strong>${essayScore.earned} / ${essayScore.maxScore}</strong>` : ''}
        </div>
      `;
    }
    return `
      <div class="answer-line">
        <span>${correctLabel}</span>
        <strong>${richText(correctAnswerDisplay(question), question)}</strong>
      </div>
    `;
  }

  function essayRubricHtml(question, given, showMatched) {
    const keywords = essayKeywordsOf(question);
    if (!keywords.length) return '';
    const score = showMatched ? scoreEssayAnswer(question, given) : null;
    const items = score ? score.items : keywords.map((item) => ({ ...item, matched: false }));
    const maxScore = items.reduce((sum, item) => sum + item.points, 0);
    return `
      <div class="essay-rubric">
        <div class="essay-rubric-head">
          <span>评分要点</span>
          ${score ? `<strong>得分 ${score.earned} / ${score.maxScore}</strong>` : `<span>满分 ${maxScore} 分</span>`}
        </div>
        <ul class="essay-rubric-list">
          ${items
            .map(
              (item) => `
                <li class="essay-rubric-item ${score ? (item.matched ? 'is-hit' : 'is-miss') : ''}">
                  <span class="essay-rubric-mark">${score ? icon(item.matched ? 'circle-check' : 'circle-x') : icon('target')}</span>
                  <span class="essay-rubric-text">
                    <strong>${richText(item.text, question)}</strong>
                    ${item.alternatives?.length ? `<small>也接受：${item.alternatives.map((text) => richText(text, question)).join(' / ')}</small>` : ''}
                  </span>
                  <span class="essay-rubric-points">${item.points} 分</span>
                </li>
              `,
            )
            .join('')}
        </ul>
      </div>
    `;
  }

  function explanationHtml(explanation, question = null) {
    return `
      <div class="explanation">
        ${icon('lightbulb')}
        <div><span class="explanation-label">解析</span>　${richText(explanation || '暂无解析。', question)}</div>
      </div>
    `;
  }

  function questionDetailsHtml({ position, question, metaHtml, given, showGiven = false, bodyExtra = '', open = false }) {
    return `
      <details class="question-item" data-type="${question.type}" ${open ? 'open' : ''}>
        <summary>
          <span class="q-index">${String(position).padStart(2, '0')}</span>
          <div class="q-main">
            <div class="q-meta">${metaHtml}</div>
            <div class="q-stem">${renderStem(question.stem, question)}</div>
          </div>
          ${icon('chevron-right', 'q-chevron')}
        </summary>
        <div class="q-body">
          <div class="q-divider"></div>
          ${questionFiguresHtml(question)}
          ${optionsStaticHtml(question, given, showGiven)}
          ${answerLineHtml(question, given, showGiven)}
          ${question.type === 'essay' ? essayRubricHtml(question, given, showGiven) : ''}
          ${explanationHtml(question.explanation, question)}
          ${bodyExtra}
        </div>
      </details>
    `;
  }

  // ============================================================
  // 更新公告
  // ============================================================
  let announcementSeenMemory = '';

  function announcementSeenVersion() {
    try {
      return localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) || announcementSeenMemory;
    } catch {
      return announcementSeenMemory;
    }
  }

  function markAnnouncementsSeen() {
    announcementSeenMemory = APP_VERSION;
    try {
      localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, APP_VERSION);
    } catch {
      // 本地存储不可用时只记录在内存中。
    }
  }

  function announcementBannerHtml() {
    const latest = CHANGELOG.find((entry) => entry.version === APP_VERSION) || CHANGELOG[0];
    if (!latest) return '';
    return `
      <section class="announcement-banner" aria-label="最新更新公告">
        <span class="announcement-icon" aria-hidden="true">${icon('sparkles')}</span>
        <div class="announcement-copy">
          <div class="announcement-meta">
            <span class="announcement-badge">v${esc(latest.version)} 更新</span>
            <span class="announcement-date">${esc(latest.date)}</span>
          </div>
          <strong>${esc(latest.title)}</strong>
          <p>${esc(latest.summary)}</p>
        </div>
        <button class="btn btn-ghost btn-sm announcement-open" type="button" data-action="open-announcements">查看更新内容 ${icon('arrow-right')}</button>
      </section>
    `;
  }

  function openAnnouncementModal() {
    const latestVersion = CHANGELOG.find((entry) => entry.version === APP_VERSION)?.version || APP_VERSION;
    openModal(`
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal announcement-modal" role="dialog" aria-modal="true" aria-labelledby="announcementTitle" tabindex="-1">
          <div class="modal-head">
            <div>
              <div class="modal-kicker">更新公告</div>
              <h2 class="modal-title" id="announcementTitle">题炼更新日志</h2>
              <p class="modal-desc">每次更新了什么，都记在这里。当前版本 v${esc(latestVersion)}。</p>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x')}</button>
          </div>
          <div class="announcement-list">
            ${CHANGELOG.map(
              (entry, index) => `
                <article class="announcement-item ${index === 0 ? 'is-latest' : ''}">
                  <div class="announcement-item-head">
                    <span class="announcement-version">v${esc(entry.version)}</span>
                    <time datetime="${esc(entry.date)}">${esc(entry.date)}</time>
                    ${index === 0 ? '<span class="announcement-new">最新</span>' : ''}
                  </div>
                  <h3>${esc(entry.title)}</h3>
                  <ul>${entry.items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
                </article>
              `,
            ).join('')}
          </div>
          <div class="modal-actions">
            <button class="btn btn-primary" type="button" data-action="close-modal" data-autofocus>${icon('check')}知道了</button>
          </div>
        </div>
      </div>
    `);
  }

  // ============================================================
  // 学习台
  // ============================================================
  function renderHomePage() {
    const stats = getGlobalStats();
    const banks = getSortedBanks();
    const recentBanks = banks.slice(0, 3);
    const recentAttempts = getRecentAttempts(4);
    const lastBank = getLastActiveBank();
    const weakItems = getWeakQuestionItems(4);
    const wrongCount = getAllWrongItems().length;
    const totalQuestions = state.banks.reduce((sum, bank) => sum + bank.questions.length, 0);
    const accuracyText = stats.accuracy === null ? '—' : formatPercent(stats.accuracy);

    const heroSecondary = lastBank
      ? `<button class="btn btn-ghost btn-lg" type="button" data-action="start-quiz" data-bank="${esc(lastBank.id)}" data-source="all" title="${esc(lastBank.title)}">${icon('play')}开始刷题</button>`
      : '';

    const hero = `
      <section class="hero">
        <div class="hero-copy">
          <div class="hero-eyebrow">${icon('sparkles')} ${todayLabel()} · ${greetingText()}</div>
          <h1>把一道题，<br><em>炼成一套题。</em></h1>
          <p>输入一道题、一个主题，或一段资料，生成专属题库；在一次次练习里，让错误率成为你进步的刻度。</p>
          <div class="hero-actions">
            <a class="btn btn-accent btn-lg" href="#/new">${icon('plus')}新建题库${icon('arrow-right')}</a>
            ${heroSecondary}
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="hero-halo"></div>
          <img class="hero-elysia" src="elysia-hero.webp" alt="" width="1198" height="1151">
          <span class="hero-star hero-star--one"></span>
          <span class="hero-star hero-star--two"></span>
          <span class="hero-star hero-star--three"></span>
        </div>
      </section>
    `;

    const statCards = `
      <div class="stat-grid">
        ${statCardHtml({
          label: '累计答题',
          value: stats.total,
          unit: '题',
          note: `${stats.attempts} 次练习`,
          iconName: 'circle-check',
          tone: 'accent',
        })}
        ${statCardHtml({
          label: '综合正确率',
          value: accuracyText,
          note: stats.total ? `错误率 ${formatPercent(stats.errorRate)}` : '完成一次测验即可生成',
          iconName: 'target',
          tone: 'gold',
        })}
        ${statCardHtml({
          label: '待巩固错题',
          value: wrongCount,
          unit: '题',
          note: '最近一次作答仍错误',
          iconName: 'alert',
          tone: 'red',
        })}
        ${statCardHtml({
          label: '我的题库',
          value: state.banks.length,
          unit: '个',
          note: `共 ${totalQuestions} 道题`,
          iconName: 'library',
        })}
      </div>
    `;

    const bankSection = banks.length
      ? `
        <div class="section-head">
          <div>
            <h2 class="section-title">最近题库</h2>
            <p class="section-desc">从上次停下的地方，继续往前一点。</p>
          </div>
          <a class="section-link" href="#/banks">全部题库 ${icon('arrow-right')}</a>
        </div>
        <div class="bank-grid">
          ${recentBanks.map((bank) => bankCardHtml(bank, getBankStats(bank.id))).join('')}
        </div>
      `
      : emptyStateHtml({
          iconName: 'library',
          title: '题库还是空的',
          text: '输入一道题、一个主题，或者粘贴一段学习资料，炼出你的第一个题库。',
          action: `<a class="btn btn-primary" href="#/new">${icon('plus')}新建题库</a>`,
        });

    let lowerSection = '';
    if (state.banks.length && stats.attempts > 0) {
      lowerSection = `
        <div class="dash-grid">
          <div class="panel">
            <div class="panel-head">
              <div>
                <div class="panel-title">${icon('target')}最需要巩固</div>
                <div class="panel-sub">按错误率排序，点击可回到对应题库。</div>
              </div>
              <a class="section-link" href="#/wrong">错题本 ${icon('arrow-right')}</a>
            </div>
            ${weakListHtml(weakItems)}
          </div>
          <div class="panel">
            <div class="panel-head">
              <div>
                <div class="panel-title">${icon('clock')}最近练习</div>
                <div class="panel-sub">每一次提交，都在更新你的错误率。</div>
              </div>
              <a class="section-link" href="#/stats">数据统计 ${icon('arrow-right')}</a>
            </div>
            ${recentAttemptsHtml(recentAttempts)}
          </div>
        </div>
      `;
    } else if (state.banks.length && stats.attempts === 0) {
      lowerSection = `
        <div class="dash-grid">
          <div class="panel">
            <div class="panel-head">
              <div>
                <div class="panel-title">${icon('zap')}这样用，更有效</div>
                <div class="panel-sub">题库、练习和错题本会自动连成一条学习闭环。</div>
              </div>
            </div>
            <div class="side-steps">
              <div class="side-step">
                <span class="side-step-num">1</span>
                <div class="side-step-copy"><strong>先做一次小测验</strong>从示例题库或自己生成的题库开始，练习模式会即时给出答案与解析。</div>
              </div>
              <div class="side-step">
                <span class="side-step-num">2</span>
                <div class="side-step-copy"><strong>让错题本替你记重点</strong>最近一次仍答错的题会被收进错题本，下一次答对就会自动移出。</div>
              </div>
              <div class="side-step">
                <span class="side-step-num">3</span>
                <div class="side-step-copy"><strong>用数据决定下一步</strong>在「数据统计」里看错误率趋势，把时间留给最值得巩固的题。</div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head">
              <div>
                <div class="panel-title">${icon('lightbulb')}两个小提醒</div>
                <div class="panel-sub">不必追求一次全对，稳定地减少错误就好。</div>
              </div>
            </div>
            <div class="side-tip"><span>${icon('target')}</span><div><strong>错题本按「最近一次」更新。</strong>同一道题，下一次答对就会自动移出。</div></div>
            <div class="side-tip"><span>${icon('shield')}</span><div><strong>数据只在当前浏览器里。</strong>换电脑或清理浏览器前，记得先导出备份。</div></div>
            <div class="side-tip"><span>${icon('sparkles')}</span><div><strong>AI 生成后先扫一眼题目。</strong>如果有不严谨的地方，可以用更具体的题目或资料重新生成。</div></div>
          </div>
        </div>
      `;
    }

    return `${hero}${announcementBannerHtml()}${statCards}${bankSection}${lowerSection}`;
  }

  // ============================================================
  // 我的题库
  // ============================================================
  function renderBanksPage() {
    const banks = getSortedBanks();
    const totalQuestions = state.banks.reduce((sum, bank) => sum + bank.questions.length, 0);
    const head = renderPageHead({
      eyebrow: `${icon('library')} 题库`,
      title: '我的题库',
      desc: '每一个题库，都是一组被你拆解过的知识点。选择一个开始练习，或者继续新建。',
      actions: `<a class="btn btn-primary" href="#/new">${icon('plus')}新建题库</a>`,
    });

    if (!banks.length) {
      return `${head}${emptyStateHtml({
        iconName: 'library',
        title: '还没有题库',
        text: '输入一道题、一个主题，或粘贴一段资料，开始炼出第一套题库。',
        action: `<a class="btn btn-primary" href="#/new">${icon('plus')}新建题库</a>`,
      })}`;
    }

    return `
      ${head}
      <div class="bank-toolbar">
        <div class="search-box">
          ${icon('search')}
          <input id="bankSearch" type="search" placeholder="搜索题库名称、学科或题干…" autocomplete="off" aria-label="搜索题库">
        </div>
        <span class="toolbar-note" id="bankListCount">${banks.length} 个题库 · 共 ${totalQuestions} 道题</span>
      </div>
      <div class="bank-grid" id="bankGrid">
        ${banks.map((bank) => bankCardHtml(bank, getBankStats(bank.id))).join('')}
      </div>
      <div class="empty no-result hidden" id="noBankResult">
        <span class="empty-mark">${icon('search')}</span>
        <h3>没有找到匹配的题库</h3>
        <p>换一个更短的关键词试试，或者新建一个题库。</p>
      </div>
    `;
  }

  function attachBanksPage() {
    const input = $('#bankSearch');
    const grid = $('#bankGrid');
    if (!input || !grid) return;
    const cards = $$('.bank-card', grid);
    const noResult = $('#noBankResult');
    const countLabel = $('#bankListCount');
    const total = cards.length;
    const totalQuestions = state.banks.reduce((sum, bank) => sum + bank.questions.length, 0);

    const applyFilter = () => {
      const query = input.value.trim().toLowerCase();
      let visible = 0;
      for (const card of cards) {
        const haystack = card.dataset.search || '';
        const matched = !query || haystack.includes(query);
        card.classList.toggle('hidden', !matched);
        if (matched) visible += 1;
      }
      if (noResult) noResult.classList.toggle('hidden', visible !== 0);
      if (countLabel) {
        countLabel.textContent = query
          ? `${visible} / ${total} 个题库`
          : `${total} 个题库 · 共 ${totalQuestions} 道题`;
      }
    };

    input.addEventListener('input', applyFilter);
  }

  // ============================================================
  // 题库详情
  // ============================================================
  function renderBankDetailPage(bank) {
    const stats = getBankStats(bank.id);
    const wrongCount = getWrongIds(bank.id).length;
    const counts = getQuestionCounts(bank);
    const questionStats = getQuestionStats(bank.id);
    const kind = kindMeta(bank.kind);
    const filterButtons = [
      { key: 'all', label: '全部', count: bank.questions.length },
      ...TYPE_ORDER.filter((type) => counts[type] > 0).map((type) => ({
        key: type,
        label: TYPE_META[type].short,
        count: counts[type],
      })),
    ];

    const hero = `
      <div class="bank-hero">
        <div class="bank-hero-copy">
          <div class="bank-hero-meta">
            <span class="pill">${icon(kind.icon)} ${esc(kind.label)}</span>
            <span class="pill">${icon('book')} ${esc(bank.subject || '未分类')}</span>
            <span class="pill">${icon('clock')} 创建于 ${formatDate(bank.createdAt)}</span>
          </div>
          <h1>${esc(bank.title)}</h1>
          <p class="bank-hero-desc">${esc(bank.description || '这个题库还没有简介。')}</p>
          <div class="bank-hero-actions">
            <button class="btn btn-primary" type="button" data-action="start-quiz" data-bank="${esc(bank.id)}" data-source="all">${icon('play')}开始测验</button>
            <button class="btn btn-accent" type="button" data-action="expand-bank" data-bank="${esc(bank.id)}">${icon('plus')}继续加题</button>
            ${wrongCount ? `<button class="btn btn-accent" type="button" data-action="start-quiz" data-bank="${esc(bank.id)}" data-source="wrong">${icon('alert')}只练错题 ${wrongCount}</button>` : ''}
            <button class="btn btn-ghost" type="button" data-action="rename-bank" data-bank="${esc(bank.id)}">${icon('edit')}重命名</button>
            <button class="btn btn-danger-ghost" type="button" data-action="delete-bank" data-bank="${esc(bank.id)}">${icon('trash')}删除</button>
          </div>
        </div>
        <div class="bank-hero-stats">
          <div class="bank-hero-stat">
            <strong>${bank.questions.length}</strong>
            <span>道题目</span>
            <small>${Object.entries(counts).filter(([, n]) => n > 0).map(([type, n]) => `${TYPE_META[type].short} ${n}`).join(' · ')}</small>
          </div>
          <div class="bank-hero-stat">
            <strong>${stats.attempts}</strong>
            <span>次练习</span>
            <small>${wrongCount ? `${wrongCount} 道待巩固` : '暂无错题'}</small>
          </div>
          <div class="bank-hero-stat">
            <strong>${formatPercent(stats.accuracy)}</strong>
            <span>正确率</span>
            <small>${stats.total ? `答对 ${stats.correct} / ${stats.total}` : '还没有练习记录'}</small>
          </div>
          <div class="bank-hero-stat">
            <strong>${formatPercent(stats.errorRate)}</strong>
            <span>错误率</span>
            <small>${stats.total ? `累计 ${stats.wrong} 题次` : '还没有练习记录'}</small>
          </div>
        </div>
      </div>
    `;

    const questions = bank.questions
      .map((question, index) => {
        const stat = questionStats.get(question.id);
        const accuracy = stat?.attempts ? stat.correct / stat.attempts : null;
        const statClass = !stat?.attempts ? 'stat-none' : accuracy >= 0.8 ? 'stat-ok' : accuracy < 0.6 ? 'stat-warn' : '';
        const meta = `
          ${questionTypeBadge(question.type)}
          ${stat?.attempts ? `<span class="${statClass}">正确率 ${formatPercent(accuracy)}</span><span>已练 ${stat.attempts} 次</span>` : '<span class="stat-none">尚未练习</span>'}
        `;
        return questionDetailsHtml({
          position: index + 1,
          question,
          metaHtml: meta,
          given: undefined,
          showGiven: false,
        });
      })
      .join('');

    return `
      <a class="back-link" href="#/banks">${icon('arrow-left')}返回我的题库</a>
      ${hero}
      ${bankKnowledgePanelHtml(bank)}
      <section class="question-area">
        <div class="section-head compact">
          <div>
            <h2 class="section-title">题目与解析 <small>共 ${bank.questions.length} 题</small></h2>
            <p class="section-desc">点击任意题目，展开选项、正确答案和解析。</p>
          </div>
        </div>
        <div class="question-toolbar">
          <div class="filter-chips" id="bankQuestionFilters">
            ${filterButtons
              .map(
                (item) => `
              <button class="filter-chip ${item.key === 'all' ? 'is-active' : ''}" type="button" data-filter="${item.key}" aria-pressed="${item.key === 'all'}">
                ${item.label} <small>${item.count}</small>
              </button>
            `,
              )
              .join('')}
          </div>
          <span class="toolbar-note">${wrongCount ? `${wrongCount} 道最近答错` : '还没有错题'}</span>
        </div>
        <div class="question-list" id="bankQuestionList">${questions}</div>
      </section>
      ${bankWeakPanelHtml(bank)}
    `;
  }

  function attachBankDetailPage() {
    const chips = $$('#bankQuestionFilters .filter-chip');
    const items = $$('#bankQuestionList .question-item');
    for (const chip of chips) {
      chip.addEventListener('click', () => {
        const filter = chip.dataset.filter || 'all';
        for (const other of chips) {
          const active = other === chip;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        }
        for (const item of items) {
          item.classList.toggle('hidden', filter !== 'all' && item.dataset.type !== filter);
        }
      });
    }
  }

  // ============================================================
  // AI 学习分析
  // ============================================================
  function analysisConfig() {
    return {
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: settings.apiKey,
    };
  }

  function visionConfig() {
    return {
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.visionModel || settings.model,
      apiKey: settings.apiKey,
    };
  }

  function ensureAnalysisAi(featureLabel) {
    const status = getAiStatus();
    if (status.ready) return true;
    openConfirm({
      title: '需要先配置 AI 接口',
      descHtml: `<p>${esc(featureLabel)}需要调用 AI 模型。</p><p>${esc(status.text)}</p>`,
      confirmLabel: '去 AI 设置',
      cancelLabel: '稍后再试',
      tone: 'primary',
      iconName: 'sparkles',
      onConfirm: () => navigate('settings'),
    });
    return false;
  }

  function analysisErrorMessage(error) {
    return AI.humanizeAiError(error);
  }

  function setAnalysisBusy(kind, bankId, busy) {
    const action = kind === 'weak' ? 'analyze-weakness' : 'analyze-knowledge';
    for (const button of $$('[data-action]')) {
      if (button.dataset.action !== action || button.dataset.bank !== bankId) continue;
      button.disabled = busy;
      button.classList.toggle('is-busy', busy);
      button.setAttribute('aria-busy', String(busy));
      const label = $('.ai-analyze-label', button);
      if (!label) continue;
      if (!button.dataset.idleLabel) button.dataset.idleLabel = '重新分析';
      label.textContent = busy ? 'AI 分析中…' : button.dataset.idleLabel;
    }
  }

  function refreshBankAnalysisUi(bankId, kind) {
    const bank = findBank(bankId);
    if (!bank) return;
    if (kind === 'weak') {
      const stats = getBankStats(bankId);
      for (const node of $$('[data-ai-weak-card]')) {
        if (node.dataset.aiWeakCard === bankId) node.outerHTML = bankWeakAiCompactHtml(bank, stats);
      }
      for (const node of $$('[data-ai-panel="weak"]')) {
        if (node.dataset.bankId === bankId) node.outerHTML = bankWeakPanelHtml(bank);
      }
      return;
    }
    for (const node of $$('[data-ai-panel="knowledge"]')) {
      if (node.dataset.bankId === bankId) node.outerHTML = bankKnowledgePanelHtml(bank);
    }
  }

  async function analyzeBankWeakness(bankId) {
    const key = `weak:${bankId}`;
    if (ui.aiAnalysisBusy.has(key)) {
      toast('AI 正在分析，请稍候。', 'info');
      return;
    }
    const bank = findBank(bankId);
    if (!bank) return;
    const stats = getBankStats(bankId);
    if (!stats.attempts) {
      toast('这个题库还没有练习记录，先做一次练习再来分析吧。', 'info');
      return;
    }
    if (!ensureAnalysisAi('薄弱知识点分析')) return;
    const questions = getWeakAnalysisQuestions(bank);
    if (!questions.length) {
      toast('还没有足够的作答数据，请先完成一次练习。', 'info');
      return;
    }
    const attemptCount = stats.attempts;
    const answerCount = stats.total;
    ui.aiAnalysisBusy.add(key);
    setAnalysisBusy('weak', bankId, true);
    try {
      const result = await AI.analyzeWeakKnowledge({
        bankTitle: bank.title,
        subject: bank.subject,
        totalQuestions: bank.questions.length,
        attempts: attemptCount,
        answers: answerCount,
        accuracy: stats.accuracy,
        questions,
        config: analysisConfig(),
        proxy: runtime.proxy,
      });
      const current = findBank(bankId);
      if (!current) return;
      const analysis = sanitizeWeakAnalysis({ ...result, attemptCount, answerCount });
      if (!analysis) {
        throw new AI.AIError('AI 返回的薄弱点分析不完整，请重试。', {
          code: 'AI_ANALYSIS_INVALID',
          userMessage: 'AI 返回的薄弱点分析不完整，请重试。',
        });
      }
      current.weakAnalysis = analysis;
      persistState();
      refreshBankAnalysisUi(bankId, 'weak');
      toast('AI 薄弱知识点分析已生成', 'success');
    } catch (error) {
      if (error?.name !== 'AbortError') toast(`薄弱知识点分析失败：${analysisErrorMessage(error)}`, 'error', 7000);
    } finally {
      ui.aiAnalysisBusy.delete(key);
      setAnalysisBusy('weak', bankId, false);
    }
  }

  async function analyzeBankKnowledge(bankId) {
    const key = `knowledge:${bankId}`;
    if (ui.aiAnalysisBusy.has(key)) {
      toast('AI 正在分析，请稍候。', 'info');
      return;
    }
    const bank = findBank(bankId);
    if (!bank) return;
    if (!ensureAnalysisAi('课程知识点分析')) return;
    const questions = getKnowledgeAnalysisQuestions(bank);
    if (!questions.length) {
      toast('这个题库里还没有可以分析的题目。', 'info');
      return;
    }
    ui.aiAnalysisBusy.add(key);
    setAnalysisBusy('knowledge', bankId, true);
    try {
      const result = await AI.analyzeCourseKnowledge({
        course: bank.subject || bank.title,
        subject: bank.subject || bank.title,
        title: bank.title,
        questions,
        config: analysisConfig(),
        proxy: runtime.proxy,
      });
      const current = findBank(bankId);
      if (!current) return;
      const analysis = sanitizeKnowledgeAnalysis(result, current.subject || current.title);
      if (!analysis) {
        throw new AI.AIError('AI 返回的课程知识点不完整，请重试。', {
          code: 'AI_ANALYSIS_INVALID',
          userMessage: 'AI 返回的课程知识点不完整，请重试。',
        });
      }
      current.knowledgeAnalysis = analysis;
      persistState();
      refreshBankAnalysisUi(bankId, 'knowledge');
      toast('AI 课程知识点分析已生成', 'success');
    } catch (error) {
      if (error?.name !== 'AbortError') toast(`课程知识点分析失败：${analysisErrorMessage(error)}`, 'error', 7000);
    } finally {
      ui.aiAnalysisBusy.delete(key);
      setAnalysisBusy('knowledge', bankId, false);
    }
  }

  // ============================================================
  // 课程知识地图与继续加题
  // ============================================================
  const COURSE_MAP_EXAMPLES = ['高等数学', '线性代数', '概率论与数理统计', '数据结构', '大学物理'];
  const COURSE_MAP_MAX = 24;

  function courseMapKey(course) {
    return normalizeForCompare(String(course || ''));
  }

  function getCourseMap(mapId) {
    return (state.courseMaps || []).find((map) => map.id === mapId) || null;
  }

  function currentCourseMap() {
    const maps = Array.isArray(state.courseMaps) ? state.courseMaps : [];
    if (!maps.length) return null;
    return maps.find((map) => map.id === ui.courseMapId) || maps[0];
  }

  function setCourseMapBusy(busy, courseLabel = '') {
    ui.courseMapBusy = busy;
    ui.courseMapBusyCourse = busy ? courseLabel : '';
    const button = $('#courseMapGenerateBtn');
    const input = $('#courseMapName');
    const status = $('#courseMapStatus');
    const statusText = $('#courseMapStatusText');
    if (input) input.disabled = busy;
    if (button) {
      button.disabled = busy;
      button.classList.toggle('is-busy', busy);
      button.setAttribute('aria-busy', String(busy));
      const label = $('.ai-analyze-label', button);
      if (label) label.textContent = busy ? 'AI 生成中…' : 'AI 生成知识地图';
    }
    if (status) status.classList.toggle('hidden', !busy);
    if (statusText && busy) statusText.textContent = `AI 正在梳理「${courseLabel}」的知识结构…`;
  }

  function courseMapPanelHtml(map) {
    const points = Array.isArray(map.knowledgePoints) ? map.knowledgePoints : [];
    const path = Array.isArray(map.learningPath) ? map.learningPath : [];
    const focus = Array.isArray(map.examFocus) ? map.examFocus : [];
    return `
      <section class="ai-panel course-map-panel" id="courseMapResult" data-course-map="${esc(map.id)}">
        <div class="ai-panel-head">
          <div class="ai-panel-heading">
            <span class="ai-kicker">${icon('layers')} AI COURSE KNOWLEDGE MAP</span>
            <h2>${esc(map.course)} · 知识地图</h2>
            <p>共 ${points.length} 个核心知识点${map.generatedAt ? ` · 生成于 ${esc(formatDateTime(map.generatedAt))}` : ''}</p>
          </div>
          <div class="ai-panel-actions">
            <button class="btn btn-ghost btn-sm" type="button" data-action="delete-course-map" data-map="${esc(map.id)}">${icon('trash')}删除地图</button>
          </div>
        </div>
        <div class="ai-panel-body">
          ${map.overview ? `<p class="analysis-overview">${esc(map.overview)}</p>` : ''}
          <div class="course-point-grid">
            ${points
              .map((point, index) => {
                const importance = KNOWLEDGE_IMPORTANCE_META[point.importance] || KNOWLEDGE_IMPORTANCE_META.medium;
                const difficulty = DIFFICULTY_META[point.difficulty] || DIFFICULTY_META.medium;
                return `
                  <article class="course-point-card is-${esc(point.importance || 'medium')}">
                    <div class="knowledge-point-head">
                      <span class="knowledge-index">${pad2(index + 1)}</span>
                      <strong>${esc(point.name)}</strong>
                    </div>
                    <div class="knowledge-tags">
                      <span class="analysis-level is-${esc(point.importance || 'medium')}">${esc(importance.label)}</span>
                      <span class="analysis-level is-soft">${esc(difficulty.label)}</span>
                    </div>
                    ${point.summary ? `<p>${esc(point.summary)}</p>` : ''}
                    ${point.tip ? `<div class="knowledge-tip">${icon('lightbulb')}<span>${esc(point.tip)}</span></div>` : ''}
                    <div class="course-point-actions">
                      <button class="ai-analyze-btn course-point-btn" type="button" data-action="generate-from-point" data-map="${esc(map.id)}" data-point-index="${index}">
                        ${icon('sparkles')}<span class="ai-analyze-label">用这个知识点出题</span>
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
          ${
            path.length
              ? `<div class="analysis-block">
                  <h4 class="analysis-block-title">${icon('layers')} 学习路径</h4>
                  <ol class="analysis-steps">${path.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
                </div>`
              : ''
          }
          ${
            focus.length
              ? `<div class="analysis-block">
                  <h4 class="analysis-block-title">${icon('target')} 常见考点与易错点</h4>
                  <div class="analysis-chips">${focus.map((item) => `<span>${esc(item)}</span>`).join('')}</div>
                </div>`
              : ''
          }
          <p class="analysis-disclaimer">${icon('info')} 知识地图由 AI 根据课程名称生成，属于通用学习框架，请以教材和课程大纲为准。</p>
        </div>
      </section>
    `;
  }

  function renderCoursesPage() {
    const maps = Array.isArray(state.courseMaps) ? state.courseMaps : [];
    const current = currentCourseMap();
    if (current && !ui.courseMapBusy) ui.courseMapId = current.id;
    const busy = Boolean(ui.courseMapBusy);
    const inputValue = busy ? ui.courseMapBusyCourse : current?.course || '';
    const head = renderPageHead({
      eyebrow: `${icon('sparkles')} AI 课程知识地图`,
      title: '输入课程名，先看清整门课。',
      desc: 'AI 会梳理这门课需要学习的核心知识点、学习路径与常见考点；你可以从任意知识点直接生成题库，也可以继续给已有题库加题。',
    });
    const savedRow = maps.length
      ? `<div class="course-map-saved" aria-label="已保存的课程知识地图">
          <span class="example-label">已保存</span>
          <div class="course-map-chips">
            ${maps
              .map(
                (map) => `<button class="course-map-chip ${map.id === current?.id ? 'is-active' : ''}" type="button" data-action="select-course-map" data-map="${esc(map.id)}" aria-pressed="${map.id === current?.id}">
                  ${icon('book')}<span>${esc(map.course)}</span><small>${map.knowledgePoints.length} 个知识点</small>
                </button>`,
              )
              .join('')}
          </div>
        </div>`
      : '';
    const form = `
      <form class="form-card course-map-form" id="courseMapForm" novalidate>
        <div class="field">
          <label class="field-label" for="courseMapName">课程名称 <small>例如：高等数学、数据结构、大学物理</small></label>
          <div class="course-map-input-row">
            <input class="field-input" id="courseMapName" name="course" type="text" maxlength="60" placeholder="输入课程名称，例如：高等数学" value="${esc(inputValue)}" autocomplete="off" ${busy ? 'disabled' : ''}>
            <button class="btn btn-primary course-map-submit" type="submit" id="courseMapGenerateBtn" ${busy ? 'disabled' : ''} aria-busy="${busy}">
              ${icon('sparkles')}<span class="ai-analyze-label">${busy ? 'AI 生成中…' : 'AI 生成知识地图'}</span>
            </button>
          </div>
        </div>
        <div class="example-row">
          <span class="example-label">试试这些</span>
          ${COURSE_MAP_EXAMPLES.map(
            (course) => `<button class="example-chip" type="button" data-example-course="${esc(course)}" ${busy ? 'disabled' : ''}>${esc(course)}</button>`,
          ).join('')}
        </div>
        <div class="course-map-status ${busy ? '' : 'hidden'}" id="courseMapStatus" role="status">
          <span class="course-map-spinner" aria-hidden="true"></span>
          <div class="course-map-status-copy">
            <strong id="courseMapStatusText">AI 正在梳理「${esc(ui.courseMapBusyCourse || '')}」的知识结构…</strong>
            <small>模型需要一些时间，可以取消；离开页面后生成仍会继续并自动保存。</small>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" data-action="cancel-course-map">取消</button>
        </div>
        <p class="field-hint course-map-form-hint">${icon('info')} AI 生成的是通用课程框架，具体章节与要求请以你的教材和课程大纲为准。知识地图会保存在当前浏览器，并随备份导出。</p>
      </form>
    `;
    const result = current
      ? courseMapPanelHtml(current)
      : `<section class="ai-panel course-map-panel course-map-placeholder">
          <div class="ai-empty-state">
            <span class="ai-empty-icon">${icon('layers')}</span>
            <div>
              <strong>还没有课程知识地图</strong>
              <p>在上方输入课程名称，例如「高等数学」，AI 会列出这门课通常需要学习的核心知识模块。选一个知识点，就能直接生成练习题库。</p>
            </div>
          </div>
        </section>`;
    return `${head}${savedRow}${form}${result}`;
  }

  function attachCoursesPage() {
    const form = $('#courseMapForm');
    const input = $('#courseMapName');
    if (!form || !input) return;
    for (const chip of $$('[data-example-course]', form)) {
      chip.addEventListener('click', () => {
        if (ui.courseMapBusy) return;
        input.value = chip.dataset.exampleCourse || '';
        input.focus();
      });
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (ui.courseMapBusy) {
        toast('AI 正在生成知识地图，请稍候。', 'info');
        return;
      }
      const course = input.value.trim();
      if (!course) {
        toast('请先输入课程名称，例如「高等数学」。', 'info');
        input.focus();
        return;
      }
      if (!ensureAnalysisAi('课程知识地图生成')) return;
      generateCourseMap(course);
    });
  }

  async function generateCourseMap(course) {
    if (ui.courseMapBusy) return;
    const courseName = truncate(String(course || '').trim(), 60);
    if (!courseName) return;
    const controller = new AbortController();
    ui.courseMapAbort = controller;
    setCourseMapBusy(true, courseName);
    try {
      const result = await AI.generateCourseOutline({
        course: courseName,
        config: analysisConfig(),
        proxy: runtime.proxy,
        signal: controller.signal,
      });
      const map = sanitizeCourseMap({ ...result, id: uid('map'), course: courseName, generatedAt: result.generatedAt });
      if (!map) {
        throw new AI.AIError('AI 返回的课程知识地图不完整，请重试。', {
          code: 'AI_ANALYSIS_INVALID',
          userMessage: 'AI 返回的课程知识地图不完整，请重试。',
        });
      }
      map.course = courseName;
      const key = courseMapKey(courseName);
      const others = (state.courseMaps || []).filter((item) => courseMapKey(item.course) !== key);
      state.courseMaps = [map, ...others].slice(0, COURSE_MAP_MAX);
      ui.courseMapId = map.id;
      ui.courseMapAbort = null;
      persistState();
      setCourseMapBusy(false);
      if (ui.route.name === 'courses') renderRoute({ keepScroll: true });
      toast(`已生成「${courseName}」课程知识地图`, 'success');
    } catch (error) {
      if (error?.name === 'AbortError') {
        toast('已取消生成课程知识地图', 'info');
      } else {
        toast(`生成课程知识地图失败：${analysisErrorMessage(error)}`, 'error', 7000);
      }
    } finally {
      if (ui.courseMapAbort === controller) ui.courseMapAbort = null;
      setCourseMapBusy(false);
    }
  }

  function openQuestionGenModal({
    kicker = 'AI 出题',
    title,
    descHtml = '',
    defaultCount = 10,
    difficulty = 'medium',
    typeOptions = TYPE_ORDER,
    defaultTypes = typeOptions,
    defaultTypeCounts = null,
    confirmLabel = '开始生成',
    hint = '',
    onSubmit,
  }) {
    const allowedTypes = TYPE_ORDER.filter((type) => typeOptions.includes(type));
    const defaults = allowedTypes.filter((type) => defaultTypes.includes(type));
    if (!allowedTypes.length) return;
    let initialCounts = zeroTypeCounts();
    if (defaultTypeCounts && typeof defaultTypeCounts === 'object') {
      for (const type of allowedTypes) {
        initialCounts[type] = Math.max(0, Math.floor(Number(defaultTypeCounts[type]) || 0));
      }
    }
    if (typeCountsTotal(initialCounts) <= 0) {
      initialCounts = allocateTypeCountValues(defaultCount, defaults.length ? defaults : allowedTypes);
    }
    const selection = {
      difficulty: ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium',
      counts: initialCounts,
    };
    openModal(`
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal gen-modal" role="dialog" aria-modal="true" aria-labelledby="genModalTitle" tabindex="-1">
          <div class="modal-head">
            <div>
              <div class="modal-kicker">${icon('sparkles')} ${esc(kicker)}</div>
              <h2 class="modal-title" id="genModalTitle">${esc(title)}</h2>
              <div class="modal-desc">${descHtml}</div>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x')}</button>
          </div>
          <div class="modal-body">
            <div class="qgen-section">
              <div class="field-label">各题型数量 <small>合计 <strong data-type-count-total>${typeCountsTotal(initialCounts)}</strong> 题；填 0 表示不生成该题型</small></div>
              <div class="type-count-list type-count-list--modal">
                ${renderTypeCountRows(initialCounts, allowedTypes)}
              </div>
            </div>
            <div class="qgen-section">
              <div class="field-label">难度</div>
              <div class="segmented qgen-segmented" data-qgen-group="difficulty" role="group" aria-label="难度">
                ${['easy', 'medium', 'hard']
                  .map(
                    (key) => `<button class="segment ${key === selection.difficulty ? 'is-active' : ''}" type="button" data-qgen-value="${key}" aria-pressed="${key === selection.difficulty}">${DIFFICULTY_META[key].label}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <p class="field-hint qgen-hint">${icon('info')} ${hint || '新题会追加到题库中，不会覆盖已有题目、答题记录或错题记录。生成期间可以取消。'}</p>
          </div>
          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
            <button class="btn btn-primary" type="button" id="qgenConfirm">${icon('sparkles')}${esc(confirmLabel)}</button>
          </div>
        </div>
      </div>
    `);
    const modal = $('#modalRoot .gen-modal');
    if (!modal) return;
    const syncDifficulty = () => {
      for (const button of $$('[data-qgen-group="difficulty"] [data-qgen-value]', modal)) {
        const active = button.dataset.qgenValue === selection.difficulty;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      }
    };
    const updateCounts = () => {
      selection.counts = readTypeCounts(modal);
      syncTypeCountTotal(modal);
    };
    modal.addEventListener('input', (event) => {
      if (event.target instanceof Element && event.target.matches('[data-type-count]')) updateCounts();
    });
    modal.addEventListener('change', (event) => {
      if (!(event.target instanceof Element) || !event.target.matches('[data-type-count]')) return;
      event.target.value = String(Math.max(0, Math.min(MAX_IMPORT_QUESTIONS, Math.floor(Number(event.target.value) || 0))));
      updateCounts();
    });
    modal.addEventListener('click', (event) => {
      const button = event.target.closest?.('.segment[data-qgen-value]');
      if (!button || !modal.contains(button)) return;
      const group = button.closest('[data-qgen-group]')?.dataset.qgenGroup;
      const value = button.dataset.qgenValue || '';
      if (group === 'difficulty') {
        if (!['easy', 'medium', 'hard'].includes(value)) return;
        selection.difficulty = value;
        syncDifficulty();
      }
    });
    $('#qgenConfirm')?.addEventListener('click', () => {
      updateCounts();
      const total = typeCountsTotal(selection.counts);
      if (total < 1) {
        toast('至少给一种题型填写大于 0 的数量。', 'info');
        return;
      }
      if (total > MAX_GENERATE_QUESTIONS) {
        toast(`AI 出题最多 ${MAX_GENERATE_QUESTIONS} 题，请调低各题型数量。`, 'info');
        return;
      }
      const payload = {
        count: total,
        difficulty: selection.difficulty,
        types: TYPE_ORDER.filter((type) => selection.counts[type] > 0),
        typeCounts: selection.counts,
      };
      closeModal();
      onSubmit?.(payload);
    });
  }

  function openExpandBankModal(bankId) {
    const bank = findBank(bankId);
    if (!bank) return;
    if (!ensureAnalysisAi('继续加题')) return;
    const presentTypes = TYPE_ORDER.filter((type) => bank.questions.some((question) => question.type === type));
    if (!presentTypes.length) return;
    openQuestionGenModal({
      kicker: '继续加题',
      title: '给这个题库再加一些题',
      descHtml: `<p>为「<strong>${esc(bank.title)}</strong>」补充新题。当前已有 <strong>${bank.questions.length}</strong> 道题，学科为「${esc(bank.subject || '未分类')}」。</p><p>默认保留当前题库已有题型；其他题型可以填 0 或自行填写数量。AI 会参考已有题目，避免重复出题。</p>`,
      defaultCount: 10,
      difficulty: 'medium',
      typeOptions: TYPE_ORDER,
      defaultTypes: presentTypes,
      defaultTypeCounts: allocateTypeCountValues(10, presentTypes),
      confirmLabel: '继续加题',
      hint: '新题会追加到当前题库，不会覆盖已有题目、答题记录或错题记录；生成期间可以取消。',
      onSubmit: (options) => addQuestionsToBank(bankId, options),
    });
  }

  async function addQuestionsToBank(bankId, { count, difficulty, types, typeCounts }) {
    const bank = findBank(bankId);
    if (!bank) return;
    if (ui.generating) {
      toast('正在生成题目，请稍候。', 'info');
      return;
    }
    const sourceTypes = TYPE_ORDER.filter((type) => !Array.isArray(types) || types.includes(type));
    const safeTypeCounts = typeCounts && typeof typeCounts === 'object'
      ? Object.fromEntries(
          TYPE_ORDER.map((type) => [
            type,
            sourceTypes.includes(type) ? Math.max(0, Math.floor(Number(typeCounts[type]) || 0)) : 0,
          ]),
        )
      : allocateTypeCountValues(Math.max(1, Math.min(MAX_GENERATE_QUESTIONS, Number(count) || 10)), sourceTypes);
    const safeTypes = TYPE_ORDER.filter((type) => safeTypeCounts[type] > 0);
    const safeCount = typeCountsTotal(safeTypeCounts);
    if (!safeTypes.length) return;
    if (safeCount > MAX_GENERATE_QUESTIONS) {
      toast(`AI 出题最多 ${MAX_GENERATE_QUESTIONS} 题，请调低各题型数量。`, 'info');
      return;
    }
    const existingStems = bank.questions.map((question) => question.stem);
    const seen = new Set(existingStems.map((stem) => normalizeForCompare(stem)));
    const promptParts = [
      `课程 / 学科：${bank.subject || bank.title}`,
      `已有题库：${bank.title}`,
      bank.description ? `题库简介：${bank.description}` : '',
      `请围绕「${bank.subject || bank.title}」这个专题，为同一套题库继续补充新题，覆盖不同的知识点、情境或设问角度；不要重复已有题目。`,
    ];
    if (bank.knowledgeAnalysis?.knowledgePoints?.length) {
      promptParts.push(`课程知识结构参考：${bank.knowledgeAnalysis.knowledgePoints.map((point) => point.name).join('、')}`);
    }
    const controller = new AbortController();
    ui.generating = true;
    ui.genAbort = controller;
    clearToasts();
    showGenerationOverlay();
    try {
      const result = await AI.generateQuestionsWithAI({
        prompt: promptParts.filter(Boolean).join('\n'),
        title: bank.title,
        count: safeCount,
        types: safeTypes,
        typeCounts: safeTypeCounts,
        difficulty,
        existingQuestions: existingStems,
        config: analysisConfig(),
        proxy: runtime.proxy,
        signal: controller.signal,
        onProgress: (progress) => updateGenerationProgress(progress.completed, progress.total),
      });
      removeGenerationOverlay();
      const current = findBank(bankId);
      if (!current) return;
      const fresh = [];
      for (const question of result.questions) {
        const key = normalizeForCompare(question.stem);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const safe = sanitizeQuestion({ ...question, id: uid('q') });
        if (safe) fresh.push(safe);
      }
      if (!fresh.length) {
        toast('AI 这次没有返回新的题目，请再试一次。', 'info', 5000);
        return;
      }
      current.questions.push(...fresh);
      current.updatedAt = new Date().toISOString();
      if (current.description) {
        current.description = current.description.replace(/共\s*\d+\s*道题/g, `共 ${current.questions.length} 道题`);
      }
      persistState();
      updateChrome();
      if (ui.route.name === 'bank' && ui.route.bankId === bankId) renderRoute({ keepScroll: true });
      const missing = safeCount - fresh.length;
      if (missing > 0) {
        toast(`已补充 ${fresh.length} 道新题，比要求的少 ${missing} 道`, 'info', 6000);
      } else {
        toast(`已为「${truncate(current.title, 18)}」补充 ${fresh.length} 道新题`, 'success');
      }
    } catch (error) {
      removeGenerationOverlay();
      if (error?.name === 'AbortError') {
        toast('已取消加题', 'info');
      } else {
        toast(`加题失败：${analysisErrorMessage(error)}`, 'error', 7000);
      }
    } finally {
      ui.generating = false;
      if (ui.genAbort === controller) ui.genAbort = null;
      removeGenerationOverlay();
    }
  }

  function openPointQuizModal(mapId, pointIndex) {
    const map = getCourseMap(mapId);
    if (!map) return;
    const point = (map.knowledgePoints || [])[Number(pointIndex)];
    if (!point) return;
    if (!ensureAnalysisAi('按知识点出题')) return;
    openQuestionGenModal({
      kicker: '知识点出题',
      title: '用这个知识点生成题库',
      descHtml: `<p>课程「<strong>${esc(map.course)}</strong>」· 知识点「<strong>${esc(point.name)}</strong>」</p>${point.summary ? `<p>${esc(point.summary)}</p>` : ''}<p>AI 会围绕这个知识点出题，生成后可以直接开始练习。</p>`,
      defaultCount: 10,
      difficulty: point.difficulty || 'medium',
      confirmLabel: '生成题库',
      onSubmit: (options) => generateBankFromPoint(mapId, Number(pointIndex), options),
    });
  }

  async function generateBankFromPoint(mapId, pointIndex, { count, difficulty, types, typeCounts }) {
    const map = getCourseMap(mapId);
    const point = map?.knowledgePoints?.[Number(pointIndex)];
    if (!map || !point) return;
    if (ui.generating) {
      toast('正在生成题目，请稍候。', 'info');
      return;
    }
    const sourceTypes = TYPE_ORDER.filter((type) => !Array.isArray(types) || types.includes(type));
    const safeTypeCounts = typeCounts && typeof typeCounts === 'object'
      ? Object.fromEntries(
          TYPE_ORDER.map((type) => [
            type,
            sourceTypes.includes(type) ? Math.max(0, Math.floor(Number(typeCounts[type]) || 0)) : 0,
          ]),
        )
      : allocateTypeCountValues(Math.max(1, Math.min(MAX_GENERATE_QUESTIONS, Number(count) || 10)), sourceTypes);
    const safeTypes = TYPE_ORDER.filter((type) => safeTypeCounts[type] > 0);
    const safeCount = typeCountsTotal(safeTypeCounts);
    if (!safeTypes.length) return;
    if (safeCount > MAX_GENERATE_QUESTIONS) {
      toast(`AI 出题最多 ${MAX_GENERATE_QUESTIONS} 题，请调低各题型数量。`, 'info');
      return;
    }
    const prompt = [
      `课程：${map.course}`,
      `知识点：${point.name}`,
      point.summary ? `知识点说明：${point.summary}` : '',
      point.tip ? `学习建议：${point.tip}` : '',
      map.overview ? `课程概述：${map.overview}` : '',
      '请只围绕上述知识点出题，覆盖定义、性质、基本方法、典型应用与常见易错点；不要超出该知识点的范围，也不要重复考查同一内容。',
    ]
      .filter(Boolean)
      .join('\n');
    const controller = new AbortController();
    ui.generating = true;
    ui.genAbort = controller;
    clearToasts();
    showGenerationOverlay();
    try {
      const result = await AI.generateQuestionsWithAI({
        prompt,
        title: `${map.course} · ${point.name}`,
        count: safeCount,
        types: safeTypes,
        typeCounts: safeTypeCounts,
        difficulty,
        config: analysisConfig(),
        proxy: runtime.proxy,
        signal: controller.signal,
        onProgress: (progress) => updateGenerationProgress(progress.completed, progress.total),
      });
      removeGenerationOverlay();
      const difficultyText = DIFFICULTY_META[difficulty]?.label || DIFFICULTY_META.medium.label;
      const baseSummary = (point.summary || `围绕「${point.name}」生成。`).replace(/[。.!！?？\s]+$/, '');
      const bank = addGeneratedBank({
        title: truncate(`${map.course} · ${point.name}`, 60),
        subject: map.course,
        description: truncate(`${baseSummary}。共 ${result.questions.length} 道题，难度：${difficultyText}。`, 250),
        questions: result.questions,
        kind: 'ai',
        knowledgeAnalysis: map,
      });
      navigate(`bank/${encodeURIComponent(bank.id)}`);
      if (result.warning) {
        toast(`已生成 ${bank.questions.length} 道题（少于要求的 ${safeCount} 道）`, 'info', 6000);
      } else {
        toast(`已为「${truncate(point.name, 16)}」生成 ${bank.questions.length} 道题`, 'success');
      }
    } catch (error) {
      removeGenerationOverlay();
      if (error?.name === 'AbortError') {
        toast('已取消生成题库', 'info');
      } else {
        toast(`生成题库失败：${analysisErrorMessage(error)}`, 'error', 7000);
      }
    } finally {
      ui.generating = false;
      if (ui.genAbort === controller) ui.genAbort = null;
      removeGenerationOverlay();
    }
  }

  // ============================================================
  // 手机同步（局域网互传）
  // ============================================================
  function lanToken() {
    try {
      const stored = sessionStorage.getItem(LAN_TOKEN_KEY);
      if (stored) return stored;
    } catch {
      // 无痕模式可能禁用 sessionStorage，继续使用 URL 中读到的临时配对码。
    }
    return lanUrlToken;
  }

  function captureLanTokenFromUrl() {
    try {
      const url = new URL(location.href);
      const token = url.searchParams.get('lan');
      if (!token) return;
      lanUrlToken = token;
      try {
        sessionStorage.setItem(LAN_TOKEN_KEY, token);
      } catch {
        // ignore
      }
      url.searchParams.delete('lan');
      history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // 地址异常时忽略，页面照常加载。
    }
  }

  async function lanApi(path, { method = 'GET', body, token = '' } = {}) {
    const headers = {};
    if (token) headers['X-Tilian-Lan-Token'] = token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch(new URL(`api/lan/${path}`, document.baseURI), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new Error('连接不到电脑上的题炼同步服务，请确认电脑仍在运行题炼，并且手机和电脑连接的是同一个 Wi-Fi。');
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const error = new Error(data?.error?.message || `同步请求失败（${response.status}）`);
      error.status = response.status;
      error.code = data?.error?.code || '';
      throw error;
    }
    return data || {};
  }

  function buildSyncPayload() {
    return {
      app: '题炼',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      banks: state.banks,
      attempts: state.attempts,
      courseMaps: state.courseMaps || [],
    };
  }

  function summarizeSyncData(data) {
    const banks = Array.isArray(data?.banks) ? data.banks : [];
    const attempts = Array.isArray(data?.attempts) ? data.attempts : [];
    const courseMaps = Array.isArray(data?.courseMaps) ? data.courseMaps : [];
    let questions = 0;
    for (const bank of banks) {
      if (Array.isArray(bank?.questions)) questions += bank.questions.length;
    }
    return { banks: banks.length, questions, attempts: attempts.length, courseMaps: courseMaps.length };
  }

  function formatSyncSummary(meta) {
    if (!meta) return '暂无数据';
    return `${Number(meta.banks) || 0} 个题库 · ${Number(meta.questions) || 0} 道题 · ${Number(meta.attempts) || 0} 次练习记录 · ${Number(meta.courseMaps) || 0} 份课程地图`;
  }

  function syncTimestamp(value) {
    const date = toDate(value);
    return date ? date.getTime() : 0;
  }

  function parseSyncPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('同步数据格式不正确。');
    if (!Array.isArray(payload.banks) || !Array.isArray(payload.attempts)) throw new Error('同步数据缺少题库或答题记录。');
    try {
      return sanitizeData({
        version: 1,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt,
        banks: payload.banks,
        attempts: payload.attempts,
        courseMaps: Array.isArray(payload.courseMaps) ? payload.courseMaps : [],
      });
    } catch (error) {
      throw new Error(`同步数据无法读取：${error.message}`);
    }
  }

  function pickNewerSyncAnalysis(first, second) {
    if (!first) return second || null;
    if (!second) return first;
    return syncTimestamp(second.generatedAt) > syncTimestamp(first.generatedAt) ? second : first;
  }

  function mergeSyncBank(localBank, remoteBank) {
    const localAt = syncTimestamp(localBank.updatedAt);
    const remoteAt = syncTimestamp(remoteBank.updatedAt);
    const base = remoteAt > localAt ? remoteBank : localBank;
    const other = base === remoteBank ? localBank : remoteBank;
    const mergedQuestions = Array.isArray(base.questions) ? base.questions.slice() : [];
    const seenIds = new Set(mergedQuestions.map((question) => question.id));
    const seenStems = new Set(mergedQuestions.map((question) => normalizeForCompare(question.stem)));
    for (const question of other.questions || []) {
      if (seenIds.has(question.id)) continue;
      const stemKey = normalizeForCompare(question.stem);
      if (seenStems.has(stemKey)) continue;
      seenIds.add(question.id);
      seenStems.add(stemKey);
      mergedQuestions.push(question);
    }
    const createdA = syncTimestamp(localBank.createdAt);
    const createdB = syncTimestamp(remoteBank.createdAt);
    const merged = {
      ...base,
      questions: mergedQuestions,
      createdAt: createdA && createdB ? (createdA <= createdB ? localBank.createdAt : remoteBank.createdAt) : base.createdAt,
      updatedAt: remoteAt > localAt ? remoteBank.updatedAt : localBank.updatedAt,
    };
    if (merged.description) {
      merged.description = merged.description.replace(/共\s*\d+\s*道题/g, `共 ${mergedQuestions.length} 道题`);
    }
    const knowledge = pickNewerSyncAnalysis(localBank.knowledgeAnalysis, remoteBank.knowledgeAnalysis);
    if (knowledge) merged.knowledgeAnalysis = knowledge;
    else delete merged.knowledgeAnalysis;
    const weak = pickNewerSyncAnalysis(localBank.weakAnalysis, remoteBank.weakAnalysis);
    if (weak) merged.weakAnalysis = weak;
    else delete merged.weakAnalysis;
    return merged;
  }

  function mergeSyncState(remotePayload) {
    const remote = parseSyncPayload(remotePayload);
    const localAttemptIds = new Set(state.attempts.map((attempt) => attempt.id));
    const attempts = state.attempts.concat(remote.attempts.filter((attempt) => !localAttemptIds.has(attempt.id)));
    attempts.sort(
      (a, b) =>
        syncTimestamp(a.finishedAt || a.startedAt) - syncTimestamp(b.finishedAt || b.startedAt) ||
        String(a.id).localeCompare(String(b.id)),
    );
    const remoteBanks = new Map(remote.banks.map((bank) => [bank.id, bank]));
    const localBankIds = new Set(state.banks.map((bank) => bank.id));
    const banks = state.banks.map((bank) => {
      const remoteBank = remoteBanks.get(bank.id);
      return remoteBank ? mergeSyncBank(bank, remoteBank) : bank;
    });
    for (const remoteBank of remote.banks) {
      if (!localBankIds.has(remoteBank.id)) banks.push(remoteBank);
    }
    const mapById = new Map();
    for (const map of [...(state.courseMaps || []), ...(remote.courseMaps || [])]) {
      const existing = mapById.get(map.id);
      if (!existing || syncTimestamp(map.generatedAt) > syncTimestamp(existing.generatedAt)) mapById.set(map.id, map);
    }
    const mapByCourse = new Map();
    for (const map of mapById.values()) {
      const key = courseMapKey(map.course);
      const existing = mapByCourse.get(key);
      if (!existing || syncTimestamp(map.generatedAt) > syncTimestamp(existing.generatedAt)) mapByCourse.set(key, map);
    }
    const courseMaps = [...mapByCourse.values()]
      .sort((a, b) => syncTimestamp(b.generatedAt) - syncTimestamp(a.generatedAt))
      .slice(0, COURSE_MAP_MAX);
    return {
      ...state,
      banks,
      attempts,
      courseMaps,
      updatedAt: new Date().toISOString(),
    };
  }

  function applySyncPayload(payload, mode = 'merge') {
    try {
      if (mode === 'replace') {
        const remote = parseSyncPayload(payload);
        state = {
          ...state,
          banks: remote.banks,
          attempts: remote.attempts,
          courseMaps: remote.courseMaps,
          updatedAt: new Date().toISOString(),
        };
        ui.courseMapId = state.courseMaps[0]?.id || '';
      } else {
        state = mergeSyncState(payload);
      }
      if (ui.courseMapId && !getCourseMap(ui.courseMapId)) ui.courseMapId = state.courseMaps[0]?.id || '';
      if (!ui.courseMapId && state.courseMaps.length) ui.courseMapId = state.courseMaps[0].id;
      persistState();
      updateChrome();
      renderRoute({ keepScroll: true });
      toast(
        `${mode === 'replace' ? '已覆盖本机数据' : '已合并两边数据'}：${formatSyncSummary(summarizeSyncData(state))}`,
        'success',
        5000,
      );
      return true;
    } catch (error) {
      toast(`导入失败：${error.message}`, 'error', 7000);
      return false;
    }
  }

  async function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // 回退到 execCommand。
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function syncIncomingHtml(slot, target) {
    const source = target === 'pc' ? '手机' : '电脑';
    return `
      <div class="sync-slot is-ready">
        <div class="sync-slot-head">
          <span class="sync-pill is-ready">${icon('circle-check')}待导入</span>
          <small>${esc(formatDateTime(slot.offeredAt))}</small>
        </div>
        <strong>${esc(formatSyncSummary(slot.meta))}</strong>
        <div class="sync-actions">
          <button class="btn btn-primary btn-sm" type="button" data-sync-action="take-merge" data-target="${target}">${icon('layers')}合并导入</button>
          <button class="btn btn-ghost btn-sm" type="button" data-sync-action="take-replace" data-target="${target}">覆盖本机</button>
          <button class="btn btn-ghost btn-sm" type="button" data-sync-action="clear" data-target="${target}">忽略</button>
        </div>
        <p class="sync-slot-hint">合并：保留两边内容，同一题库会合并题目并采用较新的信息。覆盖：用${source}发来的数据替换本机题库、答题记录和课程地图。</p>
      </div>
    `;
  }

  function renderSyncPage() {
    const head = renderPageHead({
      eyebrow: `${icon('phone')} 局域网互传`,
      title: '手机和电脑，扫一下就连上。',
      desc: '电脑运行题炼本地版，手机连接同一个 Wi-Fi，扫码即可互传题库、答题记录和课程地图。数据只在当前局域网内传输，不经过云端。',
    });
      if (!runtime.proxy) {
        return `${head}
          <section class="ai-panel sync-unavailable">
            <div class="ai-empty-state">
              <span class="ai-empty-icon">${icon('phone')}</span>
              <div>
                <strong>手机同步需要在电脑上运行题炼本地版</strong>
                <p>在线静态版不能直接监听局域网，也不能替你启动另一台电脑上的服务。请在准备与手机互传的那台电脑上运行题炼本地版。</p>
                <div class="sync-help">
                  <div class="sync-help-title">在其他电脑上怎么开启</div>
                  <ol class="sync-help-steps">
                    <li>先安装 <a class="inline-link" href="https://nodejs.org/zh-cn/download" target="_blank" rel="noopener noreferrer">Node.js 18 或更高版本</a>。</li>
                    <li>准备完整的题炼本地版文件夹。可以从 <a class="inline-link" href="https://github.com/kami864/kamidesune/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer">这里下载 ZIP</a> 后解压；不要只复制一个 <code>启动题炼.bat</code>，它需要和 <code>server.mjs</code>、<code>index.html</code> 等文件放在同一文件夹。</li>
                    <li>双击文件夹里的 <code>启动题炼.bat</code>。如果双击只打开了记事本，说明这台电脑把 .bat 关联到了编辑器，不是脚本坏了：在该文件夹的资源管理器地址栏输入 <code>cmd</code> 并回车，然后运行 <code>启动题炼.bat</code>；也可以直接运行 <code>node server.mjs</code>。</li>
                    <li>保持命令行窗口开启，在浏览器打开 <code>http://127.0.0.1:8787</code>，进入「手机同步 → 开启手机同步」，再用同一 Wi-Fi 下的手机扫码。</li>
                  </ol>
                  <p class="sync-help-note">如果只是想把旧电脑上的题库、答题记录和课程地图带到新电脑，请先在旧电脑「AI 设置 → 数据与备份」导出备份，再到新电脑导入。手机同步是当前电脑与手机之间的局域网互传，每台电脑的数据仍保存在各自的浏览器里。</p>
                  <div class="sync-help-actions">
                    <a class="btn btn-soft btn-sm" href="https://github.com/kami864/kamidesune/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer">${icon('download')}下载本地版 ZIP</a>
                    <a class="btn btn-ghost btn-sm" href="https://nodejs.org/zh-cn/download" target="_blank" rel="noopener noreferrer">安装 Node.js ${icon('external')}</a>
                  </div>
                </div>
                <p>同步只会在你点击开启后临时启用；关闭同步或退出题炼后停止，不经过云端，也不会上传 API Key 与 AI 设置。</p>
              </div>
            </div>
        </section>`;
    }
    return `${head}
      <div class="sync-app" id="syncApp">
        <div class="sync-loading">${icon('phone')}<span>正在连接电脑上的题炼本地服务…</span></div>
      </div>`;
  }

  function attachSyncPage() {
    const root = $('#syncApp');
    if (!root || !runtime.proxy) return;
    const initialToken = lanToken();
    const mode = initialToken ? 'peer' : 'computer';
    let token = initialToken;
    let session = null;
    let slots = { pc: null, phone: null };
    let selectedAddress = '';
    let lastHtml = '';
    let locked = false;
    let errorMessage = '';

    function currentUrl() {
      const addresses = Array.isArray(session?.addresses) ? session.addresses : [];
      const address = selectedAddress || addresses[0]?.address || '';
      if (!address || !session?.port || !token) return '';
      return `http://${address}:${session.port}/?lan=${encodeURIComponent(token)}#/sync`;
    }

    function render() {
      if (!root.isConnected) return;
      const localSummary = formatSyncSummary(summarizeSyncData(state));
      let content = '';

      if (!session) {
        content = `
          <section class="ai-panel sync-unavailable">
            <div class="ai-empty-state">
              <span class="ai-empty-icon">${icon('phone')}</span>
              <div>
                <strong>${mode === 'peer' ? '连接已断开' : '无法连接电脑上的题炼服务'}</strong>
                <p>${esc(errorMessage || '请确认电脑仍在运行题炼，并且手机和电脑连接的是同一个 Wi-Fi。')}</p>
                <p>${mode === 'peer' ? '如果电脑重新开启了手机同步，请重新扫描电脑上的二维码。' : '请确认题炼本地版仍然开着，然后点击重试。'}</p>
                <div class="sync-actions"><button class="btn btn-primary btn-sm" type="button" data-sync-action="refresh">${icon('rotate')}重试</button></div>
              </div>
            </div>
          </section>`;
      } else if (mode === 'computer' && !session.enabled) {
        content = `
          <section class="ai-panel sync-intro">
            <div class="ai-panel-head">
              <div class="ai-panel-heading">
                <span class="ai-kicker">${icon('phone')} LAN TRANSFER</span>
                <h2>开启手机同步</h2>
                <p>只在需要互传时临时开启；手机和电脑都留在同一个 Wi-Fi 下即可。</p>
              </div>
            </div>
            <div class="ai-panel-body">
              <ol class="analysis-steps sync-steps">
                <li>确认手机和电脑连接的是同一个 Wi-Fi。</li>
                <li>点击下方按钮开启局域网服务，页面会出现二维码。</li>
                <li>用手机相机扫码，在手机上选择「发送」或「接收」数据。</li>
              </ol>
              <div class="sync-callout">${icon('shield')} 只传题库、答题记录和课程地图；不会传 API Key 与 AI 设置。关闭同步或退出题炼后，局域网服务停止。</div>
              <button class="btn btn-primary sync-start-btn" type="button" data-sync-action="start">${icon('phone')}开启手机同步</button>
              <p class="sync-hint">${icon('info')} 首次开启时，Windows 可能会询问是否允许 Node.js 访问网络；请允许「专用网络」，否则手机无法连接。</p>
            </div>
          </section>`;
      } else {
        const addresses = Array.isArray(session.addresses) ? session.addresses : [];
        if (!selectedAddress || !addresses.some((item) => item.address === selectedAddress)) {
          selectedAddress = addresses[0]?.address || '';
        }
        const url = mode === 'computer' ? currentUrl() : '';
        let qrHtml = '';
        if (mode === 'computer') {
          if (url && typeof globalThis.qrcode === 'function') {
            try {
              const qr = globalThis.qrcode(0, 'M');
              qr.addData(url);
              qr.make();
              qrHtml = qr.createSvgTag({
                cellSize: 5,
                margin: 14,
                scalable: true,
                alt: '手机扫码打开题炼同步页',
                title: '手机扫码',
              });
            } catch {
              qrHtml = '<span class="sync-qr-error">二维码生成失败，请复制下方链接。</span>';
            }
          } else if (url) {
            qrHtml = '<span class="sync-qr-error">二维码组件没有加载成功，请刷新页面后重试。</span>';
          }
        }
        const connectPanel =
          mode === 'computer'
            ? `
              <section class="sync-connect-panel">
                <div class="sync-qr-card">
                  ${
                    url && qrHtml
                      ? `<div class="sync-qr" role="img" aria-label="手机扫码打开题炼同步页">${qrHtml}</div>`
                      : `<div class="sync-qr sync-qr--empty">${icon('qr')}<span>${addresses.length ? '正在生成二维码…' : '没有找到可用的局域网地址'}</span></div>`
                  }
                  <span class="sync-qr-caption">${icon('qr')} 手机扫码打开同步页</span>
                </div>
                <div class="sync-connect-copy">
                  <span class="ai-kicker">${icon('phone')} 第 1 步 · 手机连接</span>
                  <h2>用手机相机扫码，打开互传页</h2>
                  <p>手机需要和电脑连接同一个 Wi-Fi。扫码后按手机页面提示「发送」或「接收」数据；也可以先在这边准备好要发送的内容。</p>
                  ${
                    addresses.length > 0
                      ? `<div class="sync-address-row">
                          <div class="field-label">局域网地址${addresses.length > 1 ? ' <small>打不开可以点另一个</small>' : ''}</div>
                          <div class="sync-address-list">
                            ${addresses
                              .map(
                                (item) =>
                                  `<button class="sync-address-chip ${item.address === selectedAddress ? 'is-active' : ''}" type="button" data-sync-address="${esc(item.address)}" aria-pressed="${item.address === selectedAddress}">${esc(item.address)}<small>${esc(item.name)}</small></button>`,
                              )
                              .join('')}
                          </div>
                          ${url ? `<div class="sync-url-row"><code>${esc(url)}</code><button class="btn btn-ghost btn-sm" type="button" data-sync-action="copy-url">复制链接</button></div>` : ''}
                        </div>`
                      : `<div class="sync-callout is-warn">${icon('alert')} 没有找到可用的局域网地址。请检查电脑是否连接了 Wi-Fi 或以太网，然后关闭同步并重新开启。</div>`
                  }
                  <p class="sync-hint">${icon('info')} 如果手机扫码后打不开，请确认 Windows 防火墙允许 Node.js 访问「专用网络」，或换一个 Wi-Fi 后重新开启同步。</p>
                  <div class="sync-callout">${icon('shield')} 只传题库、答题记录和课程地图；不会传 API Key 与 AI 设置。关闭同步或退出题炼后，局域网服务停止。</div>
                  <button class="btn btn-ghost btn-sm" type="button" data-sync-action="stop">${icon('wifi-off')}关闭手机同步</button>
                </div>
              </section>`
            : '';
        const pcToPhone =
          mode === 'computer'
            ? `<section class="sync-transfer-card">
                <span class="sync-card-kicker">${icon('upload')} 电脑 → 手机</span>
                <h3>把这台电脑的学习数据发到手机</h3>
                <p>发送后，手机页面会出现待接收的数据；在手机上选择合并或覆盖即可。</p>
                ${
                  slots.phone
                    ? `<div class="sync-slot is-waiting">
                        <div class="sync-slot-head"><span class="sync-pill is-waiting">${icon('clock')}等待手机接收</span><small>${esc(formatDateTime(slots.phone.offeredAt))}</small></div>
                        <strong>${esc(formatSyncSummary(slots.phone.meta))}</strong>
                        <p class="sync-slot-hint">暂存 30 分钟；接收前可以重新发送最新数据或取消。</p>
                      </div>`
                    : `<div class="sync-slot is-empty">还没有待发送的数据。</div>`
                }
                <div class="sync-actions">
                  <button class="btn btn-primary btn-sm" type="button" data-sync-action="offer" data-target="phone">${icon('upload')}${slots.phone ? '更新待发送数据' : '发送电脑数据到手机'}</button>
                  ${slots.phone ? `<button class="btn btn-ghost btn-sm" type="button" data-sync-action="clear" data-target="phone">取消发送</button>` : ''}
                </div>
              </section>`
            : `<section class="sync-transfer-card">
                <span class="sync-card-kicker">${icon('download')} 电脑 → 手机</span>
                <h3>接收电脑发来的数据</h3>
                <p>电脑端点击「发送电脑数据到手机」后，这里会出现待接收的数据。</p>
                ${slots.phone ? syncIncomingHtml(slots.phone, 'phone') : `<div class="sync-slot is-empty">等待电脑发送数据…</div>`}
              </section>`;
        const phoneToPc =
          mode === 'computer'
            ? `<section class="sync-transfer-card">
                <span class="sync-card-kicker">${icon('download')} 手机 → 电脑</span>
                <h3>接收手机发来的数据</h3>
                <p>在手机上点击「把手机数据发送到电脑」后，这里会出现待接收的数据。</p>
                ${slots.pc ? syncIncomingHtml(slots.pc, 'pc') : `<div class="sync-slot is-empty">等待手机发送数据…</div>`}
              </section>`
            : `<section class="sync-transfer-card">
                <span class="sync-card-kicker">${icon('upload')} 手机 → 电脑</span>
                <h3>把手机上的学习数据发到电脑</h3>
                <p>发送后，请在电脑上的这个页面确认「合并导入」或「覆盖本机」。</p>
                ${
                  slots.pc
                    ? `<div class="sync-slot is-waiting">
                        <div class="sync-slot-head"><span class="sync-pill is-waiting">${icon('clock')}等待电脑导入</span><small>${esc(formatDateTime(slots.pc.offeredAt))}</small></div>
                        <strong>${esc(formatSyncSummary(slots.pc.meta))}</strong>
                        <p class="sync-slot-hint">电脑确认前，这份数据会暂存在电脑本地；可以重新发送或撤回。</p>
                      </div>`
                    : `<div class="sync-slot is-empty">还没有发送给电脑的数据。</div>`
                }
                <div class="sync-actions">
                  <button class="btn btn-primary btn-sm" type="button" data-sync-action="offer" data-target="pc">${icon('upload')}${slots.pc ? '重新发送手机数据' : '把手机数据发送到电脑'}</button>
                  ${slots.pc ? `<button class="btn btn-ghost btn-sm" type="button" data-sync-action="clear" data-target="pc">撤回</button>` : ''}
                </div>
              </section>`;
        const peerIntro =
          mode === 'peer'
            ? `<div class="sync-peer-banner">${icon('circle-check')} 已通过局域网连接到电脑，可以在下面接收或发送数据。</div>`
            : '';
        const footNote =
          mode === 'peer'
            ? `<p class="sync-footnote">${icon('info')} 手机上的数据保存在这个局域网地址下。以后如果想回到在线版，可以在手机端使用侧栏的「导出备份」，再到在线版使用「导入备份」。</p>`
            : `<p class="sync-footnote">${icon('info')} 关闭手机同步或退出题炼后，待发送的暂存数据会被清空；已经导入到设备里的数据不受影响。</p>`;
        content = `
          ${peerIntro}
          ${connectPanel}
          <div class="sync-transfer-grid">
            ${pcToPhone}
            ${phoneToPc}
          </div>
          ${footNote}`;
      }

      const html = `
        <div class="sync-topline">
          <span class="sync-role">${mode === 'peer' ? `${icon('phone')} 手机端` : `${icon('keyboard')} 电脑端`}</span>
          <span class="sync-local">本机数据：${esc(localSummary)}</span>
        </div>
        ${content}`;
      if (html !== lastHtml) {
        root.innerHTML = html;
        lastHtml = html;
      }
    }

    async function refresh() {
      if (!root.isConnected || ui.route.name !== 'sync') return;
      try {
        const data = await lanApi('session', mode === 'peer' ? { token } : {});
        if (mode === 'computer') token = data.enabled ? data.token || token : '';
        session = data;
        slots = data.slots || { pc: null, phone: null };
        errorMessage = '';
      } catch (error) {
        session = null;
        errorMessage = error?.message || '无法连接电脑上的题炼同步服务。';
      }
      if (!locked) render();
    }

    async function withLock(task) {
      if (locked) return;
      locked = true;
      try {
        await task();
      } catch (error) {
        toast(error?.message || '同步操作失败，请重试。', 'error', 6500);
      } finally {
        locked = false;
        await refresh();
      }
    }

    async function takeSlot(target, modeName) {
      const response = await lanApi('take', { method: 'POST', token, body: { target } });
      if (response.slots) slots = response.slots;
      if (!response.payload) {
        toast('这份数据已经被接收或已过期。', 'info');
        return;
      }
      const success = applySyncPayload(response.payload, modeName);
      if (!success) toast('导入没有成功，可以请对方重新发送后再试。', 'info', 5000);
    }

    function confirmTake(target, modeName) {
      const source = target === 'pc' ? '手机' : '电脑';
      const slot = target === 'pc' ? slots.pc : slots.phone;
      const summary = slot ? formatSyncSummary(slot.meta) : '这份数据';
      openConfirm({
        title: modeName === 'replace' ? `用${source}数据覆盖本机？` : `合并导入${source}数据？`,
        descHtml:
          modeName === 'replace'
            ? `<p>将用${source}发来的数据替换本机的题库、答题记录和课程地图：<strong>${esc(summary)}</strong>。</p><p>本机现有的题库和记录会被覆盖，且无法撤销。建议先导出备份，不放心的话可以点「稍后再试」。</p>`
            : `<p>将把${source}发来的数据合并到本机：<strong>${esc(summary)}</strong>。</p><p>两边内容都会保留；相同题库会合并题目，并采用较新的标题、简介、课程知识点与薄弱点分析。删除操作不会在设备间同步，已删除的题库可能被另一边恢复。</p>`,
        confirmLabel: modeName === 'replace' ? '覆盖本机' : '合并导入',
        cancelLabel: '稍后再试',
        tone: modeName === 'replace' ? 'danger' : 'primary',
        iconName: modeName === 'replace' ? 'alert' : 'layers',
        onConfirm: () => withLock(() => takeSlot(target, modeName)),
      });
    }

    function handleAction(action, target) {
      if (action === 'refresh') {
        refresh();
        return;
      }
      if (action === 'copy-url') {
        const url = currentUrl();
        if (!url) return;
        withLock(async () => {
          const ok = await copyTextToClipboard(url);
          toast(ok ? '已复制同步链接' : '复制失败，请手动选择链接复制', ok ? 'success' : 'info');
        });
        return;
      }
      if (action === 'start') {
        withLock(async () => {
          const data = await lanApi('start', { method: 'POST' });
          session = data;
          token = data.token || '';
          slots = data.slots || { pc: null, phone: null };
          errorMessage = '';
          toast('手机同步已开启，请用手机相机扫码。', 'success');
        });
        return;
      }
      if (action === 'stop') {
        withLock(async () => {
          const data = await lanApi('stop', { method: 'POST' });
          session = data;
          token = '';
          slots = { pc: null, phone: null };
          toast('已关闭手机同步', 'info');
        });
        return;
      }
      if (action === 'offer') {
        if (!['pc', 'phone'].includes(target)) return;
        const payload = buildSyncPayload();
        withLock(async () => {
          const response = await lanApi('offer', { method: 'POST', token, body: { target, payload } });
          if (response.slots) slots = response.slots;
          toast(
            target === 'pc' ? '已把手机数据发送给电脑，请在电脑上确认导入。' : '已暂存电脑数据，等待手机接收。',
            'success',
          );
        });
        return;
      }
      if (action === 'clear') {
        if (!['pc', 'phone'].includes(target)) return;
        withLock(async () => {
          const response = await lanApi('clear', { method: 'POST', token, body: { target } });
          if (response.slots) slots = response.slots;
          toast(target === 'pc' ? '已撤回手机发送的数据' : '已取消发送', 'info');
        });
        return;
      }
      if (action === 'take-merge') {
        if (['pc', 'phone'].includes(target)) confirmTake(target, 'merge');
        return;
      }
      if (action === 'take-replace') {
        if (['pc', 'phone'].includes(target)) confirmTake(target, 'replace');
      }
    }

    root.addEventListener('click', (event) => {
      const addressButton = event.target.closest?.('[data-sync-address]');
      if (addressButton && root.contains(addressButton)) {
        event.preventDefault();
        selectedAddress = addressButton.dataset.syncAddress || '';
        render();
        return;
      }
      const button = event.target.closest?.('[data-sync-action]');
      if (!button || !root.contains(button)) return;
      event.preventDefault();
      handleAction(button.dataset.syncAction, button.dataset.target || '');
    });

    refresh();
    ui.lanPollTimer = setInterval(() => {
      if (!locked) refresh();
    }, 1600);
  }

  // ============================================================
  // 错题本
  // ============================================================
  function renderWrongPage() {
    const items = getAllWrongItems();
    const head = renderPageHead({
      eyebrow: `${icon('alert')} 错题本`,
      title: '错题本',
      desc: '这里收录「最近一次作答仍然错误」的题目。下一次答对，它就会自动移出。',
    });

    if (!items.length) {
      return `${head}${emptyStateHtml({
        iconName: 'circle-check',
        title: '错题本是空的',
        text: '这通常是个好信号。完成测验后，最近一次仍然答错的题会被自动收进来；答对之后又会自动移出。',
        action: `<a class="btn btn-primary" href="#/banks">${icon('play')}去练几题</a>`,
      })}`;
    }

    const groups = new Map();
    for (const item of items) {
      if (!groups.has(item.bank.id)) groups.set(item.bank.id, { bank: item.bank, items: [] });
      groups.get(item.bank.id).items.push(item);
    }
    const groupList = [...groups.values()].sort((a, b) => b.items.length - a.items.length);

    const overview = `
      <div class="wrong-overview">
        <div class="wrong-overview-copy">
          <div class="wrong-overview-mark">错</div>
          <div>
            <h3>${items.length} 道题，等你回头收拾</h3>
            <p>错题本按题库分组。先弄懂一道，再去下一道；不必一次清空。</p>
          </div>
        </div>
        <a class="btn btn-soft btn-sm" href="#/stats">${icon('chart')}查看数据统计</a>
      </div>
    `;

    const groupsHtml = groupList
      .map(({ bank, items: groupItems }) => {
        const rows = groupItems
          .map(({ question, stats, position }) => {
            const accuracy = stats.attempts ? stats.correct / stats.attempts : 0;
            const meta = `
              ${questionTypeBadge(question.type)}
              <span class="stat-warn">已练 ${stats.attempts} 次 · 错误率 ${formatPercent(1 - accuracy)}</span>
              <span>最近答错 ${formatDateTime(stats.lastAt)}</span>
            `;
            const extra = `
              <div class="wrong-item-actions">
                <button class="btn btn-primary btn-xs" type="button" data-action="start-single" data-bank="${esc(bank.id)}" data-qid="${esc(question.id)}">${icon('rotate')}练这道</button>
                <a class="btn btn-ghost btn-xs" href="#/bank/${encodeURIComponent(bank.id)}">查看完整题库</a>
              </div>
            `;
            return questionDetailsHtml({
              position,
              question,
              metaHtml: meta,
              given: stats.lastGiven,
              showGiven: true,
              bodyExtra: extra,
            });
          })
          .join('');
        return `
          <section class="wrong-group">
            <div class="wrong-group-head">
              <span class="wrong-group-mark">${icon('alert')}</span>
              <div class="wrong-group-title">
                <h3>${esc(bank.title)}</h3>
                <p>${groupItems.length} 道待巩固 · 最近一次仍答错</p>
              </div>
              <button class="btn btn-primary btn-sm" type="button" data-action="start-quiz" data-bank="${esc(bank.id)}" data-source="wrong">${icon('play')}练这组错题</button>
            </div>
            ${rows}
          </section>
        `;
      })
      .join('');

    return `${head}${overview}<div class="wrong-groups">${groupsHtml}</div>`;
  }

  // ============================================================
  // 新建题库
  // ============================================================
  function aiStatusHtml() {
    const status = getAiStatus();
    const showWarning = !status.ready || Boolean(status.modeWarning);
    return `
      <div class="ai-status ${showWarning ? 'is-warn' : 'is-ready'}" id="aiStatus">
        <span class="status-dot"></span>
        <span class="ai-status-text">
          ${esc(status.text)}
          ${status.modeWarning ? `<small>${esc(status.modeWarning)}</small>` : ''}
        </span>
        <a class="link-btn" href="#/settings">${status.ready ? '设置' : '去配置'}${icon('arrow-right')}</a>
      </div>
    `;
  }

  function zeroTypeCounts() {
    return Object.fromEntries(TYPE_ORDER.map((type) => [type, 0]));
  }

  function allocateTypeCountValues(total, types = TYPE_ORDER) {
    const allowed = TYPE_ORDER.filter((type) => types.includes(type));
    const counts = zeroTypeCounts();
    if (!allowed.length) return counts;
    const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
    const base = Math.floor(safeTotal / allowed.length);
    let remainder = safeTotal % allowed.length;
    for (const type of allowed) {
      counts[type] = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    }
    return counts;
  }

  function readTypeCounts(root = document) {
    const counts = zeroTypeCounts();
    for (const type of TYPE_ORDER) {
      const input = root.querySelector(`[data-type-count="${type}"]`);
      const value = Math.floor(Number(input?.value) || 0);
      counts[type] = Math.max(0, Math.min(MAX_IMPORT_QUESTIONS, Number.isFinite(value) ? value : 0));
    }
    return counts;
  }

  function typeCountsTotal(counts) {
    return TYPE_ORDER.reduce((sum, type) => sum + (Number(counts[type]) || 0), 0);
  }

  function renderTypeCountRows(counts, types = TYPE_ORDER) {
    return types
      .map(
        (type) => `
          <div class="type-count-row" data-type="${type}">
            <span class="type-pick-icon">${TYPE_META[type].mark}</span>
            <span class="type-count-copy">
              <strong>${TYPE_META[type].label}</strong>
              <small>${TYPE_META[type].desc}</small>
            </span>
            <label class="type-count-input">
              <input type="number" data-type-count="${type}" min="0" max="${MAX_IMPORT_QUESTIONS}" step="1" value="${Number(counts[type]) || 0}" inputmode="numeric" aria-label="${TYPE_META[type].label}数量">
              <span>题</span>
            </label>
          </div>
        `,
      )
      .join('');
  }

  function syncTypeCountTotal(root = document) {
    const totalNode = root.querySelector('[data-type-count-total]');
    if (!totalNode) return typeCountsTotal(readTypeCounts(root));
    const total = typeCountsTotal(readTypeCounts(root));
    totalNode.textContent = String(total);
    return total;
  }

  function renderNewPage() {
    const fileEngineDefault = getAiStatus().ready ? 'ai' : 'local';
    const fileEngineHintText =
      fileEngineDefault === 'ai'
        ? 'AI 会先识别课程，再围绕文件内容和该课程的核心知识点出题。'
        : 'AI 接口暂未配置，默认先用本地引擎出题；也可以选择 AI 出题，配置好接口后再试。';
    const fileNotice = runtime.proxy
      ? '旧版 .doc 由本地服务解析，不会上传到外网；PDF、DOCX、PPTX 在浏览器内解析。'
      : '当前为静态网页版：PDF、DOCX、PPTX 在浏览器内解析；旧版 .doc 需要本地完整版。';
    const fileSupportText = runtime.proxy
      ? '支持 PDF、Word（DOCX / DOC）、PPTX、TXT、Markdown、HTML，单个文件不超过 30 MB'
      : '支持 PDF、Word（DOCX）、PPTX、TXT、Markdown、HTML，单个文件不超过 30 MB';
    const fileAccept = runtime.proxy
      ? Extractor.ACCEPT_ATTRIBUTE
      : Extractor.ACCEPT_ATTRIBUTE.split(',')
          .filter((item) => item !== '.doc')
          .join(',');
    const head = renderPageHead({
      eyebrow: `${icon('plus')} 新建题库`,
      title: '从一个输入，长出一套题。',
      desc: '输入一道题、一个主题，粘贴一段资料，或者直接上传 PDF / Word / PPT 文件。课程文件会识别课程并据此出题；如果识别到题库 / 题单，可以直接原题导入。',
    });

    const aiPane = `
      <section class="mode-pane" id="aiPane" role="tabpanel" aria-labelledby="modeTabAi">
        ${aiStatusHtml()}
        <div class="field">
          <label class="field-label" for="topicPrompt">题目 / 主题 / 知识点 <small>输入一道题，也可以输入一个主题</small></label>
          <textarea
            class="field-textarea prompt-area"
            id="topicPrompt"
            name="topicPrompt"
            maxlength="4000"
            placeholder="例如：为什么 TCP 建立连接需要三次握手？&#10;或者：C 语言指针与数组&#10;也可以输入一个知识点，AI 会围绕它扩展成一套题。"
          ></textarea>
        </div>
        <div class="example-row">
          <span class="example-label">试试这些</span>
          ${AI_TOPIC_EXAMPLES.map(
            (topic) => `<button class="example-chip" type="button" data-example-topic="${esc(topic)}">${esc(topic)}</button>`,
          ).join('')}
        </div>
      </section>
    `;

    const localPane = `
      <section class="mode-pane hidden" id="localPane" role="tabpanel" aria-labelledby="modeTabLocal">
        <div class="ai-status is-ready">
          <span class="status-dot"></span>
          <span class="ai-status-text">
            完全在本机运行，不联网、不消耗 API 额度。
            <small>解析会附上资料原文，建议做题前快速核对一下。</small>
          </span>
        </div>
        <div class="field">
          <label class="field-label" for="materialInput">学习资料 <small>至少两三句话</small></label>
          <textarea
            class="field-textarea prompt-area"
            id="materialInput"
            name="materialInput"
            maxlength="20000"
            placeholder="把笔记、课文或知识点粘贴到这里。&#10;&#10;小技巧：用「」或 **加粗** 标出重点词，出题会更准确。"
          ></textarea>
        </div>
        <div class="example-row">
          <span class="example-label">没有资料？</span>
          <button class="example-chip" type="button" data-example-material="tcp">填入 TCP/IP 示例</button>
          <button class="example-chip" type="button" data-example-material="photosynthesis">填入光合作用示例</button>
        </div>
      </section>
    `;

    const filePane = `
      <section class="mode-pane hidden" id="filePane" role="tabpanel" aria-labelledby="modeTabFile">
        <div class="ai-status">
          <span class="status-dot"></span>
          <span class="ai-status-text">
            课程文件只在本机读取；使用 AI 出题时，仅提取出的文字会发送给你配置的模型服务。
            <small>${fileNotice}</small>
          </span>
        </div>
        <input class="hidden" id="courseFileInput" type="file" accept="${fileAccept}">
        <label class="file-drop" id="courseFileDrop" for="courseFileInput" tabindex="0">
          <span class="file-drop-icon">${icon('upload')}</span>
          <span class="file-drop-copy">
            <strong id="fileDropTitle">点击选择，或把课程文件拖到这里</strong>
            <small id="fileDropSub">${fileSupportText}</small>
          </span>
        </label>
        <div class="file-card hidden" id="fileCard">
          <span class="file-type" id="fileTypeBadge">PDF</span>
          <div class="file-card-main">
            <strong id="fileCardName"></strong>
            <small id="fileCardMeta"></small>
          </div>
          <button class="link-btn file-remove" type="button" id="removeCourseFileBtn">${icon('x')}移除</button>
        </div>
        <div class="file-detected hidden" id="fileDetected">
          <div class="file-detected-head">
            <span class="eyebrow">${icon('sparkles')}自动识别到的课程</span>
            <span class="pill" id="fileCategory"></span>
          </div>
          <strong id="fileDetectedCourse"></strong>
          <p id="fileDetectedReason"></p>
        </div>
        <div class="file-question-bank hidden" id="fileQuestionBank">
          <div class="file-question-head">
            <span class="eyebrow">${icon('library')}识别为题库 / 题单</span>
            <span class="pill" id="fileQuestionTotal"></span>
          </div>
          <div class="file-question-types" id="fileQuestionTypes"></div>
          <p class="file-question-note" id="fileQuestionNote"></p>
        </div>
        <details class="file-preview hidden" id="filePreview">
          <summary>查看提取的文本预览</summary>
          <pre id="filePreviewText"></pre>
        </details>
        <div class="file-warning hidden" id="fileWarning"></div>
        <div class="field file-course-field">
          <label class="field-label" for="courseName">课程名称 <small>识别结果可手动修改</small></label>
          <input class="field-input" id="courseName" name="courseName" type="text" maxlength="60" placeholder="上传文件后自动识别，例如：C 语言程序设计" autocomplete="off">
        </div>
        <div class="file-knowledge-box" id="fileKnowledgeBox">
          <div class="file-knowledge-head">
            <div>
              <div class="eyebrow">${icon('sparkles')} AI 课程知识点</div>
              <p class="field-hint">先让 AI 梳理课程知识结构，再生成题目会更有方向。</p>
            </div>
            <button class="ai-analyze-btn ai-analyze-btn--file" type="button" id="analyzeCourseBtn" data-idle-label="AI 分析课程知识点" disabled>
              ${icon('sparkles')}<span class="ai-analyze-label">AI 分析课程知识点</span>
            </button>
          </div>
          <div class="file-knowledge-result hidden" id="fileKnowledgeResult"></div>
        </div>
        <div class="form-section file-engine-section">
          <div class="form-section-title">出题方式 <small>题库文件可原题导入；其他文件用 AI 或本地引擎出题</small></div>
          <div class="segmented" data-segment="engine" data-target="fileEngine" role="group" aria-label="文件出题方式">
            <button class="segment hidden" type="button" data-value="original" id="fileEngineOriginal">原题导入</button>
            <button class="segment ${fileEngineDefault === 'ai' ? 'is-active' : ''}" type="button" data-value="ai">AI 出题</button>
            <button class="segment ${fileEngineDefault === 'local' ? 'is-active' : ''}" type="button" data-value="local">本地出题</button>
          </div>
          <input type="hidden" id="fileEngine" value="${fileEngineDefault}">
          <p class="field-hint" id="fileEngineHint">${esc(fileEngineHintText)}</p>
        </div>
      </section>
    `;

    const form = `
      <form class="form-card" id="newBankForm" novalidate>
        <div class="mode-tabs" role="tablist" aria-label="出题方式">
          <button class="mode-tab is-active" type="button" role="tab" id="modeTabAi" aria-selected="true" aria-controls="aiPane" data-mode-tab="ai">
            ${icon('sparkles')} AI 智能出题
          </button>
          <button class="mode-tab" type="button" role="tab" id="modeTabLocal" aria-selected="false" aria-controls="localPane" data-mode-tab="local">
            ${icon('layers')} 本地资料出题
          </button>
          <button class="mode-tab" type="button" role="tab" id="modeTabFile" aria-selected="false" aria-controls="filePane" data-mode-tab="file">
            ${icon('file')} 文件识别 / 题单导入
          </button>
        </div>
        ${aiPane}
        ${localPane}
        ${filePane}
        <div class="form-section">
          <div class="field">
            <label class="field-label" for="bankTitle">题库名称 <small>可选，不填会自动命名</small></label>
            <input class="field-input" id="bankTitle" name="bankTitle" maxlength="80" placeholder="不填则由 AI 自动命名" autocomplete="off">
          </div>
        </div>
        <div class="form-section">
          <div class="form-section-title">出题设置 <small>分别填写各题型数量；AI / 本地出题合计最多 100 题</small></div>
          <div class="field" id="difficultyBlock">
            <div class="field-label">难度</div>
            <div class="segmented" data-segment="difficulty" data-target="newDifficulty" role="group" aria-label="难度">
              ${Object.entries(DIFFICULTY_META)
                .map(
                  ([key, meta]) =>
                    `<button class="segment ${key === 'medium' ? 'is-active' : ''}" type="button" data-value="${key}">${meta.label}</button>`,
                )
                .join('')}
            </div>
            <input type="hidden" id="newDifficulty" value="medium">
          </div>
          <div class="form-section" id="typeCountBlock">
            <div class="form-section-title">题目数量（按题型） <small>填 0 表示不生成该题型</small></div>
            <div class="type-count-list">
              ${renderTypeCountRows(allocateTypeCountValues(10, TYPE_ORDER))}
            </div>
            <div class="type-count-total">合计 <strong data-type-count-total>10</strong> 题</div>
          </div>
        </div>
        <div class="generate-row">
          <div class="generate-note">
            ${icon('lock')}
            <span id="generateNoteText">AI 请求只会发送给你配置的模型服务；生成的题目保存在本机。</span>
          </div>
          <button class="btn btn-primary btn-lg" type="submit" id="generateBtn">
            <svg class="icon" aria-hidden="true"><use id="generateBtnIcon" href="#ico-sparkles"></use></svg>
            <span id="generateBtnLabel">生成题库</span>
          </button>
        </div>
        <div class="gen-error" id="genError" role="alert"></div>
      </form>
    `;

    const side = `
      <aside class="side-stack" aria-label="出题说明">
        <div class="side-card dark">
          <div class="side-card-title">${icon('zap')} 从输入到开练，只要三步</div>
          <div class="side-steps">
            <div class="side-step">
              <span class="side-step-num">1</span>
              <div class="side-step-copy"><strong>输入</strong>写下题目、主题或知识点；粘贴一段资料；或者上传课程文件，让系统识别课程并据此出题。</div>
            </div>
            <div class="side-step">
              <span class="side-step-num">2</span>
              <div class="side-step-copy"><strong>检查</strong>生成的题目会保留选项、答案和解析。先扫一眼，确认它符合你的学习目标。</div>
            </div>
            <div class="side-step">
              <span class="side-step-num">3</span>
              <div class="side-step-copy"><strong>反复练</strong>练习模式即时反馈，考试模式统一交卷。错误率会跟着每次作答自动更新。</div>
            </div>
          </div>
        </div>
        <div class="side-card">
          <div class="side-card-title">${icon('lightbulb')} 出题小贴士</div>
          <div class="side-tip"><span>${icon('target')}</span><div>题目越具体，生成的题越贴合。比如「TCP 三次握手」比「计算机网络」更聚焦。</div></div>
          <div class="side-tip"><span>${icon('file')}</span><div>上传 PDF、Word、PPT 或文本文件后，系统会识别课程；如果文件是题库或题单，还可以保留原题直接导入，不调用 AI。</div></div>
          <div class="side-tip"><span>${icon('shield')}</span><div>没有 API Key？上传课程文件或粘贴资料后选择“本地出题”，完全离线也能生成题库。</div></div>
          <a class="side-help" href="#/settings">${icon('key')} 没有准备好 AI 接口？去设置 ${icon('arrow-right')}</a>
        </div>
      </aside>
    `;

    return `${head}<div class="new-layout">${form}${side}</div>`;
  }

  function addGeneratedBank({ title, subject, description, questions, kind = 'ai', knowledgeAnalysis = null }) {
    const now = new Date().toISOString();
    const usedQuestionIds = new Set();
    const safeQuestions = questions.map((question) => {
      const copy = { ...question };
      if (!copy.id || usedQuestionIds.has(copy.id)) copy.id = uid('q');
      usedQuestionIds.add(copy.id);
      return copy;
    });
    const safeSubject = truncate(String(subject || kindMeta(kind).label).trim(), 48) || kindMeta(kind).label;
    const safeKnowledge = knowledgeAnalysis ? sanitizeKnowledgeAnalysis(knowledgeAnalysis, safeSubject) : null;
    const bank = {
      id: uid('bank'),
      title: truncate(String(title || '未命名题库').trim(), 80) || '未命名题库',
      subject: safeSubject,
      description: truncate(String(description || '').trim(), 260),
      kind: Object.prototype.hasOwnProperty.call(KIND_META, kind) ? kind : 'import',
      createdAt: now,
      updatedAt: now,
      questions: safeQuestions,
      ...(safeKnowledge ? { knowledgeAnalysis: safeKnowledge } : {}),
    };
    state.banks.unshift(bank);
    persistState();
    updateChrome();
    return bank;
  }

  function clearGenError() {
    const box = $('#genError');
    if (!box) return;
    box.classList.remove('show');
    box.innerHTML = '';
  }

  function showGenError(errorTitle, message, { settingsLink = false } = {}) {
    const box = $('#genError');
    if (!box) {
      toast(`${errorTitle}：${message}`, 'error', 6000);
      return;
    }
    box.innerHTML = `
      ${icon('alert')}
      <div class="gen-error-copy">
        <strong>${esc(errorTitle)}</strong>
        <span>${esc(message).replace(/\n/g, '<br>')}</span>
        ${settingsLink ? `<div><a class="btn btn-ghost btn-xs" href="#/settings">去 AI 设置 ${icon('arrow-right')}</a></div>` : ''}
      </div>
    `;
    box.classList.add('show');
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function showGenerationOverlay() {
    removeGenerationOverlay();
    const overlay = document.createElement('div');
    overlay.className = 'gen-overlay';
    overlay.id = 'genOverlay';
    overlay.setAttribute('role', 'status');
    overlay.innerHTML = `
      <div class="gen-dialog">
        <div class="gen-spinner"></div>
        <h3 class="gen-title">正在炼题…</h3>
        <p class="gen-message" id="genMessage">正在拆解题目中的知识点…</p>
        <p class="gen-sub" id="genSub">模型正在组织答案；题目较多时会自动分批生成，可能需要更久。</p>
        <button class="btn btn-ghost" type="button" data-action="cancel-generation">取消生成</button>
      </div>
    `;
    document.body.appendChild(overlay);
    const messages = [
      '正在拆解题目中的知识点…',
      '正在安排题型与难度…',
      '正在校准选项、答案与解析…',
      '正在把题目整理成题库…',
    ];
    let index = 0;
    ui.genTimer = setInterval(() => {
      index = (index + 1) % messages.length;
      const node = $('#genMessage');
      if (node && !ui.genProgressText) node.textContent = messages[index];
    }, 2200);
  }

  function updateGenerationProgress(completed, total) {
    if (!completed || !total) return;
    ui.genProgressText = `已生成 ${completed} / ${total} 道题…`;
    const message = $('#genMessage');
    if (message) message.textContent = ui.genProgressText;
    const sub = $('#genSub');
    if (sub) sub.textContent = '题目较多时会自动分批生成，请保持页面开启；可以随时取消。';
  }

  function removeGenerationOverlay() {
    if (ui.genTimer) {
      clearInterval(ui.genTimer);
      ui.genTimer = null;
    }
    ui.genProgressText = '';
    const overlay = $('#genOverlay');
    if (overlay) overlay.remove();
  }

  function cancelGeneration() {
    if (ui.genAbort) ui.genAbort.abort();
    removeGenerationOverlay();
  }

  function showFileExtractOverlay(fileName) {
    removeFileExtractOverlay();
    clearToasts();
    const overlay = document.createElement('div');
    overlay.className = 'gen-overlay';
    overlay.id = 'fileExtractOverlay';
    overlay.setAttribute('role', 'status');
    overlay.innerHTML = `
      <div class="gen-dialog">
        <div class="gen-spinner"></div>
        <h3 class="gen-title">正在读取课程文件…</h3>
        <p class="gen-message" id="fileExtractMessage">正在提取文件中的文字…</p>
        <p class="gen-sub" id="fileExtractSub"></p>
      </div>
    `;
    document.body.appendChild(overlay);
    const sub = document.getElementById('fileExtractSub');
    if (sub) sub.textContent = fileName ? `文件：${fileName}` : '';
    const messages = [
      '正在提取文件中的文字…',
      '正在整理段落与内容结构…',
      '正在识别课程与知识点…',
    ];
    let index = 0;
    ui.fileExtractTimer = setInterval(() => {
      index = (index + 1) % messages.length;
      const node = document.getElementById('fileExtractMessage');
      if (node) node.textContent = messages[index];
    }, 1800);
  }

  function removeFileExtractOverlay() {
    if (ui.fileExtractTimer) {
      clearInterval(ui.fileExtractTimer);
      ui.fileExtractTimer = null;
    }
    const overlay = document.getElementById('fileExtractOverlay');
    if (overlay) overlay.remove();
  }

  function setFileExtractStatus(title, message) {
    if (ui.fileExtractTimer) {
      clearInterval(ui.fileExtractTimer);
      ui.fileExtractTimer = null;
    }
    const titleNode = document.querySelector('#fileExtractOverlay .gen-title');
    const messageNode = document.getElementById('fileExtractMessage');
    if (titleNode && title) titleNode.textContent = title;
    if (messageNode && message) messageNode.textContent = message;
  }

  async function loadEmfConverter() {
    if (globalThis.TilianEmfConverter) return globalThis.TilianEmfConverter;
    if (!emfConverterPromise) {
      emfConverterPromise = (async () => {
        const moduleUrl = new URL(`vendor/emf-converter/lite.mjs?v=${encodeURIComponent(APP_VERSION)}`, document.baseURI).href;
        setFileExtractStatus('正在加载公式转换组件…', '首次转换需要载入浏览器公式组件，请稍候…');
        let source = '';
        let lastError = null;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25000);
          try {
            const response = await fetch(moduleUrl, { cache: 'force-cache', signal: controller.signal });
            if (!response.ok) throw new Error(`公式转换组件返回 HTTP ${response.status}`);
            source = await response.text();
            if (source.length < 2000) throw new Error('公式转换组件内容不完整');
            break;
          } catch (error) {
            lastError = error;
          } finally {
            clearTimeout(timer);
          }
          if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 800));
        }
        if (!source) throw new Error(`公式转换组件下载失败：${lastError?.message || lastError || '未知错误'}`);
        let module = null;
        const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        try {
          module = await import(blobUrl);
        } catch (error) {
          try {
            module = await import(moduleUrl);
          } catch {
            throw new Error(`公式转换组件无法执行：${error?.message || error}`);
          }
        } finally {
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        }
        if (module) {
          if (typeof module.convertMetafileToDataUrl !== 'function' || typeof module.getMetafileInfo !== 'function') {
            throw new Error('模块没有导出所需的转换函数');
          }
          globalThis.TilianEmfConverter = module;
          return module;
        }
        throw new Error('浏览器公式转换组件没有加载成功');
      })().catch((error) => {
        emfConverterPromise = null;
        throw new Error(`浏览器公式转换组件加载失败：${error?.message || error}`);
      });
    }
    return emfConverterPromise;
  }

  function decodeFormulaDataUrl(dataUrl) {
    const match = /^data:image\/(?:x-wmf|x-emf);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || '').trim());
    if (!match) throw new Error('公式图数据格式不正确');
    const binary = atob(match[1].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  async function convertFormulaImagesInBrowser(formulas, onProgress) {
    const converter = await loadEmfConverter();
    const results = new Map();
    let nextIndex = 0;
    let completed = 0;
    const worker = async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= formulas.length) return;
        const formula = formulas[index];
        try {
          const bytes = decodeFormulaDataUrl(formula.dataUrl);
          const info = await converter.getMetafileInfo(bytes);
          if (!info || !info.width || !info.height) throw new Error('无法读取公式尺寸');
          const targetWidth = Math.max(4, Number(formula.width) || info.width);
          const targetHeight = Math.max(4, Number(formula.height) || info.height);
          const density = targetWidth <= 80 ? 3 : 2;
          const pixelWidth = Math.min(1800, Math.max(8, Math.round(targetWidth * density)));
          const pixelHeight = Math.min(1800, Math.max(8, Math.round(targetHeight * density)));
          const scale = Math.max(0.25, Math.min(4, pixelWidth / info.width));
          const dataUrl = await converter.convertMetafileToDataUrl(bytes, {
            dpiScale: scale,
            maxWidth: pixelWidth,
            maxHeight: pixelHeight,
            maxCanvasDimension: 1800,
            gdiAntialias: true,
            timeoutMs: 15000,
          });
          if (!dataUrl) throw new Error('WMF / EMF 重放失败');
          results.set(Number(formula.id), {
            id: formula.id,
            ok: true,
            dataUrl,
            width: targetWidth,
            height: targetHeight,
            pixelWidth,
            pixelHeight,
          });
        } catch (error) {
          results.set(Number(formula.id), {
            id: formula.id,
            ok: false,
            error: String(error?.message || error),
          });
        }
        completed += 1;
        if (typeof onProgress === 'function') onProgress(completed, formulas.length);
        // 让出主线程，避免公式很多时页面看起来卡死。
        if (completed % 6 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, formulas.length) }, () => worker()));
    return results;
  }

  async function convertFormulaImagesViaServer(formulas) {
    const response = await fetch(new URL('api/convert-formulas', document.baseURI), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: formulas.map((formula) => ({
          id: formula.id,
          dataUrl: formula.dataUrl,
          width: formula.width || 0,
          height: formula.height || 0,
        })),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `公式转换服务返回 HTTP ${response.status}`);
    }
    return new Map(
      (Array.isArray(data.items) ? data.items : [])
        .filter((item) => item?.ok && typeof item.dataUrl === 'string')
        .map((item) => [Number(item.id), item]),
    );
  }

  async function convertFormulaImages(result) {
    const formulas = Array.isArray(result?.formulaImages) ? result.formulaImages : [];
    if (!formulas.length) return result;
    result.formulaIncomplete = false;
    result.formulaConvertedCount = 0;
    const originalWarnings = Array.isArray(result.warnings) ? result.warnings : [];
    const otherWarnings = originalWarnings.filter((warning) => !/WMF \/ EMF 公式图/.test(warning));
    setFileExtractStatus('正在转换试卷公式…', `发现 ${formulas.length} 张 WMF / EMF 公式图，正在转成可显示的图片…`);

    const converted = new Map();
    let serverError = null;
    if (runtime.proxy) {
      try {
        const serverResults = await convertFormulaImagesViaServer(formulas);
        for (const [id, item] of serverResults) converted.set(id, item);
      } catch (error) {
        serverError = error;
      }
    }
    const missing = formulas.filter((formula) => !converted.has(Number(formula.id)));
    let browserError = null;
    if (missing.length) {
      try {
        setFileExtractStatus('正在浏览器内转换公式…', `剩余 ${missing.length} / ${formulas.length} 张公式图，正在本地浏览器内转换…`);
        const browserResults = await convertFormulaImagesInBrowser(missing, (done, total) => {
          if (done === total || done % 12 === 0) {
            setFileExtractStatus('正在浏览器内转换公式…', `已转换 ${done} / ${total} 张公式图，请稍候…`);
          }
        });
        for (const [id, item] of browserResults) {
          if (item?.ok) converted.set(id, item);
        }
      } catch (error) {
        browserError = error;
      }
    }

    let failed = 0;
    result.formulaImages = formulas.map((formula) => {
      const item = converted.get(Number(formula.id));
      if (!item || typeof item.dataUrl !== 'string') {
        failed += 1;
        return { ...formula, converted: false };
      }
      return {
        ...formula,
        dataUrl: item.dataUrl,
        width: Number(item.width) || formula.width || 0,
        height: Number(item.height) || formula.height || 0,
        pixelWidth: item.pixelWidth || 0,
        pixelHeight: item.pixelHeight || 0,
        converted: true,
      };
    });
    result.formulaConvertedCount = formulas.length - failed;
    if (failed > 0) {
      result.formulaIncomplete = true;
      const detail = browserError?.message || serverError?.message || '';
      result.warnings = [
        ...otherWarnings,
        `有 ${failed} 张公式图转换失败${detail ? `：${String(detail).slice(0, 150)}` : ''}。为避免导入缺少公式的残缺题库，已暂停这份文件的原题导入；可以重试，或改用「图片试卷」识别。`,
      ];
    } else {
      result.warnings = otherWarnings;
      if (serverError && missing.length) {
        // 本地服务不可用时已经由浏览器完成转换，不需要额外打扰用户。
      }
    }
    return result;
  }

  function attachNewPage() {
    const form = $('#newBankForm');
    if (!form) return;

    const aiPane = $('#aiPane');
    const localPane = $('#localPane');
    const filePane = $('#filePane');
    const topicPrompt = $('#topicPrompt');
    const materialInput = $('#materialInput');
    const titleInput = $('#bankTitle');
    const difficultyBlock = $('#difficultyBlock');
    const generateBtn = $('#generateBtn');
    const generateBtnLabel = $('#generateBtnLabel');
    const generateBtnIcon = $('#generateBtnIcon');
    const generateNoteText = $('#generateNoteText');
    const fileEngineInput = $('#fileEngine');
    const fileEngineHint = $('#fileEngineHint');
    const courseFileInput = $('#courseFileInput');
    const courseFileDrop = $('#courseFileDrop');
    const fileDropTitle = $('#fileDropTitle');
    const fileDropSub = $('#fileDropSub');
    const fileCard = $('#fileCard');
    const fileTypeBadge = $('#fileTypeBadge');
    const fileCardName = $('#fileCardName');
    const fileCardMeta = $('#fileCardMeta');
    const removeCourseFileBtn = $('#removeCourseFileBtn');
    const fileDetected = $('#fileDetected');
    const fileCategory = $('#fileCategory');
    const fileDetectedCourse = $('#fileDetectedCourse');
    const fileDetectedReason = $('#fileDetectedReason');
    const fileQuestionBank = $('#fileQuestionBank');
    const fileQuestionTotal = $('#fileQuestionTotal');
    const fileQuestionTypes = $('#fileQuestionTypes');
    const fileQuestionNote = $('#fileQuestionNote');
    const fileEngineOriginal = $('#fileEngineOriginal');
    const filePreview = $('#filePreview');
    const filePreviewText = $('#filePreviewText');
    const fileWarning = $('#fileWarning');
    const courseNameInput = $('#courseName');
    const analyzeCourseBtn = $('#analyzeCourseBtn');
    const fileKnowledgeResult = $('#fileKnowledgeResult');
    const tabs = $$('.mode-tab', form);
    const fileBadgeLabels = {
      pdf: 'PDF',
      docx: 'DOCX',
      doc: 'DOC',
      pptx: 'PPTX',
      txt: 'TXT',
      md: 'MD',
      markdown: 'MD',
      html: 'HTML',
      htm: 'HTML',
    };
    const fileSupportSummary = runtime.proxy
      ? '支持 PDF、Word（DOCX / DOC）、PPTX、TXT、Markdown、HTML，单个文件不超过 30 MB'
      : '支持 PDF、Word（DOCX）、PPTX、TXT、Markdown、HTML，单个文件不超过 30 MB';

    let mode = 'ai';
    let fileState = null;
    let fileBusy = false;
    let fileRequestId = 0;
    let courseAnalysisBusy = false;
    let courseAnalysisRequestId = 0;
    let courseAnalysisController = null;
    let lastAutoTitle = '';
    const defaultFileEngine = getAiStatus().ready ? 'ai' : 'local';
    const defaultTypeCounts = allocateTypeCountValues(10, TYPE_ORDER);

    const fileEngine = () => {
      const value = fileEngineInput?.value || '';
      if (value === 'original' && fileState?.parsed?.recognized) return 'original';
      return value === 'local' ? 'local' : 'ai';
    };
    const setTypeCountValues = (counts) => {
      for (const type of TYPE_ORDER) {
        const input = $(`[data-type-count="${type}"]`, form);
        if (input) input.value = String(Math.max(0, Number(counts?.[type]) || 0));
      }
      syncTypeCountTotal(form);
    };
    const setFileEngineValue = (value) => {
      if (!fileEngineInput) return;
      fileEngineInput.value = value;
      for (const button of $$('[data-segment="engine"] .segment', form)) {
        button.classList.toggle('is-active', button.dataset.value === fileEngine());
      }
    };
    const difficultyLabel = () => DIFFICULTY_META[$('#newDifficulty')?.value]?.label || DIFFICULTY_META.medium.label;
    const currentFileCourse = () => courseNameInput?.value.trim() || fileState?.detected?.course || '综合课程';
    const courseWasEdited = () =>
      Boolean(fileState && courseNameInput && courseNameInput.value.trim() !== fileState.detected.course);
    const currentFileTitle = () => titleInput.value.trim() || fileState?.detected?.suggestedTitle || '课程文件题库';

    const updateFileEngineHint = () => {
      if (!fileEngineHint) return;
      if (fileEngine() === 'original') {
        fileEngineHint.textContent = '直接导入识别到的原题，保留题干、选项、答案、解析和评分点，不调用 AI；可在下方修改各题型的导入数量。';
      } else if (fileEngine() === 'ai') {
        const status = getAiStatus();
        fileEngineHint.textContent = status.ready
          ? 'AI 会参考初步识别结果，结合文件内容确定课程并出题；如果手动修改了课程名称，会以你的填写为准。'
          : 'AI 接口尚未配置，生成时会提示；可以改用「本地出题」，或先到 AI 设置完成配置。';
      } else {
        fileEngineHint.textContent = '从文件中提取关键句和术语生成题目，完全离线，不消耗 AI 额度。';
      }
    };

    const applyModeUi = () => {
      const engine = fileEngine();
      for (const tab of tabs) {
        const active = tab.dataset.modeTab === mode;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', String(active));
      }
      aiPane.classList.toggle('hidden', mode !== 'ai');
      localPane.classList.toggle('hidden', mode !== 'local');
      if (filePane) filePane.classList.toggle('hidden', mode !== 'file');
      const showDifficulty = mode === 'ai' || (mode === 'file' && engine === 'ai');
      difficultyBlock.classList.toggle('hidden', !showDifficulty);

      if (mode === 'ai') {
        generateBtnLabel.textContent = '生成题库';
        if (generateBtnIcon) generateBtnIcon.setAttribute('href', '#ico-sparkles');
        titleInput.placeholder = '不填则由 AI 自动命名';
        generateNoteText.textContent = 'AI 请求只会发送给你配置的模型服务；生成的题目保存在本机。';
      } else if (mode === 'local') {
        generateBtnLabel.textContent = '从资料生成';
        if (generateBtnIcon) generateBtnIcon.setAttribute('href', '#ico-file');
        titleInput.placeholder = '不填则根据资料自动命名';
        generateNoteText.textContent = '本地生成完全离线，不发送网络请求，也不消耗任何额度。';
      } else {
        const useAi = engine === 'ai';
        generateBtnLabel.textContent =
          engine === 'original' ? '原题导入题库' : useAi ? 'AI 识别并出题' : '从文件生成题库';
        if (generateBtnIcon) generateBtnIcon.setAttribute('href', engine === 'original' ? '#ico-library' : useAi ? '#ico-sparkles' : '#ico-file');
        titleInput.placeholder = '不填则根据文件自动命名';
        generateNoteText.textContent =
          engine === 'original'
            ? '原题导入只整理为本机题库，不调用 AI，不改写题干、选项、答案与解析。'
            : useAi
              ? 'AI 只会收到文件提取出的文字，不会上传原始文件；生成的题目保存在本机。'
              : '本地出题完全离线；生成的题目保存在本机。';
      }
      updateFileEngineHint();
    };

    const setMode = (nextMode) => {
      mode = nextMode === 'local' || nextMode === 'file' ? nextMode : 'ai';
      applyModeUi();
      clearGenError();
    };

    const updateCourseAnalyzeButton = () => {
      if (!analyzeCourseBtn) return;
      const label = $('.ai-analyze-label', analyzeCourseBtn);
      analyzeCourseBtn.disabled = !fileState || courseAnalysisBusy;
      analyzeCourseBtn.classList.toggle('is-busy', courseAnalysisBusy);
      analyzeCourseBtn.setAttribute('aria-busy', String(courseAnalysisBusy));
      if (label) {
        label.textContent = courseAnalysisBusy
          ? 'AI 分析中…'
          : fileState?.knowledgeAnalysis
            ? '重新分析'
            : 'AI 分析课程知识点';
      }
    };

    const renderCourseKnowledge = () => {
      if (!fileKnowledgeResult) return;
      const analysis = fileState?.knowledgeAnalysis;
      fileKnowledgeResult.classList.toggle('hidden', !analysis);
      fileKnowledgeResult.innerHTML = analysis ? knowledgeAnalysisHtml(analysis) : '';
    };

    const cancelCourseAnalysis = () => {
      courseAnalysisRequestId += 1;
      if (courseAnalysisController) {
        courseAnalysisController.abort();
        courseAnalysisController = null;
      }
      courseAnalysisBusy = false;
    };

    const handleCourseAnalysis = async () => {
      if (!fileState || courseAnalysisBusy) return;
      if (!ensureAnalysisAi('AI 课程知识点分析')) return;
      clearGenError();
      const requestId = ++courseAnalysisRequestId;
      if (courseAnalysisController) courseAnalysisController.abort();
      const controller = new AbortController();
      courseAnalysisController = controller;
      courseAnalysisBusy = true;
      updateCourseAnalyzeButton();
      const course = currentFileCourse();
      try {
        const result = await AI.analyzeCourseKnowledge({
          course,
          subject: course,
          title: currentFileTitle(),
        material: Extractor.condenseText(textWithoutImageMarkers(fileState.result.text), Extractor.AI_MATERIAL_MAX),
          config: analysisConfig(),
          proxy: runtime.proxy,
          signal: controller.signal,
        });
        if (requestId !== courseAnalysisRequestId || !fileState || !form.isConnected) return;
        fileState.knowledgeAnalysis = sanitizeKnowledgeAnalysis(result, course);
        renderCourseKnowledge();
        updateCourseAnalyzeButton();
        toast('AI 课程知识点分析已生成', 'success');
      } catch (error) {
        if (error?.name === 'AbortError' || requestId !== courseAnalysisRequestId) return;
        const settingsLink =
          [401, 403, 404].includes(error?.status) ||
          ['MISSING_BASE_URL', 'MISSING_MODEL', 'INVALID_BASE_URL', 'NETWORK_ERROR', 'PROXY_UNAVAILABLE'].includes(error?.code);
        showGenError('AI 分析失败', analysisErrorMessage(error), { settingsLink });
      } finally {
        if (requestId === courseAnalysisRequestId) {
          courseAnalysisBusy = false;
          if (courseAnalysisController === controller) courseAnalysisController = null;
          updateCourseAnalyzeButton();
        }
      }
    };

    const renderFileState = () => {
      if (!fileState) {
        fileCard?.classList.add('hidden');
        fileDetected?.classList.add('hidden');
        fileQuestionBank?.classList.add('hidden');
        fileEngineOriginal?.classList.add('hidden');
        filePreview?.classList.add('hidden');
        fileWarning?.classList.add('hidden');
        if (fileDropTitle) fileDropTitle.textContent = '点击选择，或把课程文件拖到这里';
        if (fileDropSub) {
          fileDropSub.textContent = fileSupportSummary;
        }
        if (filePreviewText) filePreviewText.textContent = '';
        if (fileWarning) fileWarning.textContent = '';
        if (courseNameInput) courseNameInput.value = '';
        if (courseFileDrop) courseFileDrop.classList.remove('has-file', 'is-dragover');
        renderCourseKnowledge();
        updateCourseAnalyzeButton();
        return;
      }

      const result = fileState.result;
      const detected = fileState.detected;
      const extension = Extractor.getExtension(fileState.file.name);
      fileCard?.classList.remove('hidden');
      if (fileTypeBadge) fileTypeBadge.textContent = fileBadgeLabels[extension] || 'FILE';
      if (fileCardName) fileCardName.textContent = fileState.file.name;
      if (fileCardMeta) {
        fileCardMeta.textContent = Extractor.formatFileSummary(result) + (result.warnings?.length ? '（有提示）' : '');
      }
      if (fileDetected) {
        fileDetected.classList.remove('hidden');
        fileDetected.classList.toggle('is-low', detected.confidence === 'low');
        fileDetected.classList.toggle('is-medium', detected.confidence === 'medium');
      }
      if (fileCategory) fileCategory.textContent = `${detected.category || '综合'} · 置信度 ${detected.confidenceLabel || '低'}`;
      if (fileDetectedCourse) fileDetectedCourse.textContent = detected.course;
      if (fileDetectedReason) fileDetectedReason.textContent = detected.reason;
      const parsed = fileState.parsed;
      const isBankFile = Boolean(parsed?.recognized && parsed.questions?.length);
      fileEngineOriginal?.classList.toggle('hidden', !isBankFile);
      if (fileQuestionBank) {
        fileQuestionBank.classList.toggle('hidden', !isBankFile);
        if (isBankFile) {
          if (fileQuestionTotal) {
            fileQuestionTotal.textContent = `共 ${parsed.total} 道题${parsed.figureCount ? ` · 题图 ${parsed.figureCount} 张` : ''}${parsed.formulaCount ? ` · 公式 ${parsed.formulaCount} 张` : ''}${parsed.skipped ? ` · 跳过 ${parsed.skipped} 道` : ''}`;
          }
          if (fileQuestionTypes) {
            fileQuestionTypes.innerHTML = TYPE_ORDER.filter((type) => (parsed.counts?.[type] || 0) > 0)
              .map(
                (type) =>
                  `<span class="file-question-type">${TYPE_META[type].short} <strong>${parsed.counts[type]}</strong> 道</span>`,
              )
              .join('');
          }
          if (fileQuestionNote) {
            const parsedWarnings = Array.isArray(parsed.warnings) ? parsed.warnings : [];
            fileQuestionNote.textContent = `已按识别结果填好下方的各题型数量，并默认选择「原题导入」。可直接导入，也可以修改各题型数量；原题导入按原顺序选取，不调用 AI，不会改写题目。${
              parsed.figureCount ? ` 已识别并保留 ${parsed.figureCount} 张题目配图。` : ''
            }${
              parsed.formulaCount ? ` 已把 ${parsed.formulaCount} 张公式图放回题干、选项和答案的原位置。` : ''
            }${
              parsed.formulaFillCount ? ` 其中 ${parsed.formulaFillCount} 道填空题的答案是公式图，公式无法直接键入，练习时请对照参考答案核对。` : ''
            }${parsedWarnings.length ? ` ${parsedWarnings.slice(0, 2).join(' ')}` : ''}`;
          }
        }
      }
      filePreview?.classList.remove('hidden');
      if (filePreviewText) {
        const preview = result.text
          .replace(/\[\[题炼图片:\d+\]\]/g, '[图片]')
          .replace(/\[\[题炼公式:\d+(?:\|[\d.]+\|[\d.]+)?\]\]/g, '[公式]')
          .replace(/\[\[u\]\]|\[\[\/u\]\]/g, '')
          .slice(0, 1600);
        filePreviewText.textContent = (preview + (result.text.length > 1600 ? '\n\n……（预览仅展示开头部分）' : '')).trim();
      }
      if (fileWarning) {
        const warnings = Array.isArray(result.warnings) ? result.warnings : [];
        fileWarning.classList.toggle('hidden', !warnings.length);
        fileWarning.textContent = warnings.join(' ');
      }
      if (fileDropTitle) fileDropTitle.textContent = '点击更换，或把新的课程文件拖到这里';
      if (fileDropSub) fileDropSub.textContent = `当前文件：${fileState.file.name} · ${Extractor.formatBytes(fileState.file.size)}`;
      if (courseNameInput) courseNameInput.value = detected.course;
      if (courseFileDrop) courseFileDrop.classList.add('has-file');
      renderCourseKnowledge();
      updateCourseAnalyzeButton();
    };

    const handleCourseFile = async (file) => {
      if (!file || fileBusy) return;
      if (!Extractor) {
        showGenError('文件读取失败', '文件解析组件没有加载成功，请刷新页面后再试。');
        return;
      }
      clearGenError();
      try {
        Extractor.validateFile(file);
      } catch (error) {
        showGenError('无法添加文件', error.userMessage || error.message || '无法添加这个文件。');
        return;
      }
      if (Extractor.getExtension(file.name) === 'doc' && !runtime.proxy) {
        showGenError(
          '旧版 .doc 暂不可用',
          '当前页面没有连接本地解析服务（GitHub Pages 等静态版属于这种情况）。请把文件另存为 .docx 或 PDF，或使用题炼本地完整版。',
        );
        return;
      }

      fileBusy = true;
      const requestId = ++fileRequestId;
      generateBtn.disabled = true;
      showFileExtractOverlay(file.name);
      try {
        const result = await Extractor.extractFile(file);
        await convertFormulaImages(result);
        if (requestId !== fileRequestId || !form.isConnected) return;
        const detected = Extractor.recognizeCourse({
          fileName: file.name,
          text: textWithoutImageMarkers(result.text),
          metadata: result.metadata,
          metadataText: result.metadataText,
        });
        const parsed = QuestionParser
          ? QuestionParser.parseQuestionBank(result.text, {
              images: result.images || [],
              formulas: result.formulaImages || [],
            })
          : { recognized: false, total: 0, counts: zeroTypeCounts(), questions: [], warnings: [], skipped: 0, truncated: false, figureCount: 0, formulaCount: 0, formulaFillCount: 0 };
        cancelCourseAnalysis();
        fileState = { file, result, detected, parsed, knowledgeAnalysis: null };
        if (parsed.recognized) {
          setFileEngineValue('original');
          setTypeCountValues(parsed.counts);
        } else {
          if (fileEngineInput?.value === 'original') setFileEngineValue(defaultFileEngine);
          setTypeCountValues(defaultTypeCounts);
        }
        if (!titleInput.value.trim() || titleInput.value.trim() === lastAutoTitle) {
          titleInput.value = detected.suggestedTitle || '';
        }
        lastAutoTitle = detected.suggestedTitle || '';
        renderFileState();
        applyModeUi();
      } catch (error) {
        if (requestId === fileRequestId) {
          showGenError('文件读取失败', error.userMessage || error.message || '无法读取这个文件。');
        }
      } finally {
        removeFileExtractOverlay();
        if (requestId === fileRequestId) {
          fileBusy = false;
          if (generateBtn.isConnected) generateBtn.disabled = ui.generating;
        }
      }
    };

    const composeFileDescription = (engine, course, count, diffLabel) => {
      if (!fileState) return '';
      const summary = Extractor.formatFileSummary(fileState.result);
      const name = truncate(fileState.file.name, 54);
      if (engine === 'ai') {
        return `根据课程文件「${name}」识别为「${course}」，由 AI 生成。${summary}。难度：${diffLabel}，共 ${count} 题。`;
      }
      return `根据课程文件「${name}」识别为「${course}」生成。${summary}。共 ${count} 题；本地规则出题，建议对照原文核对。`;
    };

    for (const tab of tabs) {
      tab.addEventListener('click', () => setMode(tab.dataset.modeTab));
    }

    for (const group of $$('.segmented', form)) {
      const hidden = $(`#${group.dataset.target}`);
      if (!hidden) continue;
      for (const button of $$('.segment', group)) {
        button.addEventListener('click', () => {
          for (const other of $$('.segment', group)) other.classList.toggle('is-active', other === button);
          hidden.value = button.dataset.value || '';
          if (group.dataset.segment === 'engine') {
            applyModeUi();
            clearGenError();
          }
        });
      }
    }

    form.addEventListener('input', (event) => {
      if (!(event.target instanceof Element) || !event.target.matches('[data-type-count]')) return;
      syncTypeCountTotal(form);
    });
    form.addEventListener('change', (event) => {
      if (!(event.target instanceof Element) || !event.target.matches('[data-type-count]')) return;
      const value = Math.max(0, Math.min(MAX_IMPORT_QUESTIONS, Math.floor(Number(event.target.value) || 0)));
      event.target.value = String(value);
      syncTypeCountTotal(form);
    });

    for (const button of $$('[data-example-topic]', form)) {
      button.addEventListener('click', () => {
        const topic = button.dataset.exampleTopic || '';
        topicPrompt.value = topic;
        if (topic) {
          titleInput.value = topic;
          lastAutoTitle = topic;
        }
        clearGenError();
        topicPrompt.focus();
      });
    }

    for (const button of $$('[data-example-material]', form)) {
      button.addEventListener('click', () => {
        const key = button.dataset.exampleMaterial;
        if (!key || !SAMPLE_MATERIALS[key]) return;
        materialInput.value = SAMPLE_MATERIALS[key];
        titleInput.value = SAMPLE_MATERIAL_TITLES[key] || '';
        lastAutoTitle = titleInput.value.trim();
        clearGenError();
        materialInput.focus();
      });
    }

    courseFileInput?.addEventListener('change', () => {
      const file = courseFileInput.files?.[0];
      courseFileInput.value = '';
      if (file) handleCourseFile(file);
    });

    courseFileDrop?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        courseFileInput?.click();
      }
    });

    for (const eventName of ['dragenter', 'dragover']) {
      courseFileDrop?.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        courseFileDrop.classList.add('is-dragover');
      });
    }
    courseFileDrop?.addEventListener('dragleave', (event) => {
      if (!event.relatedTarget || !courseFileDrop.contains(event.relatedTarget)) {
        courseFileDrop.classList.remove('is-dragover');
      }
    });
    courseFileDrop?.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      courseFileDrop.classList.remove('is-dragover');
      const file = event.dataTransfer?.files?.[0];
      if (file) handleCourseFile(file);
    });

    analyzeCourseBtn?.addEventListener('click', handleCourseAnalysis);

    removeCourseFileBtn?.addEventListener('click', () => {
      const titleWasAuto = Boolean(lastAutoTitle) && titleInput.value.trim() === lastAutoTitle;
      cancelCourseAnalysis();
      fileState = null;
      fileRequestId += 1;
      if (titleWasAuto) titleInput.value = '';
      lastAutoTitle = '';
      if (fileEngineInput?.value === 'original') setFileEngineValue(defaultFileEngine);
      setTypeCountValues(defaultTypeCounts);
      renderFileState();
      applyModeUi();
      clearGenError();
    });

    form.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        form.requestSubmit();
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearGenError();
      if (ui.generating || fileBusy) return;

      const title = titleInput.value.trim();
      const typeCounts = readTypeCounts(form);
      const types = TYPE_ORDER.filter((type) => typeCounts[type] > 0);
      const count = typeCountsTotal(typeCounts);
      const difficulty = $('#newDifficulty').value || 'medium';
      if (!types.length) {
        showGenError('还没有设置题目数量', '至少给一种题型填写大于 0 的数量，才能生成或导入题目。');
        return;
      }

      const fromFile = mode === 'file';
      const engine = fileEngine();

      if (fromFile && engine === 'original') {
        if (!fileState?.parsed?.recognized) {
          showGenError('没有识别到题库', '这个文件没有被识别成题单，请改用「AI 出题」或「本地出题」，或检查题库格式后重新上传。');
          return;
        }
        const parsed = fileState.parsed;
        const overLimitType = TYPE_ORDER.find((type) => typeCounts[type] > (parsed.counts?.[type] || 0));
        if (overLimitType) {
          showGenError(
            '导入数量超过了识别数量',
            `识别到${TYPE_META[overLimitType].label} ${parsed.counts?.[overLimitType] || 0} 道，无法导入 ${typeCounts[overLimitType]} 道。请调低该题型数量后再试。`,
          );
          return;
        }
        const taken = zeroTypeCounts();
        const selectedQuestions = [];
        for (const question of parsed.questions) {
          const type = question.type;
          if (!TYPE_ORDER.includes(type) || taken[type] >= typeCounts[type]) continue;
          taken[type] += 1;
          selectedQuestions.push(question);
        }
        const safeQuestions = selectedQuestions
          .map((question) => sanitizeQuestion({ ...question, id: uid('q') }))
          .filter(Boolean);
        if (!safeQuestions.length) {
          showGenError('原题导入失败', '识别出的题目没有通过数据校验，请检查文件内容后重试，或改用 AI / 本地出题。');
          return;
        }
        const finalSubject = currentFileCourse();
        const finalTitle = title || currentFileTitle();
        const fileSummary = Extractor.formatFileSummary(fileState.result);
        const finalDescription = `原题导入自「${truncate(fileState.file.name, 54)}」，识别为「${finalSubject}」，共 ${safeQuestions.length} 道题。${fileSummary}。保留原题干、选项、答案与解析，未调用 AI。`;
        const bank = addGeneratedBank({
          title: finalTitle,
          subject: finalSubject,
          description: finalDescription,
          questions: safeQuestions,
          kind: 'import',
          knowledgeAnalysis: fileState.knowledgeAnalysis || null,
        });
        navigate(`bank/${encodeURIComponent(bank.id)}`);
        const skippedBySelection = parsed.total - safeQuestions.length;
        toast(
          `已原题导入 ${bank.questions.length} 道题${skippedBySelection > 0 ? `（按题型选择，省略 ${skippedBySelection} 道）` : ''}`,
          'success',
          skippedBySelection > 0 ? 6000 : 4000,
        );
        return;
      }

      if (count > MAX_GENERATE_QUESTIONS) {
        showGenError(
          '题目数量超过上限',
          `AI / 本地出题合计最多 ${MAX_GENERATE_QUESTIONS} 题，请调低下方各题型数量。若上传的是题单，可以选择「原题导入」导入超过 100 题的题库。`,
        );
        return;
      }

      if (mode === 'local' || (fromFile && engine === 'local')) {
        let materialText = '';
        if (fromFile) {
          if (!fileState) {
            showGenError('还没有添加课程文件', '点击文件区域选择课程文件，或把文件拖进来。系统会先识别课程，再生成题目。');
            return;
          }
          materialText = Extractor.condenseText(textWithoutImageMarkers(fileState.result.text), Extractor.LOCAL_MATERIAL_MAX);
        } else {
          materialText = materialInput.value.trim();
          if (!materialText) {
            showGenError('还没有粘贴资料', '把笔记、课文或知识点粘贴到「学习资料」中。内容越完整，生成的题目越准确。');
            materialInput.focus();
            return;
          }
        }

        const generationTitle = fromFile ? currentFileTitle() : title;
        let result;
        try {
          result = generateFromLocalMaterial({ material: materialText, count, types, typeCounts, title: generationTitle });
        } catch (error) {
          showGenError('生成失败', error.userMessage || error.message || '资料生成失败。');
          return;
        }
        const finalTitle = fromFile ? (title || fileState.detected.suggestedTitle || result.title) : (title || result.title);
        const finalSubject = fromFile ? currentFileCourse() : result.subject;
        const finalDescription = fromFile
          ? composeFileDescription('local', finalSubject, result.questions.length, '')
          : result.description;
        const bank = addGeneratedBank({
          title: finalTitle,
          subject: finalSubject,
          description: finalDescription,
          questions: result.questions,
          kind: 'local',
          knowledgeAnalysis: fromFile && fileState?.knowledgeAnalysis ? fileState.knowledgeAnalysis : null,
        });
        navigate(`bank/${encodeURIComponent(bank.id)}`);
        if (fromFile) {
          const course = truncate(finalSubject, 24);
          if (result.warning) {
            toast(`已识别为「${course}」并生成 ${bank.questions.length} 道题（少于要求的 ${count} 道）`, 'info', 6500);
          } else {
            toast(`已识别为「${course}」并生成 ${bank.questions.length} 道题`, 'success');
          }
        } else if (result.warning) {
          toast(`已生成 ${bank.questions.length} 道题，少于要求的 ${count} 道`, 'info', 6000);
        } else {
          toast(`已生成 ${bank.questions.length} 道题的题库`, 'success');
        }
        return;
      }

      let prompt = '';
      let materialText = '';
      let fileName = '';
      let courseHint = '';
      if (fromFile) {
        if (!fileState) {
          showGenError('还没有添加课程文件', '点击文件区域选择课程文件，或把文件拖进来。系统会先识别课程，再生成题目。');
          return;
        }
        materialText = Extractor.condenseText(textWithoutImageMarkers(fileState.result.text), Extractor.AI_MATERIAL_MAX);
        fileName = fileState.file.name;
        courseHint = currentFileCourse();
      } else {
        prompt = topicPrompt.value.trim();
        if (!prompt) {
          showGenError('还没有输入题目或主题', '写下一道题、一个主题或一个知识点，AI 会围绕它生成题库。');
          topicPrompt.focus();
          return;
        }
      }

      const status = getAiStatus();
      if (!status.ready) {
        showGenError('AI 接口还没有配置好', status.text, { settingsLink: true });
        return;
      }

      ui.generating = true;
      generateBtn.disabled = true;
      clearToasts();
      const controller = new AbortController();
      ui.genAbort = controller;
      showGenerationOverlay();

      try {
        const result = await AI.generateQuestionsWithAI({
          prompt,
          material: materialText,
          fileName,
          courseHint,
          title: fromFile ? currentFileTitle() : title,
          count,
          types,
          typeCounts,
          difficulty,
          config: {
            provider: settings.provider,
            baseUrl: settings.baseUrl,
            model: settings.model,
            apiKey: settings.apiKey,
          },
          proxy: runtime.proxy,
          signal: controller.signal,
          onProgress: (progress) => updateGenerationProgress(progress.completed, progress.total),
        });
        removeGenerationOverlay();
        const finalSubject = fromFile
          ? courseWasEdited()
            ? currentFileCourse()
            : result.subject || currentFileCourse()
          : result.subject;
        const finalTitle = fromFile ? (title || fileState.detected.suggestedTitle || result.title) : result.title;
        const finalDescription = fromFile
          ? composeFileDescription('ai', finalSubject, result.questions.length, difficultyLabel())
          : result.description;
        const bank = addGeneratedBank({
          title: finalTitle,
          subject: finalSubject,
          description: finalDescription,
          questions: result.questions,
          kind: 'ai',
          knowledgeAnalysis: fromFile && fileState?.knowledgeAnalysis ? fileState.knowledgeAnalysis : null,
        });
        navigate(`bank/${encodeURIComponent(bank.id)}`);
        if (fromFile) {
          const course = truncate(finalSubject, 24);
          if (result.warning) {
            toast(`已识别为「${course}」并生成 ${bank.questions.length} 道题（少于要求的 ${count} 道）`, 'info', 6500);
          } else {
            toast(`已识别为「${course}」并生成 ${bank.questions.length} 道题`, 'success');
          }
        } else if (result.warning) {
          toast(`已生成 ${bank.questions.length} 道题（少于要求的 ${count} 道）`, 'info', 6500);
        } else {
          toast(`已生成 ${bank.questions.length} 道题的题库`, 'success');
        }
      } catch (error) {
        removeGenerationOverlay();
        if (error?.name === 'AbortError') {
          toast('已取消生成', 'info');
        } else {
          const message = AI.humanizeAiError(error);
          const settingsLink =
            [401, 403, 404].includes(error?.status) ||
            ['MISSING_BASE_URL', 'MISSING_MODEL', 'INVALID_BASE_URL', 'NETWORK_ERROR', 'PROXY_UNAVAILABLE'].includes(error?.code);
          showGenError('生成失败', message, { settingsLink });
        }
      } finally {
        ui.generating = false;
        ui.genAbort = null;
        if (generateBtn.isConnected) generateBtn.disabled = false;
      }
    });

    setMode('ai');
  }

  // ============================================================
  // 弹窗与确认
  // ============================================================
  function openModal(html) {
    const root = $('#modalRoot');
    if (!root) return;
    root.innerHTML = html;
    document.body.classList.add('modal-open');
    const modal = root.querySelector('.modal');
    if (modal) {
      if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
      requestAnimationFrame(() => {
        const target = modal.querySelector('[data-autofocus]') || modal;
        target.focus({ preventScroll: true });
      });
    }
  }

  function closeModal() {
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    ui.confirmAction = null;
  }

  function openConfirm({
    title,
    descHtml = '',
    confirmLabel = '确认',
    cancelLabel = '取消',
    tone = 'danger',
    iconName = 'alert',
    onConfirm,
  }) {
    ui.confirmAction = typeof onConfirm === 'function' ? onConfirm : null;
    openModal(`
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" tabindex="-1">
          <div class="confirm-icon ${tone === 'danger' ? '' : 'warn'}">${icon(iconName)}</div>
          <h2 class="modal-title" id="confirmTitle">${esc(title)}</h2>
          <div class="modal-desc">${descHtml}</div>
          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" data-action="close-modal">${esc(cancelLabel)}</button>
            <button class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}" type="button" data-action="confirm-accept">${esc(confirmLabel)}</button>
          </div>
        </div>
      </div>
    `);
  }

  // ============================================================
  // 备份
  // ============================================================
  function exportBackup() {
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}`;
    const payload = {
      app: '题炼',
      version: APP_VERSION,
      exportedAt: now.toISOString(),
      banks: state.banks,
      attempts: state.attempts,
      courseMaps: state.courseMaps || [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `题炼备份-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('备份文件已导出（不包含 API Key）', 'success');
  }

  function importBackupFromData(raw) {
    let clean;
    try {
      clean = sanitizeData(raw);
    } catch (error) {
      toast(`无法导入：${error.message}`, 'error', 6000);
      return;
    }
    if (!clean.banks.length && !clean.attempts.length && !clean.courseMaps.length) {
      toast('这个备份里没有题库、答题记录或课程知识地图。', 'info');
      return;
    }
    const mapCount = clean.courseMaps.length;
    openConfirm({
      title: '导入备份',
      descHtml: `
        <p>将用备份中的 <strong>${clean.banks.length}</strong> 个题库、<strong>${clean.attempts.length}</strong> 次答题记录${mapCount ? `、<strong>${mapCount}</strong> 份课程知识地图` : ''}替换当前内容。</p>
        <p>AI 接口设置不会被修改，但当前题库和成绩会被覆盖。此操作无法撤销。</p>
      `,
      confirmLabel: '覆盖并导入',
      tone: 'primary',
      iconName: 'upload',
      onConfirm: () => {
        state = clean;
        ui.courseMapId = clean.courseMaps[0]?.id || '';
        persistState();
        updateChrome();
        navigate('home');
        toast(
          `已导入 ${clean.banks.length} 个题库、${clean.attempts.length} 次练习记录${mapCount ? `、${mapCount} 份课程知识地图` : ''}`,
          'success',
          4500,
        );
      },
    });
  }

  async function importBackupFile(file) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast('备份文件太大（超过 12 MB），请确认文件是否正确。', 'error', 5000);
      return;
    }
    let raw;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      toast('导入失败：文件不是有效的 JSON 备份。', 'error', 5000);
      return;
    }
    importBackupFromData(raw);
  }

  // ============================================================
  // AI 设置
  // ============================================================
  function modeNoteHtml() {
    if (runtime.proxy) {
      return `
        <div class="mode-note">
          ${icon('shield')}
          <div>本地服务已连接。AI 请求会由本机服务转发，避开浏览器跨域限制；API Key 只会随请求发送给你填写的模型服务。</div>
        </div>
      `;
    }
    if (runtime.fileMode) {
      return `
        <div class="mode-note is-file">
          ${icon('wifi-off')}
          <div>当前直接打开了 index.html，属于文件直连模式。浏览器可能拦截跨域请求；如果测试连接失败，请关闭本页，双击「启动题炼.bat」后再使用 AI 出题。</div>
        </div>
      `;
    }
    return `
      <div class="mode-note is-file">
        ${icon('wifi-off')}
        <div>当前页面没有连接题炼本地服务（GitHub Pages 等静态版属于这种情况，或本地服务未运行）。AI 请求会从浏览器直接发出；若服务商不允许跨域，请改用题炼本地完整版。</div>
      </div>
    `;
  }

  function privacyItem(iconName, text) {
    return `<div class="privacy-item">${icon(iconName)}<div>${text}</div></div>`;
  }

  function renderSettingsPage() {
    const provider = providerConfig(settings.provider);
    const head = renderPageHead({
      eyebrow: `${icon('settings')} 设置`,
      title: '把 AI 接进来，把数据留在这里。',
      desc: '配置一个 OpenAI 兼容的模型接口。题库、错题和成绩始终保存在当前浏览器，不会上传到题炼的服务器。',
    });

    const providerOptions = Object.entries(PROVIDERS)
      .map(
        ([key, item]) =>
          `<option value="${esc(key)}" ${key === settings.provider ? 'selected' : ''}>${esc(item.label)}</option>`,
      )
      .join('');

    const aiCard = `
      <section class="settings-card">
        <div class="settings-card-head">
          <span class="settings-icon">${icon('key')}</span>
          <h2 class="settings-card-title">AI 接口</h2>
        </div>
        <p class="settings-card-desc">题炼不内置任何密钥，也不代管你的账号。填写自己的接口后，就可以围绕一道题或一个主题生成题库。</p>
        ${modeNoteHtml()}
        <form class="settings-form" id="settingsForm" novalidate>
          <div class="field">
            <label class="field-label" for="providerSelect">服务商</label>
            <select class="field-select" id="providerSelect" name="provider">${providerOptions}</select>
            <p class="field-hint" id="providerMetaHint">切换服务商会自动填入默认 Base URL 和模型，你仍然可以手动修改。</p>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="field-label" for="baseUrlInput">Base URL</label>
              <input class="field-input" id="baseUrlInput" name="baseUrl" type="url" value="${esc(settings.baseUrl)}" placeholder="https://api.deepseek.com/v1" autocomplete="off" spellcheck="false">
              <p class="field-hint">填写到 /v1 即可，也可以直接填写完整的 /chat/completions 地址。</p>
            </div>
            <div class="field">
              <label class="field-label" for="modelInput">模型</label>
              <input class="field-input" id="modelInput" name="model" type="text" value="${esc(settings.model)}" placeholder="例如 deepseek-chat" autocomplete="off" spellcheck="false">
              <p class="field-hint">以服务商控制台当前可用的模型名为准。</p>
            </div>
          </div>
          <div class="field">
            <label class="field-label" for="visionModelInput">图片识别模型 <small>可选；留空则沿用上面的模型</small></label>
            <input class="field-input" id="visionModelInput" name="visionModel" type="text" value="${esc(settings.visionModel || '')}" placeholder="例如 gpt-4o、qwen-vl-max、Qwen2.5-VL" autocomplete="off" spellcheck="false">
            <p class="field-hint">「图片试卷」会把页面图片发送给这个模型。主模型如果本身支持视觉，可以留空；普通文本模型不能识别图片。</p>
          </div>
          <div class="field">
            <label class="field-label" for="apiKeyInput">API Key <small id="apiKeyRequirement">${provider.needsKey ? '必填' : '可留空'}</small></label>
            <div class="input-with-action">
              <input class="field-input" id="apiKeyInput" name="apiKey" type="password" value="${esc(settings.apiKey)}" placeholder="${provider.needsKey ? '粘贴你的 API Key' : '此服务可以留空'}" autocomplete="off" spellcheck="false">
              <button class="input-action" type="button" id="toggleKeyBtn" aria-label="显示 API Key">${icon('eye')}</button>
            </div>
            <p class="field-hint" id="providerKeyHint">${providerKeyHintHtml(settings.provider)}</p>
          </div>
          <div class="test-result" id="testResult" role="status"></div>
          <div class="settings-actions">
            <span class="field-hint">密钥只保存在当前浏览器，不会写入导出的备份文件。</span>
            <button class="btn btn-ghost" type="button" id="testAiBtn">${icon('zap')}测试连接</button>
            <button class="btn btn-primary" type="submit">${icon('save')}保存设置</button>
          </div>
        </form>
      </section>
    `;

    const dataCard = `
      <section class="settings-card">
        <div class="settings-card-head">
          <span class="settings-icon gold">${icon('upload')}</span>
          <h2 class="settings-card-title">数据与备份</h2>
        </div>
        <p class="settings-card-desc">所有题库与答题记录都保存在当前浏览器的 localStorage 中，并按网址和端口隔离。清理浏览器数据、更换浏览器或端口，都可能让题库消失。</p>
        <div class="data-actions">
          <button class="data-action" type="button" data-action="export-data">
            <strong>${icon('download')}导出备份</strong>
            <small>把题库和答题记录保存为 JSON 文件，方便留档或换设备。</small>
          </button>
          <button class="data-action" type="button" data-action="trigger-import">
            <strong>${icon('upload')}导入备份</strong>
            <small>用备份文件替换当前内容；AI 设置不会被修改。</small>
          </button>
        </div>
        <input class="hidden" id="importFile" type="file" accept=".json,application/json">
        <div class="mode-note">
          ${icon('info')}
          <div>备份包含题库、答题记录和错题状态，不包含 API Key，也不包含 AI 接口设置。</div>
        </div>
      </section>
    `;

    const dangerCard = `
      <section class="settings-card danger-zone">
        <div class="settings-card-head">
          <span class="settings-icon">${icon('trash')}</span>
          <h2 class="settings-card-title">清空数据</h2>
        </div>
        <p class="settings-card-desc">只清理学习记录，题库仍会保留；如果连题库也要删除，请到「我的题库」中逐个删除。</p>
        <div class="danger-row">
          <div>
            <strong>清空所有答题记录</strong>
            <small>会删除练习次数、正确率、错题本状态和趋势数据。</small>
          </div>
          <button class="btn btn-danger-ghost btn-sm" type="button" data-action="reset-stats">清空记录</button>
        </div>
      </section>
    `;

    const privacyCard = `
      <section class="settings-card privacy-card">
        <div class="settings-card-head">
          <span class="settings-icon">${icon('shield')}</span>
          <h2 class="settings-card-title">你的数据，留在你这里</h2>
        </div>
        <p class="settings-card-desc">题炼没有账号系统，也没有云端同步。它只是一个运行在浏览器里的本地工具。</p>
        <div class="privacy-list">
          ${privacyItem('library', '题库、答题记录与错题本保存在当前浏览器中。')}
          ${privacyItem('sparkles', '使用 AI 出题时，输入内容和提示词会发送给你配置的模型服务，由该服务按它的隐私政策处理。')}
          ${privacyItem('key', 'API Key 只保存在这个浏览器里，也不会出现在导出的备份文件中。')}
          ${privacyItem('download', '换电脑、换浏览器或清理站点数据前，请先导出备份。')}
        </div>
      </section>
    `;

    const modelCard = `
      <section class="side-card">
        <div class="side-card-title">${icon('sparkles')} 怎么选模型</div>
        <div class="side-tip"><span>${icon('zap')}</span><div><strong>想要开箱即用：</strong>DeepSeek、通义千问等中文模型对命题指令的遵循度通常更好。</div></div>
        <div class="side-tip"><span>${icon('shield')}</span><div><strong>想完全本地化：</strong>使用 Ollama 预设，需要本机已经安装并运行对应模型。</div></div>
        <div class="side-tip"><span>${icon('target')}</span><div><strong>遇到格式错误：</strong>优先换一个指令遵循能力更强的模型，或减少一次生成的题目数量。</div></div>
      </section>
    `;

    return `
      ${head}
      <div class="settings-layout">
        <div>
          ${aiCard}
          ${dataCard}
          ${dangerCard}
        </div>
        <div class="side-stack">
          ${privacyCard}
          ${modelCard}
        </div>
      </div>
    `;
  }

  function showSettingsResult(type, html) {
    const box = $('#testResult');
    if (!box) return;
    const iconName = type === 'success' ? 'circle-check' : type === 'error' ? 'alert' : type === 'loading' ? 'timer' : 'info';
    box.className = `test-result show ${type}`;
    box.innerHTML = `${icon(iconName)}<div>${html}</div>`;
  }

  function clearSettingsResult() {
    const box = $('#testResult');
    if (!box) return;
    box.className = 'test-result';
    box.innerHTML = '';
  }

  function validateSettingsForm() {
    const providerKey = $('#providerSelect')?.value || settings.provider;
    const provider = providerConfig(providerKey);
    const baseUrl = ($('#baseUrlInput')?.value || '').trim();
    const model = ($('#modelInput')?.value || '').trim();
    const visionModel = ($('#visionModelInput')?.value || '').trim();
    const apiKey = ($('#apiKeyInput')?.value || '').trim();
    if (!baseUrl) {
      return { ok: false, message: '请填写 Base URL。', focus: $('#baseUrlInput') };
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      return { ok: false, message: 'Base URL 需要以 http:// 或 https:// 开头。', focus: $('#baseUrlInput') };
    }
    if (!model) {
      return { ok: false, message: '请填写要使用的模型名称。', focus: $('#modelInput') };
    }
    if (provider.needsKey && !apiKey) {
      return { ok: false, message: `${provider.label} 需要 API Key，请粘贴你的密钥。`, focus: $('#apiKeyInput') };
    }
    return { ok: true, config: { provider: providerKey, baseUrl, model, visionModel, apiKey } };
  }

  function attachSettingsPage() {
    const form = $('#settingsForm');
    if (!form) return;
    const providerSelect = $('#providerSelect');
    const baseUrlInput = $('#baseUrlInput');
    const modelInput = $('#modelInput');
    const apiKeyInput = $('#apiKeyInput');
    const apiKeyRequirement = $('#apiKeyRequirement');
    const providerHint = $('#providerMetaHint');
    const providerKeyHint = $('#providerKeyHint');
    const toggleKeyBtn = $('#toggleKeyBtn');
    const testBtn = $('#testAiBtn');
    const importFile = $('#importFile');

    const syncProviderUi = (resetFields = true) => {
      const key = providerSelect.value;
      const provider = providerConfig(key);
      if (resetFields) {
        if (key === 'custom') {
          baseUrlInput.value = '';
          modelInput.value = '';
        } else {
          baseUrlInput.value = provider.baseUrl;
          modelInput.value = provider.model;
        }
      }
      apiKeyRequirement.textContent = provider.needsKey ? '必填' : '可留空';
      apiKeyInput.placeholder = provider.needsKey ? '粘贴你的 API Key' : '此服务可以留空';
      providerKeyHint.innerHTML = providerKeyHintHtml(key);
      providerHint.textContent =
        key === 'custom'
          ? '请填写兼容 OpenAI Chat Completions 的 Base URL 和模型名；地址可以写到 /chat/completions。'
          : `${provider.label} 的默认地址已填好，你仍然可以手动修改。`;
      clearSettingsResult();
    };

    providerSelect.addEventListener('change', () => syncProviderUi(true));

    toggleKeyBtn.addEventListener('click', () => {
      const showing = apiKeyInput.type === 'text';
      apiKeyInput.type = showing ? 'password' : 'text';
      toggleKeyBtn.innerHTML = icon(showing ? 'eye' : 'eye-off');
      toggleKeyBtn.setAttribute('aria-label', showing ? '显示 API Key' : '隐藏 API Key');
    });

    form.addEventListener('input', () => clearSettingsResult());

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const parsed = validateSettingsForm();
      if (!parsed.ok) {
        showSettingsResult('error', esc(parsed.message));
        parsed.focus?.focus();
        return;
      }
      const previous = settings;
      settings = { ...settings, ...parsed.config };
      if (!persistSettings()) {
        settings = previous;
        showSettingsResult('error', '保存失败：浏览器本地存储不可用。');
        return;
      }
      showSettingsResult('success', '设置已保存。现在可以到「新建题库」里使用 AI 出题了。');
      toast('AI 设置已保存', 'success');
    });

    testBtn.addEventListener('click', async () => {
      const parsed = validateSettingsForm();
      if (!parsed.ok) {
        showSettingsResult('error', esc(parsed.message));
        parsed.focus?.focus();
        return;
      }
      const original = testBtn.innerHTML;
      testBtn.disabled = true;
      testBtn.innerHTML = `${icon('timer')}正在测试…`;
      showSettingsResult('loading', '正在连接模型服务，请稍候…');
      try {
        const result = await AI.testConnection({ config: parsed.config, proxy: runtime.proxy });
        showSettingsResult(
          'success',
          `连接成功。模型返回：「${esc(truncate(result.content, 60))}」<br>记得点击「保存设置」让它生效。`,
        );
      } catch (error) {
        showSettingsResult('error', esc(AI.humanizeAiError(error)));
      } finally {
        testBtn.disabled = false;
        testBtn.innerHTML = original;
      }
    });

    if (importFile) {
      importFile.addEventListener('change', async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        await importBackupFile(file);
      });
    }
  }

  function openResetStatsConfirm() {
    if (!state.attempts.length) {
      toast('还没有答题记录可以清空。', 'info');
      return;
    }
    openConfirm({
      title: '清空所有答题记录？',
      descHtml: '<p>这会删除全部练习次数、正确率、错题本状态和趋势数据，题库本身会保留。</p><p>删除后无法恢复；如果还想保留历史，可以先导出备份。</p>',
      confirmLabel: '清空记录',
      tone: 'danger',
      iconName: 'trash',
      onConfirm: () => {
        state.attempts = [];
        for (const bank of state.banks) delete bank.weakAnalysis;
        persistState();
        updateChrome();
        renderRoute({ keepScroll: true });
        toast('答题记录已清空', 'success');
      },
    });
  }

  // ============================================================
  // 数据统计
  // ============================================================
  function trendChartSvg(daily) {
    const total = daily.reduce((sum, day) => sum + day.total, 0);
    if (!total) {
      return '<div class="chart-empty">最近 7 天还没有练习记录。完成一次测验后，这里会出现趋势。</div>';
    }
    const width = 660;
    const height = 244;
    const left = 42;
    const right = 14;
    const top = 22;
    const bottom = 48;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const maxCount = Math.max(1, ...daily.map((day) => day.total));
    const step = plotWidth / daily.length;
    const barWidth = Math.min(24, step * 0.34);
    const parts = [];

    for (const ratio of [0, 0.5, 1]) {
      const y = top + plotHeight * (1 - ratio);
      parts.push(`<line class="trend-grid-line" x1="${left}" y1="${y.toFixed(1)}" x2="${width - right}" y2="${y.toFixed(1)}"/>`);
      parts.push(`<text class="trend-axis-text" x="${left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end">${Math.round(ratio * 100)}%</text>`);
    }

    const points = [];
    daily.forEach((day, index) => {
      const centerX = left + step * (index + 0.5);
      const barHeight = day.total ? (day.total / maxCount) * plotHeight : 0;
      const barY = top + plotHeight - barHeight;
      if (day.total) {
        parts.push(
          `<rect class="trend-bar${index === daily.length - 1 ? ' today' : ''}" x="${(centerX - barWidth / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(2, barHeight).toFixed(1)}" rx="6"><title>${day.label}：答 ${day.total} 题，正确率 ${day.accuracy === null ? '—' : formatPercent(day.accuracy)}</title></rect>`,
        );
        parts.push(
          `<text class="trend-axis-text" x="${centerX.toFixed(1)}" y="${Math.max(top + 9, barY - 6).toFixed(1)}" text-anchor="middle">${day.total}</text>`,
        );
      }
      parts.push(`<text class="trend-axis-text" x="${centerX.toFixed(1)}" y="${(height - 26).toFixed(1)}" text-anchor="middle">${day.label}</text>`);
      parts.push(`<text class="trend-axis-text" x="${centerX.toFixed(1)}" y="${(height - 10).toFixed(1)}" text-anchor="middle" opacity=".72">${day.dateLabel}</text>`);
      if (day.accuracy !== null) {
        points.push({
          index,
          x: centerX,
          y: top + (1 - day.accuracy) * plotHeight,
          day,
        });
      }
    });

    let linePath = '';
    let previousIndex = -2;
    for (const point of points) {
      const command = point.index === previousIndex + 1 ? 'L' : 'M';
      linePath += `${command}${point.x.toFixed(1)},${point.y.toFixed(1)} `;
      previousIndex = point.index;
    }
    if (linePath) parts.push(`<path class="trend-line" d="${linePath.trim()}"/>`);
    for (const point of points) {
      parts.push(
        `<circle class="trend-dot" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="4"><title>${point.day.label}正确率：${formatPercent(point.day.accuracy)}</title></circle>`,
      );
    }

    return `
      <div class="trend-wrap">
        <svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="近 7 天答题量与正确率趋势">
          ${parts.join('')}
        </svg>
      </div>
    `;
  }

  function typeBarsHtml(typeStats) {
    return TYPE_ORDER.map((type) => {
      const stat = typeStats[type];
      const accuracy = stat.total ? stat.correct / stat.total : null;
      const width = accuracy === null ? 0 : Math.round(accuracy * 100);
      const meta = TYPE_META[type];
      return `
        <div class="type-bar-row">
          <div class="type-bar-head">
            <span class="type-bar-name">${questionTypeBadge(type)}</span>
            <span class="type-bar-value">${formatPercent(accuracy)}<small>${stat.total ? `${stat.total} 题次` : '暂无记录'}</small></span>
          </div>
          <div class="type-bar-track"><div class="type-bar-fill ${meta.barClass}" style="width:${width}%"></div></div>
        </div>
      `;
    }).join('');
  }

  function renderStatsPage() {
    const stats = getGlobalStats();
    const calendarCard = practiceCalendarCardHtml();
    const head = renderPageHead({
      eyebrow: `${icon('chart')} 数据统计`,
      title: '数据统计',
      desc: '用数据找到最值得花时间的那道题。正确率、错误率、练习日历与连续天数都来自你的真实作答。',
    });

    if (!stats.attempts) {
      const action = state.banks.length
        ? `<a class="btn btn-primary" href="#/banks">${icon('play')}去题库开始练习</a>`
        : `<a class="btn btn-primary" href="#/new">${icon('plus')}新建题库</a>`;
      return `${head}${calendarCard}${emptyStateHtml({
        iconName: 'chart',
        title: '还没有学习数据',
        text: '完成一次测验后，这里会生成你的专属学习报告：错误率趋势、题型表现和最需要巩固的题目。',
        action,
      })}`;
    }

    const duration = durationParts(stats.durationSec);
    const statCards = `
      <div class="stat-grid">
        ${statCardHtml({
          label: '累计答题',
          value: stats.total,
          unit: '题',
          note: `${stats.attempts} 次练习`,
          iconName: 'circle-check',
          tone: 'accent',
        })}
        ${statCardHtml({
          label: '综合正确率',
          value: formatPercent(stats.accuracy),
          note: `错误率 ${formatPercent(stats.errorRate)}`,
          iconName: 'target',
          tone: 'gold',
        })}
        ${statCardHtml({
          label: '累计学习',
          value: duration.value,
          unit: duration.unit,
          note: '按答题计时累计',
          iconName: 'clock',
        })}
        ${statCardHtml({
          label: '已练题目',
          value: stats.practicedQuestions,
          unit: '道',
          note: `覆盖 ${stats.practicedBanks} 个题库`,
          iconName: 'layers',
          tone: 'red',
        })}
      </div>
    `;

    const daily = getDailyStats(7);
    const typeBars = typeBarsHtml(getTypeStats());
    const trendCard = `
      <div class="chart-card">
        <div class="chart-head">
          <div>
            <div class="chart-title">近 7 天学习趋势</div>
            <div class="chart-sub">柱状是答题量，折线是正确率；今天也包含在内。</div>
          </div>
          <div class="chart-legend">
            <span class="legend-item"><i class="legend-swatch"></i>答题数</span>
            <span class="legend-item"><i class="legend-swatch line"></i>正确率</span>
          </div>
        </div>
        ${trendChartSvg(daily)}
      </div>
    `;

    const typeCard = `
      <div class="chart-card">
        <div class="chart-head">
          <div>
            <div class="chart-title">题型正确率</div>
            <div class="chart-sub">看看自己在哪种题型上最容易丢分。</div>
          </div>
        </div>
        <div class="type-bars">${typeBars}</div>
        <div class="stats-note">未作答的题目也会计入错误率，因此它不会“美化”你的成绩。</div>
      </div>
    `;

    const bankPerformance = state.banks
      .map((bank) => ({ bank, stats: getBankStats(bank.id) }))
      .filter((item) => item.stats.attempts > 0)
      .sort((a, b) => b.stats.errorRate - a.stats.errorRate || b.stats.attempts - a.stats.attempts);

    const rows = bankPerformance
      .map(({ bank, stats: bankStats }) => {
        const tone = bankStats.errorRate > 0.4 ? 'bad' : bankStats.errorRate < 0.2 ? 'good' : '';
        return `
          <tr>
            <td><a class="perf-bank" href="#/bank/${encodeURIComponent(bank.id)}">${esc(bank.title)}</a></td>
            <td>${bankStats.attempts}</td>
            <td>${bankStats.total} / ${bankStats.correct}</td>
            <td>${formatPercent(bankStats.accuracy)}</td>
            <td><span class="perf-rate ${tone}">${formatPercent(bankStats.errorRate)}</span></td>
            <td><a class="perf-link" href="#/bank/${encodeURIComponent(bank.id)}">去巩固</a></td>
          </tr>
        `;
      })
      .join('');

    const performanceCard = `
      <div class="chart-card stats-wide-card">
        <div class="chart-head">
          <div>
            <div class="chart-title">题库表现</div>
            <div class="chart-sub">按错误率从高到低排列；优先处理排在前面的题库。</div>
          </div>
        </div>
        ${
          rows
            ? `<div class="perf-table-wrap"><table class="perf-table">
                <thead><tr><th>题库</th><th>练习次数</th><th>答题 / 答对</th><th>正确率</th><th>错误率</th><th>操作</th></tr></thead>
                <tbody>${rows}</tbody>
              </table></div>`
            : '<p class="field-hint">目前还没有可以按题库汇总的记录。</p>'
        }
      </div>
    `;

    const weakCard = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon('target')}最需要巩固</div>
            <div class="panel-sub">按错误率排序，点击进入对应题库。</div>
          </div>
          <a class="section-link" href="#/wrong">错题本 ${icon('arrow-right')}</a>
        </div>
        ${weakListHtml(getWeakQuestionItems(5))}
      </div>
    `;

    const recentCard = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon('clock')}最近练习</div>
            <div class="panel-sub">最近 8 次练习的成绩。</div>
          </div>
        </div>
        ${recentAttemptsHtml(getRecentAttempts(8))}
      </div>
    `;

    return `
      ${head}
      ${statCards}
      ${calendarCard}
      <div class="chart-grid">
        ${trendCard}
        ${typeCard}
      </div>
      ${performanceCard}
      <div class="dash-grid">
        ${weakCard}
        ${recentCard}
      </div>
    `;
  }

  // ============================================================
  // 测验配置、重命名、删除
  // ============================================================
  function openQuizConfig(bankId, options = {}) {
    const bank = findBank(bankId);
    if (!bank) {
      toast('题库不存在，可能已经被删除。', 'error');
      return;
    }
    const total = bank.questions.length;
    if (!total) {
      toast('这个题库里还没有题目。', 'info');
      return;
    }
    const wrongIds = getWrongIds(bank.id);
    let initialSource = options.source || 'all';
    if (initialSource === 'wrong' && !wrongIds.length) {
      toast('这个题库目前没有错题，先做一次练习吧。', 'info');
      initialSource = 'all';
    }
    if (initialSource === 'random' && total < 2) initialSource = 'all';
    const randomDefault = clamp(10, 1, total);
    const allChecked = initialSource === 'all';
    const randomChecked = initialSource === 'random';
    const wrongChecked = initialSource === 'wrong';

    const randomOption =
      total > 1
        ? `
          <label class="radio-card">
            <input type="radio" name="range" value="random" ${randomChecked ? 'checked' : ''}>
            <span class="radio-mark"></span>
            <span class="radio-copy">
              <strong>随机抽题</strong>
              <small>从全部题目中随机抽取</small>
              <span class="radio-inline-input">抽 <input type="number" name="randomCount" min="1" max="${total}" value="${randomDefault}" inputmode="numeric" aria-label="随机抽题数量"> 题</span>
            </span>
          </label>
        `
        : '';
    const wrongOption = wrongIds.length
      ? `
        <label class="radio-card">
          <input type="radio" name="range" value="wrong" ${wrongChecked ? 'checked' : ''}>
          <span class="radio-mark"></span>
          <span class="radio-copy">
            <strong>只练错题</strong>
            <small>最近一次作答仍错误的 ${wrongIds.length} 道题</small>
          </span>
        </label>
      `
      : '';

    openModal(`
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal modal-lg" role="dialog" aria-modal="true" aria-labelledby="quizConfigTitle" tabindex="-1">
          <div class="modal-head">
            <div>
              <div class="modal-kicker">开始测验</div>
              <h2 class="modal-title" id="quizConfigTitle">准备开始</h2>
              <p class="modal-desc">选择本次要练的题目范围，再决定答题方式。</p>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x')}</button>
          </div>
          <form id="quizConfigForm" class="modal-body">
            <div class="modal-bank-name">${icon('library')}<span>${esc(bank.title)}</span></div>
            <div class="quiz-options-title">练习范围</div>
            <div class="radio-group">
              <label class="radio-card">
                <input type="radio" name="range" value="all" ${allChecked ? 'checked' : ''}>
                <span class="radio-mark"></span>
                <span class="radio-copy">
                  <strong>全部题目</strong>
                  <small>共 ${total} 题，完整过一遍</small>
                </span>
              </label>
              ${randomOption}
              ${wrongOption}
            </div>
            <div class="quiz-options-title">答题模式</div>
            <div class="radio-group two-col">
              <label class="radio-card">
                <input type="radio" name="mode" value="practice" checked>
                <span class="radio-mark"></span>
                <span class="radio-copy">
                  <strong>练习模式</strong>
                  <small>每题提交后立即显示答案与解析，适合边做边学。</small>
                </span>
              </label>
              <label class="radio-card">
                <input type="radio" name="mode" value="exam">
                <span class="radio-mark"></span>
                <span class="radio-copy">
                  <strong>考试模式</strong>
                  <small>全部答完后统一交卷，可自由跳题，适合模拟测试。</small>
                </span>
              </label>
            </div>
            <label class="switch-row">
              <span class="switch-copy">
                <strong>打乱题目顺序</strong>
                <small>每次练习换一个顺序，减少靠位置记忆。</small>
              </span>
              <span class="switch">
                <input type="checkbox" name="shuffle" checked>
                <span class="switch-track"></span>
              </span>
            </label>
            <div class="modal-actions">
              <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
              <button class="btn btn-primary" type="submit">开始答题 ${icon('arrow-right')}</button>
            </div>
          </form>
        </div>
      </div>
    `);

    const form = $('#quizConfigForm');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const range = String(data.get('range') || 'all');
      const allIds = bank.questions.map((question) => question.id);
      let ids = [];
      if (range === 'random') {
        const count = Number(data.get('randomCount'));
        if (!Number.isInteger(count) || count < 1 || count > total) {
          toast(`请输入 1 到 ${total} 之间的整数。`, 'error');
          const input = form.querySelector('input[name="randomCount"]');
          input?.focus();
          input?.select?.();
          return;
        }
        ids = shuffleList(allIds).slice(0, count);
      } else if (range === 'wrong') {
        ids = wrongIds.slice();
      } else {
        ids = allIds;
      }
      if (!ids.length) {
        toast('没有可练习的题目。', 'info');
        return;
      }
      const mode = data.get('mode') === 'exam' ? 'exam' : 'practice';
      const shuffle = data.get('shuffle') === 'on';
      if (shuffle) ids = shuffleList(ids);
      closeModal();
      startQuiz({
        bankId: bank.id,
        questionIds: ids,
        mode,
        config: { source: range, mode, shuffle },
      });
    });
  }

  function openRenameBank(bankId) {
    const bank = findBank(bankId);
    if (!bank) return;
    openModal(`
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="renameBankTitle" tabindex="-1">
          <div class="modal-head">
            <div>
              <div class="modal-kicker">编辑</div>
              <h2 class="modal-title" id="renameBankTitle">重命名题库</h2>
              <p class="modal-desc">换一个更容易记住的名字。</p>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x')}</button>
          </div>
          <form id="renameBankForm" class="modal-body">
            <div class="field">
              <label class="field-label" for="renameBankInput">题库名称</label>
              <input class="field-input" id="renameBankInput" name="title" type="text" maxlength="80" value="${esc(bank.title)}" data-autofocus autocomplete="off" required>
            </div>
            <div class="modal-actions">
              <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
              <button class="btn btn-primary" type="submit">${icon('save')}保存</button>
            </div>
          </form>
        </div>
      </div>
    `);
    const input = $('#renameBankInput');
    if (input) {
      input.focus();
      input.select();
    }
    const form = $('#renameBankForm');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = input?.value.trim() || '';
      if (!title) {
        toast('题库名称不能为空。', 'error');
        input?.focus();
        return;
      }
      bank.title = truncate(title, 80);
      bank.updatedAt = new Date().toISOString();
      persistState();
      closeModal();
      renderRoute({ keepScroll: true });
      toast('已重命名题库', 'success');
    });
  }

  function openDeleteBank(bankId) {
    const bank = findBank(bankId);
    if (!bank) return;
    const recordCount = state.attempts.filter((attempt) => attempt.bankId === bankId).length;
    openConfirm({
      title: '删除这个题库？',
      descHtml: `<p>将删除「<strong>${esc(bank.title)}</strong>」、它的 ${bank.questions.length} 道题${recordCount ? `，以及 ${recordCount} 条答题记录` : ''}。</p><p>删除后无法恢复。如果还想保留这些内容，可以先导出备份。</p>`,
      confirmLabel: '删除题库',
      tone: 'danger',
      iconName: 'trash',
      onConfirm: () => {
        state.banks = state.banks.filter((item) => item.id !== bankId);
        state.attempts = state.attempts.filter((attempt) => attempt.bankId !== bankId);
        persistState();
        updateChrome();
        navigate('banks');
        toast('题库已删除', 'success');
      },
    });
  }

  // ============================================================
  // 答题引擎
  // ============================================================
  function getQuizQuestions() {
    const quiz = ui.quiz;
    if (!quiz) return [];
    const bank = findBank(quiz.bankId);
    if (!bank) return [];
    return quiz.questionIds.map((id) => findQuestion(bank, id)).filter(Boolean);
  }

  function getCurrentQuizQuestion() {
    const quiz = ui.quiz;
    if (!quiz) return null;
    const questions = getQuizQuestions();
    return questions[quiz.index] || null;
  }

  function teardownQuiz() {
    if (ui.quiz?.timerId) clearInterval(ui.quiz.timerId);
    const root = $('#quizRoot');
    if (root) root.innerHTML = '';
    ui.quiz = null;
    document.body.classList.remove('quiz-open');
  }

  function startQuiz({ bankId, questionIds, mode = 'practice', config = {} }) {
    const bank = findBank(bankId);
    if (!bank) {
      toast('题库不存在。', 'error');
      return;
    }
    const available = new Set(bank.questions.map((question) => question.id));
    const ids = [...new Set(questionIds || [])].filter((id) => available.has(id));
    if (!ids.length) {
      toast('没有可练习的题目。', 'info');
      return;
    }
    closeModal();
    teardownQuiz();
    clearToasts();
    ui.quiz = {
      bankId,
      questionIds: ids,
      mode: mode === 'exam' ? 'exam' : 'practice',
      index: 0,
      drafts: {},
      results: {},
      startedAt: Date.now(),
      timerId: null,
      finished: false,
      summary: null,
      config: config || {},
    };
    document.body.classList.add('quiz-open');
    ui.quiz.timerId = setInterval(tickQuizTimer, 1000);
    renderQuiz();
  }

  function tickQuizTimer() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    const node = $('#quizTimerValue');
    if (node) node.textContent = formatClock((Date.now() - quiz.startedAt) / 1000);
  }

  function quizOptionsHtml(question, draft, result) {
    const options = getDisplayOptions(question);
    const isMulti = question.type === 'multi';
    const correctIndexes = new Set(
      isMulti
        ? Array.isArray(question.answer)
          ? question.answer
          : []
        : [getCorrectIndex(question)].filter((index) => index >= 0),
    );
    const submittedIndexes = new Set();
    if (result) {
      if (question.type === 'judge') {
        const index = result.given === true ? 0 : result.given === false ? 1 : -1;
        if (index >= 0) submittedIndexes.add(index);
      } else if (question.type === 'single') {
        const index = Number(result.given);
        if (Number.isInteger(index) && index >= 0 && index < options.length) submittedIndexes.add(index);
      } else if (isMulti && Array.isArray(result.given)) {
        for (const value of result.given) {
          const index = Number(value);
          if (Number.isInteger(index) && index >= 0 && index < options.length) submittedIndexes.add(index);
        }
      }
    }

    return options
      .map((text, index) => {
        const value = question.type === 'judge' ? index === 0 : index;
        const draftSelected = isMulti
          ? Array.isArray(draft) && draft.some((item) => Number(item) === index)
          : question.type === 'judge'
            ? draft === value
            : draft === index;
        const classes = ['option'];
        if (result) {
          if (correctIndexes.has(index)) classes.push('is-correct');
          else if (submittedIndexes.has(index)) classes.push('is-wrong');
          else classes.push('is-dimmed');
        } else if (draftSelected) classes.push('is-selected');
        const pressed = result ? submittedIndexes.has(index) : draftSelected;
        return `
          <button class="${classes.join(' ')}" type="button" data-action="select-option" data-value="${question.type === 'judge' ? String(value) : index}" ${result ? 'disabled' : ''} aria-pressed="${pressed}">
            <span class="option-key">${optionLetter(index)}</span>
            <span class="option-text">${richText(text, question)}</span>
          </button>
        `;
      })
      .join('');
  }

  function quizFeedbackHtml(question, result) {
    if (!result) return '';
    if (question.type === 'essay') {
      const score = scoreEssayAnswer(question, result.given);
      const full = result.isCorrect;
      const label = full ? '回答正确' : score.earned > 0 ? '部分得分' : '回答错误';
      return `
        <div class="answer-feedback ${full ? 'is-correct' : 'is-wrong'} ${!full && score.earned > 0 ? 'is-partial' : ''}" role="status">
          <span class="feedback-icon">${icon(full ? 'circle-check' : 'circle-x')}</span>
          <div class="feedback-copy">
            <div class="feedback-title">${label} · ${score.earned} / ${score.maxScore} 分</div>
            <div class="feedback-answer">
              参考答案：<strong>${richText(correctAnswerDisplay(question), question)}</strong><br>
              你的作答：<strong>${richText(givenAnswerDisplay(question, result.given), question)}</strong>
            </div>
            ${essayRubricHtml(question, result.given, true)}
            <div class="feedback-explain"><strong>解析：</strong>${richText(question.explanation || '暂无解析。', question)}</div>
          </div>
        </div>
      `;
    }
    return `
      <div class="answer-feedback ${result.isCorrect ? 'is-correct' : 'is-wrong'}" role="status">
        <span class="feedback-icon">${icon(result.isCorrect ? 'circle-check' : 'circle-x')}</span>
        <div class="feedback-copy">
          <div class="feedback-title">${result.isCorrect ? '回答正确' : '回答错误'}</div>
          <div class="feedback-answer">
            ${
              result.isCorrect
                ? `正确答案：<strong>${richText(correctAnswerDisplay(question), question)}</strong>`
                : `正确答案：<strong>${richText(correctAnswerDisplay(question), question)}</strong>　你的答案：<strong>${richText(givenAnswerDisplay(question, result.given), question)}</strong>`
            }
          </div>
          <div class="feedback-explain"><strong>解析：</strong>${richText(question.explanation || '暂无解析。', question)}</div>
        </div>
      </div>
    `;
  }

  function quizFootnoteHtml(question, result) {
    if (ui.quiz?.mode === 'exam') {
      if (question.type === 'multi') return `${icon('keyboard')} 多选题：可选多个选项 · ← → 切换题目 · Enter 下一题`;
      if (question.type === 'essay') return `${icon('keyboard')} 大题：可输入关键词或关键步骤 · ← → 切换题目 · 可随时交卷`;
      return `${icon('keyboard')} ← → 切换题目 · Enter 下一题 · 可随时交卷`;
    }
    if (result) return `${icon('keyboard')} 按 Enter 进入下一题`;
    if (question.type === 'fill') return `${icon('keyboard')} 输入答案后按 Enter 提交`;
    if (question.type === 'essay') return `${icon('keyboard')} 输入关键词或关键步骤，按 Ctrl + Enter 提交`;
    if (question.type === 'multi') return `${icon('keyboard')} 多选题：点击或按 A-F 选择多个选项，按 Enter 提交`;
    return `${icon('keyboard')} 按 A / B / C / D 选择，按 Enter 提交`;
  }

  function renderQuiz({ preserveScroll = false } = {}) {
    const quiz = ui.quiz;
    if (!quiz) return;
    const root = $('#quizRoot');
    if (!root) return;
    const oldScreen = $('.quiz-screen');
    const oldScroll = oldScreen ? oldScreen.scrollTop : 0;

    if (quiz.finished) {
      root.innerHTML = quizSummaryHtml();
      const screen = $('.quiz-screen');
      if (screen) screen.scrollTop = 0;
      return;
    }

    const bank = findBank(quiz.bankId);
    const questions = getQuizQuestions();
    const question = questions[quiz.index];
    if (!bank || !question) {
      teardownQuiz();
      toast('练习内容无法继续，已退出。', 'error');
      return;
    }

    const total = questions.length;
    const result = quiz.mode === 'practice' ? quiz.results[question.id] || null : null;
    const draft = quiz.drafts[question.id];
    const answeredCount = questions.filter((item) => isAnswerProvided(quiz.drafts[item.id]) || quiz.results[item.id]).length;
    const progress =
      quiz.mode === 'practice'
        ? (result ? quiz.index + 1 : quiz.index) / total
        : answeredCount / total;
    const topSub =
      quiz.mode === 'exam'
        ? `考试模式 · 已答 ${answeredCount} / ${total}`
        : `练习模式 · 共 ${total} 题`;
    const elapsed = (Date.now() - quiz.startedAt) / 1000;

    let answerArea = '';
    if (question.type === 'fill') {
      const value = result ? result.given : draft;
      answerArea = `
        <div class="quiz-fill">
          <label class="fill-label" for="fillAnswerInput">你的答案</label>
          <input class="fill-input" id="fillAnswerInput" type="text" value="${esc(value ?? '')}" placeholder="在这里输入答案" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="填写答案" ${result ? 'disabled' : ''}>
        </div>
      `;
    } else if (question.type === 'essay') {
      const value = result ? result.given : draft;
      answerArea = `
        <div class="quiz-essay">
          <div class="quiz-essay-hint">${icon('info')}<span>大题按关键词 / 关键步骤给分：写全要点可以拿到更高分，部分命中也能得分。</span></div>
          <label class="fill-label" for="essayAnswerInput">你的作答</label>
          <textarea class="essay-input" id="essayAnswerInput" rows="7" placeholder="写出关键词、关键步骤或完整作答……" spellcheck="false" aria-label="大题作答" ${result ? 'disabled' : ''}>${esc(value ?? '')}</textarea>
          ${result ? '' : '<div class="quiz-essay-tip">练习模式下可用 Ctrl + Enter 提交；提交后会显示得分、命中的关键词和失分点。</div>'}
        </div>
      `;
    } else if (question.type === 'multi') {
      answerArea = `
        <div class="quiz-multi-hint">${icon('info')}<span>多选题：选出所有正确选项；少选、多选或选错均不得分。</span></div>
        <div class="quiz-options is-multi">${quizOptionsHtml(question, draft, result)}</div>
      `;
    } else {
      answerArea = `<div class="quiz-options">${quizOptionsHtml(question, draft, result)}</div>`;
    }

    let leftAction = '';
    let rightAction = '';
    if (quiz.mode === 'practice') {
      if (result) {
        const isLast = quiz.index === total - 1;
        rightAction = `<button class="btn btn-primary" type="button" data-action="quiz-next">${isLast ? '查看结果' : '下一题'} ${icon(isLast ? 'flag' : 'arrow-right')}</button>`;
      } else {
        rightAction = `<button class="btn btn-primary" type="button" data-action="quiz-submit">${icon('check')}提交答案</button>`;
      }
    } else {
      if (quiz.index > 0) {
        leftAction = `<button class="btn btn-ghost" type="button" data-action="quiz-prev">${icon('arrow-left')}上一题</button>`;
      }
      const isLast = quiz.index === total - 1;
      rightAction = `<button class="btn btn-primary" type="button" data-action="${isLast ? 'quiz-finish-now' : 'quiz-next'}">${isLast ? `${icon('flag')}交卷` : `下一题 ${icon('arrow-right')}`}</button>`;
    }

    const answerSheet =
      quiz.mode === 'exam'
        ? `
          <div class="quiz-answer-sheet">
            <div class="answer-sheet-title" id="quizSheetMeta">答题卡 · 已答 ${answeredCount} / ${total}</div>
            ${questions
              .map((item, index) => {
                const answered = isAnswerProvided(quiz.drafts[item.id]);
                return `<button class="sheet-dot ${index === quiz.index ? 'is-current' : ''} ${answered ? 'is-answered' : ''}" type="button" data-action="quiz-jump" data-index="${index}" aria-label="第 ${index + 1} 题${answered ? '，已作答' : ''}">${index + 1}</button>`;
              })
              .join('')}
          </div>
        `
        : '';

    root.innerHTML = `
      <div class="quiz-screen" role="dialog" aria-modal="true" aria-label="答题界面">
        <header class="quiz-top">
          <span class="quiz-logo" aria-hidden="true">题</span>
          <div class="quiz-top-title">
            <div class="quiz-bank-title">${esc(bank.title)}</div>
            <div class="quiz-bank-sub" id="quizBankSub">${topSub}</div>
          </div>
          <div class="quiz-top-right">
            <span class="quiz-mode-pill ${quiz.mode === 'exam' ? 'exam' : ''}">${MODE_LABELS[quiz.mode]}</span>
            <span class="quiz-timer" title="本次练习用时">${icon('timer')}<span id="quizTimerValue">${formatClock(elapsed)}</span></span>
            ${quiz.mode === 'exam' ? '<button class="btn btn-ghost btn-xs" type="button" data-action="quiz-finish-now">交卷</button>' : ''}
            <button class="icon-btn" type="button" data-action="quiz-exit" aria-label="退出本次练习" title="退出本次练习">${icon('x')}</button>
          </div>
        </header>
        <div class="quiz-progress-line"><i style="width:${Math.round(progress * 100)}%"></i></div>
        <div class="quiz-body">
          <div class="quiz-card">
            <div class="quiz-meta">
              ${questionTypeBadge(question.type)}
              <span class="quiz-index-text">第 ${quiz.index + 1} / ${total} 题</span>
            </div>
            <h2 class="quiz-stem">${renderStem(question.stem, question)}</h2>
            ${questionFiguresHtml(question)}
            ${answerArea}
            ${quizFeedbackHtml(question, result)}
            <div class="quiz-actions">
              ${leftAction}
              <div class="quiz-actions-right">${rightAction}</div>
            </div>
            ${answerSheet}
          </div>
          <div class="quiz-footnote">${quizFootnoteHtml(question, result)}</div>
        </div>
      </div>
    `;

    const screen = $('.quiz-screen');
    if (screen) screen.scrollTop = preserveScroll ? oldScroll : 0;
  }

  function quizSummaryHtml() {
    const quiz = ui.quiz;
    if (!quiz || !quiz.summary) return '';
    const bank = findBank(quiz.bankId);
    const attempt = quiz.summary;
    if (!bank) return '';
    const answers = attempt.answers;
    const total = attempt.total;
    const correct = attempt.correct;
    const wrong = total - correct;
    const unanswered = answers.filter((answer) => !isAnswerProvided(answer.given)).length;
    const answeredWrong = Math.max(0, wrong - unanswered);
    const accuracy = total ? correct / total : 0;
    const ringClass = accuracy >= 0.8 ? '' : accuracy >= 0.6 ? 'mid' : 'low';
    const ringOffset = SCORE_RING_CIRCUMFERENCE * (1 - accuracy);
    let essayEarned = 0;
    let essayMax = 0;
    for (const answer of answers) {
      const question = findQuestion(bank, answer.questionId);
      if (!question || question.type !== 'essay') continue;
      const score = scoreEssayAnswer(question, answer.given);
      essayEarned += score.earned;
      essayMax += score.maxScore;
    }

    let title = '先把这一套错题弄懂。';
    if (wrong === 0) title = '漂亮，全部答对。';
    else if (accuracy >= 0.8) title = '手感不错，再稳一点。';
    else if (accuracy >= 0.6) title = '基础在线，错题再炼一遍。';
    else if (correct > 0) title = '别急，错题已经指明了方向。';

    let sub = '';
    if (wrong === 0) {
      sub = `全部答对，共 ${total} 题。这样的状态，值得再来一套。`;
    } else if (correct === 0) {
      sub =
        essayMax > 0 && essayEarned > 0
          ? `这次还没有题目拿到满分，但主观题已得到 ${essayEarned} / ${essayMax} 分。每道待订正题目都给出了参考答案与评分点。`
          : `这次还没有答对，但每道错题都已经给出正确答案与解析。先只练错题，把不会的炼会。`;
    } else {
      sub = `共 ${total} 题，答对 ${correct} 题，错误 ${wrong} 题${unanswered ? `（其中未作答 ${unanswered} 题）` : ''}。错题已更新到错题本。`;
    }

    const wrongRows = [];
    for (const answer of answers) {
      if (answer.isCorrect) continue;
      const question = findQuestion(bank, answer.questionId);
      if (!question) continue;
      const position = bank.questions.findIndex((item) => item.id === question.id) + 1;
      const essayScore =
        question.type === 'essay' && isAnswerProvided(answer.given) ? scoreEssayAnswer(question, answer.given) : null;
      const statusText = !isAnswerProvided(answer.given)
        ? '未作答'
        : essayScore
          ? essayScore.earned > 0
            ? `部分得分 ${essayScore.earned} / ${essayScore.maxScore}`
            : `0 / ${essayScore.maxScore} 分`
          : '答错';
      const meta = `${questionTypeBadge(question.type)} <span class="stat-warn">${statusText}</span>`;
      wrongRows.push(
        questionDetailsHtml({
          position: position || 1,
          question,
          metaHtml: meta,
          given: answer.given,
          showGiven: true,
        }),
      );
    }

    const reviewBlock =
      wrong > 0
        ? `
          <section class="summary-review">
            <div class="summary-review-head">
              <div>
                <div class="summary-review-title">本次错题</div>
                <div class="summary-review-sub">点击题目查看你的答案、正确答案与解析。</div>
              </div>
              <span class="pill pill-red">${wrong} 道</span>
            </div>
            <div class="question-list">${wrongRows.join('')}</div>
          </section>
        `
        : `
          <section class="summary-review">
            <div class="summary-all-correct">
              ${icon('circle-check')}
              <div>
                <strong>没有错题</strong>
                <span>这次没有新增错题；如果之前错题本里有对应题目，答对后也已经自动移出。</span>
              </div>
            </div>
          </section>
        `;

    return `
      <div class="quiz-screen summary-screen" role="dialog" aria-modal="true" aria-label="练习结果">
        <header class="quiz-top">
          <span class="quiz-logo" aria-hidden="true">题</span>
          <div class="quiz-top-title">
            <div class="quiz-bank-title">${esc(bank.title)}</div>
            <div class="quiz-bank-sub">${MODE_LABELS[attempt.mode] || '练习'} · 练习结果</div>
          </div>
          <div class="quiz-top-right">
            <button class="btn btn-ghost btn-xs" type="button" data-action="quiz-return">返回题库</button>
          </div>
        </header>
        <div class="quiz-progress-line"><i style="width:100%"></i></div>
        <div class="quiz-summary-wrap">
          <div class="summary-card">
            <div class="summary-hero">
              <div class="score-ring-wrap">
                <svg class="score-ring" viewBox="0 0 160 160" aria-hidden="true">
                  <circle class="score-ring-bg" cx="80" cy="80" r="${SCORE_RING_RADIUS}"></circle>
                  <circle class="score-ring-fill ${ringClass}" cx="80" cy="80" r="${SCORE_RING_RADIUS}" style="stroke-dasharray:${SCORE_RING_CIRCUMFERENCE.toFixed(1)};stroke-dashoffset:${ringOffset.toFixed(1)}"></circle>
                </svg>
                <div class="score-center">
                  <strong>${Math.round(accuracy * 100)}<small>%</small></strong>
                  <span>正确率</span>
                </div>
              </div>
              <div class="summary-copy">
                <div class="summary-kicker">${MODE_LABELS[attempt.mode] || '练习'} · ${formatDateTime(attempt.finishedAt)}</div>
                <h1 class="summary-title">${title}</h1>
                <p class="summary-sub">${sub}</p>
                <div class="summary-stats">
                  <div class="summary-stat"><strong>${correct}</strong><span>答对</span></div>
                  <div class="summary-stat"><strong>${answeredWrong}</strong><span>${essayMax > 0 ? '答错 / 未满分' : '答错'}</span></div>
                  <div class="summary-stat"><strong>${unanswered}</strong><span>未作答</span></div>
                    <div class="summary-stat"><strong>${formatDurationText(attempt.durationSec)}</strong><span>用时</span></div>
                </div>
                ${
                  essayMax > 0
                    ? `<div class="summary-essay-score">${icon('target')}<span>主观题得分</span><strong>${essayEarned}</strong><span>/ ${essayMax} 分（须拿满分才计为答对）</span></div>`
                    : ''
                }
              </div>
            </div>
            <div class="summary-actions">
              ${wrong > 0 ? `<button class="btn btn-primary" type="button" data-action="quiz-practice-wrong">${icon('rotate')}只练本次错题</button>` : ''}
              <button class="btn ${wrong > 0 ? 'btn-soft' : 'btn-primary'}" type="button" data-action="quiz-restart">${icon('rotate')}再测一次</button>
              <button class="btn btn-ghost" type="button" data-action="quiz-return">${icon('arrow-left')}返回题库</button>
            </div>
            ${reviewBlock}
            <div class="summary-note">${icon('info')}本次成绩已计入数据统计；错题本只保留最近一次仍答错的题目。</div>
          </div>
        </div>
      </div>
    `;
  }

  function submitQuizAnswer() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished || quiz.mode !== 'practice') return;
    const question = getCurrentQuizQuestion();
    if (!question) return;
    if (quiz.results[question.id]) return;
    const given = normalizeGivenAnswer(question, quiz.drafts[question.id]);
    if (!isAnswerProvided(given)) {
      toast(question.type === 'multi' ? '请至少选择一个选项。' : question.type === 'essay' ? '请先写下你的作答。' : '请先选择或填写一个答案。', 'info');
      if (question.type === 'fill') $('#fillAnswerInput')?.focus();
      if (question.type === 'essay') $('#essayAnswerInput')?.focus();
      return;
    }
    quiz.results[question.id] = gradeAnswerRecord(question, given);
    renderQuiz({ preserveScroll: true });
    requestAnimationFrame(() => {
      const feedback = $('.answer-feedback');
      if (feedback) feedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function selectQuizOption(rawValue) {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    const question = getCurrentQuizQuestion();
    if (!question || question.type === 'fill' || question.type === 'essay') return;
    if (quiz.mode === 'practice' && quiz.results[question.id]) return;
    if (question.type === 'multi') {
      const value = Number(rawValue);
      const options = Array.isArray(question.options) ? question.options : [];
      if (!Number.isInteger(value) || value < 0 || value >= options.length) return;
      const current = Array.isArray(quiz.drafts[question.id]) ? quiz.drafts[question.id] : [];
      const next = new Set(current.map((item) => Number(item)));
      if (next.has(value)) next.delete(value);
      else next.add(value);
      quiz.drafts[question.id] = [...next]
        .filter((index) => Number.isInteger(index) && index >= 0 && index < options.length)
        .sort((a, b) => a - b);
      renderQuiz({ preserveScroll: true });
      return;
    }
    let value;
    if (question.type === 'judge') {
      if (typeof rawValue === 'boolean') value = rawValue;
      else if (rawValue === 'true') value = true;
      else if (rawValue === 'false') value = false;
      else if (rawValue === 0) value = true;
      else if (rawValue === 1) value = false;
      else return;
    } else {
      value = Number(rawValue);
      if (!Number.isInteger(value) || value < 0 || value >= question.options.length) return;
    }
    quiz.drafts[question.id] = value;
    renderQuiz({ preserveScroll: true });
  }

  function quizNext() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    const questions = getQuizQuestions();
    if (quiz.mode === 'practice') {
      const current = questions[quiz.index];
      if (current && !quiz.results[current.id]) return;
    }
    if (quiz.index < questions.length - 1) {
      quiz.index += 1;
      renderQuiz();
      return;
    }
    if (quiz.mode === 'exam') openExamSubmitConfirm();
    else finishQuiz();
  }

  function quizPrev() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished || quiz.mode !== 'exam' || quiz.index <= 0) return;
    quiz.index -= 1;
    renderQuiz();
  }

  function jumpQuiz(index) {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished || quiz.mode !== 'exam') return;
    const questions = getQuizQuestions();
    const target = Number(index);
    if (!Number.isInteger(target) || target < 0 || target >= questions.length) return;
    quiz.index = target;
    renderQuiz();
  }

  function handleQuizEnter() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    if (quiz.mode === 'practice') {
      const question = getCurrentQuizQuestion();
      if (!question) return;
      if (quiz.results[question.id]) quizNext();
      else submitQuizAnswer();
    } else {
      const questions = getQuizQuestions();
      if (quiz.index < questions.length - 1) quizNext();
      else openExamSubmitConfirm();
    }
  }

  function finishQuiz() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    const bank = findBank(quiz.bankId);
    if (!bank) {
      teardownQuiz();
      return;
    }
    const questions = getQuizQuestions();
    const answers = questions.map((question) => {
      const raw = quiz.mode === 'practice' ? quiz.results[question.id]?.given : quiz.drafts[question.id];
      const given = normalizeGivenAnswer(question, raw);
      const provided = isAnswerProvided(given);
      const record = gradeAnswerRecord(question, provided ? given : null);
      const answer = {
        questionId: question.id,
        given: provided ? given : null,
        isCorrect: record.isCorrect,
      };
      if (question.type === 'essay') {
        answer.earned = record.earned;
        answer.maxScore = record.maxScore;
      }
      return answer;
    });
    const correct = answers.filter((answer) => answer.isCorrect).length;
    const total = answers.length;
    const durationSec = Math.max(0, Math.round((Date.now() - quiz.startedAt) / 1000));
    const finishedAt = new Date().toISOString();
    const attempt = {
      id: uid('attempt'),
      bankId: bank.id,
      mode: quiz.mode,
      questionIds: questions.map((question) => question.id),
      answers,
      total,
      correct,
      durationSec,
      startedAt: new Date(quiz.startedAt).toISOString(),
      finishedAt,
    };
    state.attempts.push(attempt);
    persistState();
    if (quiz.timerId) clearInterval(quiz.timerId);
    quiz.timerId = null;
    quiz.finished = true;
    quiz.summary = attempt;
    renderQuiz();
    updateChrome();
  }

  function openQuizExitConfirm() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    openConfirm({
      title: '退出本次练习？',
      descHtml: '<p>本次已经填写或提交的答案都不会计入成绩，也不会更新错题本。</p><p>离开后，这道题的计时会重新开始。</p>',
      confirmLabel: '退出练习',
      tone: 'danger',
      iconName: 'alert',
      onConfirm: () => {
        teardownQuiz();
        renderRoute();
        toast('已退出，本次作答未计入统计', 'info');
      },
    });
  }

  function openExamSubmitConfirm() {
    const quiz = ui.quiz;
    if (!quiz || quiz.finished || quiz.mode !== 'exam') return;
    const questions = getQuizQuestions();
    const unanswered = questions.filter((question) => !isAnswerProvided(quiz.drafts[question.id])).length;
    openConfirm({
      title: unanswered ? '现在交卷？' : '确认交卷？',
      descHtml: unanswered
        ? `<p>还有 <strong>${unanswered}</strong> 题未作答。未作答的题目会按错误计入本次成绩。</p>`
        : '<p>所有题目都已经作答。交卷后可以查看成绩、正确答案与解析。</p>',
      confirmLabel: '交卷',
      tone: 'primary',
      iconName: 'flag',
      onConfirm: finishQuiz,
    });
  }

  function closeQuizToBank() {
    const quiz = ui.quiz;
    if (!quiz) return;
    const bankId = quiz.bankId;
    teardownQuiz();
    navigate(`bank/${encodeURIComponent(bankId)}`);
  }

  function restartQuiz() {
    const quiz = ui.quiz;
    if (!quiz) return;
    const ids = quiz.config?.shuffle ? shuffleList(quiz.questionIds) : quiz.questionIds.slice();
    startQuiz({
      bankId: quiz.bankId,
      questionIds: ids,
      mode: quiz.mode,
      config: quiz.config,
    });
  }

  function practiceWrongFromSummary() {
    const quiz = ui.quiz;
    const attempt = quiz?.summary;
    if (!quiz || !attempt) return;
    const ids = attempt.answers.filter((answer) => !answer.isCorrect).map((answer) => answer.questionId);
    if (!ids.length) {
      toast('本次没有错题。', 'info');
      return;
    }
    startQuiz({
      bankId: quiz.bankId,
      questionIds: ids,
      mode: 'practice',
      config: { source: 'wrong', mode: 'practice', shuffle: Boolean(quiz.config?.shuffle) },
    });
  }

  // ============================================================
  // 路由与页面渲染
  // ============================================================
  function visionThumbsHtml() {
    const images = ui.vision.images;
    if (!images.length) return '';
    return images
      .map(
        (image, index) => `
          <div class="vision-thumb">
            <img src="${esc(image.dataUrl)}" alt="${esc(image.name)}" loading="lazy">
            <div class="vision-thumb-copy">
              <strong>${esc(image.name)}</strong>
              <small>${image.width} × ${image.height}</small>
              <button class="link-btn" type="button" data-vision-remove="${index}">${icon('x')}移除</button>
            </div>
          </div>
        `,
      )
      .join('');
  }

  function renderVisionResult() {
    const result = ui.vision.result;
    if (!result) return '';
    const counts = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
    for (const question of result.questions) counts[question.type] += 1;
    return `
      <section class="settings-card vision-result-card">
        <div class="settings-card-head">
          <span class="settings-icon">${icon('eye')}</span>
          <h2 class="settings-card-title">识别结果</h2>
        </div>
        <p class="settings-card-desc">已转成 ${result.questions.length} 道题${result.skipped ? `，另有 ${result.skipped} 道因缺少答案或格式不完整被跳过` : ''}。保存前可以展开核对，公式以 LaTeX 渲染，文字和答案来自模型转录，请以原卷为准。</p>
        <div class="vision-result-meta">
          <span class="pill">${esc(result.title)}</span>
          ${TYPE_ORDER.filter((type) => counts[type] > 0)
            .map((type) => `<span class="file-question-type">${TYPE_META[type].short} <strong>${counts[type]}</strong> 道</span>`)
            .join('')}
        </div>
        <div class="question-list vision-question-list">
          ${result.questions
            .map((question, index) =>
              questionDetailsHtml({
                position: index + 1,
                question,
                metaHtml: questionTypeBadge(question.type),
              }),
            )
            .join('')}
        </div>
        <div class="settings-actions">
          <span class="field-hint">保存后会出现在「我的题库」，与识别图片无关，可继续编辑或练习。</span>
          <button class="btn btn-primary" type="button" id="visionSaveBtn">${icon('save')}保存为题库</button>
        </div>
      </section>
    `;
  }

  function renderVisionPage() {
    const config = visionConfig();
    const ready = Vision?.checkVisionReady(config) || { ready: false, text: '图片识别组件没有加载成功，请刷新页面。' };
    const images = ui.vision.images;
    const busy = ui.vision.busy;
    const head = renderPageHead({
      eyebrow: `${icon('eye')} 图片试卷`,
      title: '把纸上的题，读进题炼。',
      desc: '上传试卷页面截图或导出的图片，交给支持视觉的模型转成题目。适合原文件公式无法直接读取、但页面还能看清的情况。',
    });
    return `
      ${head}
      <div class="vision-layout">
        <div>
          <section class="form-card vision-upload-card">
            <div class="ai-status ${ready.ready ? 'is-ready' : ''}">
              <span class="status-dot"></span>
              <span class="ai-status-text">
                ${esc(ready.text)}
                <small>${runtime.proxy ? '图片会先在本机压缩，再通过本地服务发送给你配置的模型服务。' : '当前为静态网页版，图片会由浏览器直接发送给模型服务，可能受服务商跨域限制。'}</small>
              </span>
            </div>
            <div class="form-section-title">1. 添加试卷图片 <small>一次最多 ${Vision?.MAX_IMAGES || 6} 张，JPG / PNG / WebP / BMP / GIF</small></div>
            <input class="hidden" id="visionFileInput" type="file" accept="image/jpeg,image/png,image/webp,image/bmp,image/gif" multiple>
            <label class="file-drop" id="visionDrop" for="visionFileInput" tabindex="0">
              <span class="file-drop-icon">${icon('upload')}</span>
              <span class="file-drop-copy">
                <strong>点击选择，或把试卷图片拖到这里</strong>
                <small>同一套试卷的题目页、答案页请一起添加；多套完整试卷也可以分别标成 papers。</small>
              </span>
            </label>
            <div class="vision-thumbs" id="visionThumbs">${visionThumbsHtml()}</div>
            <div class="file-warning ${ui.vision.error ? '' : 'hidden'}" id="visionError">${esc(ui.vision.error || '')}</div>
            <div class="settings-actions">
              <span class="field-hint">${images.length ? `已添加 ${images.length} / ${Vision?.MAX_IMAGES || 6} 张` : '还没有添加图片'}</span>
              <button class="btn btn-ghost" type="button" id="visionClearBtn" ${!images.length || busy ? 'disabled' : ''}>清空图片</button>
              <button class="btn btn-primary" type="button" id="visionRunBtn" ${!images.length || busy ? 'disabled' : ''}>${busy ? `${icon('timer')}识别中…` : `${icon('sparkles')}开始识别`}</button>
            </div>
          </section>
          ${renderVisionResult()}
        </div>
        <div class="side-stack">
          <section class="side-card">
            <div class="side-card-title">${icon('info')} 推荐用法</div>
            <div class="side-tip"><span>1</span><div><strong>先添加题目：</strong>按试卷顺序上传，尽量保留题号、选项和括号内答案。</div></div>
            <div class="side-tip"><span>2</span><div><strong>答案页放同一批：</strong>底部参考答案、分套答案要让模型一起看到，否则它会明确跳过找不到答案的题。</div></div>
            <div class="side-tip"><span>3</span><div><strong>保存前核对：</strong>模型转写公式、上下标和数字可能出错；识别结果只是辅助，不保证与原卷逐字一致。</div></div>
          </section>
          <section class="side-card">
            <div class="side-card-title">${icon('alert')} 识别边界</div>
            <div class="side-tip"><span>${icon('info')}</span><div>复杂几何图形无法原样重画，模型会尽量用文字描述；扫描模糊、手写公式和倾斜照片的准确率会下降。</div></div>
            <div class="side-tip"><span>${icon('key')}</span><div>需要在「AI 设置」里填写支持图片输入的模型，例如 gpt-4o、qwen-vl-max 或 Qwen2.5-VL；纯文本模型会报错。</div></div>
            <div class="side-tip"><span>${icon('shield')}</span><div>图片会发送到你配置的模型服务；如果试卷敏感，请不要上传，或改用本地公式转换方案。</div></div>
          </section>
        </div>
      </div>
    `;
  }

  function attachVisionPage() {
    const input = $('#visionFileInput');
    const drop = $('#visionDrop');
    const runBtn = $('#visionRunBtn');
    const clearBtn = $('#visionClearBtn');
    const saveBtn = $('#visionSaveBtn');
    if (!input || !Vision) return;

    const addFiles = async (files) => {
      if (ui.vision.busy) return;
      try {
        const prepared = await Vision.prepareImages(files, ui.vision.images.length);
        ui.vision.images.push(...prepared);
        ui.vision.result = null;
        ui.vision.error = '';
        renderRoute({ keepScroll: true });
      } catch (error) {
        ui.vision.error = Vision.humanizeVisionError(error);
        renderRoute({ keepScroll: true });
      }
    };

    input.addEventListener('change', async (event) => {
      const files = event.target.files;
      await addFiles(files);
    });
    ['dragenter', 'dragover'].forEach((name) => {
      drop?.addEventListener(name, (event) => {
        event.preventDefault();
        drop.classList.add('is-dragging');
      });
    });
    ['dragleave', 'drop'].forEach((name) => {
      drop?.addEventListener(name, (event) => {
        event.preventDefault();
        drop.classList.remove('is-dragging');
      });
    });
    drop?.addEventListener('drop', (event) => {
      if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
    });

    for (const button of $$('[data-vision-remove]')) {
      button.addEventListener('click', () => {
        if (ui.vision.busy) return;
        const index = Number(button.dataset.visionRemove);
        ui.vision.images.splice(index, 1);
        ui.vision.result = null;
        ui.vision.error = '';
        renderRoute({ keepScroll: true });
      });
    }

    clearBtn?.addEventListener('click', () => {
      if (ui.vision.busy) return;
      ui.vision.images = [];
      ui.vision.result = null;
      ui.vision.error = '';
      renderRoute({ keepScroll: true });
    });

    runBtn?.addEventListener('click', async () => {
      if (ui.vision.busy) return;
      const config = visionConfig();
      if (!config.baseUrl || !config.model) {
        ui.vision.error = '请先到「AI 设置」填写 Base URL，并填写图片识别模型。';
        renderRoute({ keepScroll: true });
        return;
      }
      ui.vision.busy = true;
      ui.vision.error = '';
      ui.vision.result = null;
      ui.vision.abort = new AbortController();
      renderRoute({ keepScroll: true });
      try {
        const result = await Vision.recognizeExamImages({
          images: ui.vision.images,
          config,
          proxy: runtime.proxy,
          signal: ui.vision.abort.signal,
        });
        ui.vision.result = result;
      } catch (error) {
        ui.vision.error = Vision.humanizeVisionError(error);
      } finally {
        ui.vision.busy = false;
        ui.vision.abort = null;
        renderRoute({ keepScroll: true });
      }
    });

    saveBtn?.addEventListener('click', () => {
      const result = ui.vision.result;
      if (!result || !result.questions.length) return;
      const bank = addGeneratedBank({
        title: result.title,
        subject: result.subject,
        description: `由 ${ui.vision.images.length} 张图片经视觉模型识别整理，共 ${result.questions.length} 道题。请以原卷为准，公式和数字可能有转写误差。`,
        questions: result.questions,
        kind: 'vision',
      });
      ui.vision.images = [];
      ui.vision.result = null;
      ui.vision.error = '';
      navigate(`bank/${encodeURIComponent(bank.id)}`);
      toast('图片识别结果已保存为题库', 'success');
    });
  }

  function parseRoute() {
    const raw = (location.hash || '#/home').replace(/^#\/?/, '');
    if (!raw) return { name: 'home' };
    const parts = raw.split('/');
    const name = parts[0];
    if (name === 'bank') {
      let bankId = '';
      try {
        bankId = decodeURIComponent(parts.slice(1).join('/'));
      } catch {
        bankId = '';
      }
      return { name: 'bank', bankId };
    }
    if (['home', 'banks', 'courses', 'vision', 'new', 'wrong', 'stats', 'sync', 'settings'].includes(name)) return { name };
    return { name: 'home' };
  }

  function navigate(path) {
    const target = `#/${String(path || '').replace(/^#?\/?/, '')}`;
    if (location.hash === target) {
      renderRoute();
    } else {
      location.hash = target;
    }
  }

  function setActiveNav(key) {
    for (const link of $$('.nav-link')) {
      link.classList.toggle('active', link.dataset.nav === key);
    }
  }

  function renderRoute({ keepScroll = false } = {}) {
    const route = parseRoute();
    ui.route = route;
    if (ui.lanPollTimer) {
      clearInterval(ui.lanPollTimer);
      ui.lanPollTimer = null;
    }
    const page = $('#page');
    if (!page) return;
    let html = '';
    let navKey = route.name === 'bank' ? 'banks' : route.name;
    let pageTitle = NAV_TITLES[route.name] || '学习台';
    let documentTitle = `${pageTitle} · 题炼`;
    let bank = null;
    let attach = null;

    if (route.name === 'home') {
      html = renderHomePage();
    } else if (route.name === 'banks') {
      html = renderBanksPage();
      attach = attachBanksPage;
    } else if (route.name === 'courses') {
      html = renderCoursesPage();
      attach = attachCoursesPage;
    } else if (route.name === 'vision') {
      html = renderVisionPage();
      attach = attachVisionPage;
    } else if (route.name === 'new') {
      html = renderNewPage();
      attach = attachNewPage;
      navKey = '';
    } else if (route.name === 'wrong') {
      html = renderWrongPage();
    } else if (route.name === 'stats') {
      html = renderStatsPage();
    } else if (route.name === 'sync') {
      html = renderSyncPage();
      attach = attachSyncPage;
    } else if (route.name === 'settings') {
      html = renderSettingsPage();
      attach = attachSettingsPage;
    } else if (route.name === 'bank') {
      bank = findBank(route.bankId);
      if (bank) {
        html = renderBankDetailPage(bank);
        attach = attachBankDetailPage;
        pageTitle = '题库详情';
        documentTitle = `${bank.title} · 题炼`;
      } else {
        pageTitle = '题库不存在';
        documentTitle = '题库不存在 · 题炼';
        html = emptyStateHtml({
          iconName: 'search',
          title: '没有找到这个题库',
          text: '它可能已经被删除，或者链接不完整。可以返回我的题库重新选择。',
          action: `<a class="btn btn-primary" href="#/banks">${icon('library')}返回我的题库</a>`,
        });
      }
    }

    const topbarTitle = $('#topbarTitle');
    if (topbarTitle) topbarTitle.textContent = pageTitle;
    document.title = documentTitle;
    setActiveNav(navKey);
    page.innerHTML = html;
    if (attach) attach();
    if (!keepScroll) window.scrollTo(0, 0);
    closeSidebar();
    updateChrome();

    if (route.name === 'new') {
      const newLink = $('.sidebar-new');
      if (newLink) newLink.classList.add('is-current');
    } else {
      const newLink = $('.sidebar-new');
      if (newLink) newLink.classList.remove('is-current');
    }
  }

  // ============================================================
  // 侧边栏
  // ============================================================
  function openSidebar() {
    const sidebar = $('#sidebar');
    const scrim = $('#sidebarScrim');
    const menu = $('#menuBtn');
    if (sidebar) sidebar.classList.add('open');
    if (scrim) scrim.classList.add('show');
    if (menu) menu.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    const sidebar = $('#sidebar');
    const scrim = $('#sidebarScrim');
    const menu = $('#menuBtn');
    if (sidebar) sidebar.classList.remove('open');
    if (scrim) scrim.classList.remove('show');
    if (menu) menu.setAttribute('aria-expanded', 'false');
  }

  // ============================================================
  // 文档事件
  // ============================================================
  function reportCallbackError(error) {
    console.error(error);
    toast(error?.message ? `操作失败：${error.message}` : '操作失败，请稍后重试。', 'error', 5000);
  }

  function handleDocumentClick(event) {
    const navLink = event.target.closest?.('.nav-link, .sidebar-new, .brand');
    if (navLink) closeSidebar();

    const actionTarget = event.target.closest?.('[data-action]');
    if (!actionTarget) return;
    const action = actionTarget.dataset.action;

    if (action === 'modal-backdrop') {
      if (event.target === actionTarget) closeModal();
      return;
    }

    event.preventDefault();

    switch (action) {
      case 'close-sidebar':
        closeSidebar();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'confirm-cancel':
        closeModal();
        break;
      case 'confirm-accept': {
        const callback = ui.confirmAction;
        closeModal();
        if (callback) {
          try {
            const result = callback();
            if (result && typeof result.catch === 'function') result.catch(reportCallbackError);
          } catch (error) {
            reportCallbackError(error);
          }
        }
        break;
      }
      case 'export-data':
        exportBackup();
        break;
      case 'open-announcements':
        openAnnouncementModal();
        break;
      case 'trigger-import':
        $('#importFile')?.click();
        break;
      case 'start-quiz': {
        if (ui.quiz) break;
        openQuizConfig(actionTarget.dataset.bank, { source: actionTarget.dataset.source || 'all' });
        break;
      }
      case 'start-single': {
        if (ui.quiz) break;
        startQuiz({
          bankId: actionTarget.dataset.bank,
          questionIds: [actionTarget.dataset.qid],
          mode: 'practice',
          config: { source: 'single', mode: 'practice', shuffle: false },
        });
        break;
      }
      case 'analyze-weakness':
        analyzeBankWeakness(actionTarget.dataset.bank || '');
        break;
      case 'analyze-knowledge':
        analyzeBankKnowledge(actionTarget.dataset.bank || '');
        break;
      case 'expand-bank':
        openExpandBankModal(actionTarget.dataset.bank || '');
        break;
      case 'generate-from-point':
        openPointQuizModal(actionTarget.dataset.map || '', actionTarget.dataset.pointIndex || '');
        break;
      case 'select-course-map': {
        const mapId = actionTarget.dataset.map || '';
        const selectedMap = getCourseMap(mapId);
        if (!selectedMap) break;
        if (ui.courseMapBusy) {
          toast('AI 正在生成新的知识地图，请稍候再切换。', 'info');
          break;
        }
        ui.courseMapId = mapId;
        state.courseMaps = [selectedMap, ...(state.courseMaps || []).filter((item) => item.id !== mapId)];
        persistState();
        renderRoute({ keepScroll: true });
        break;
      }
      case 'delete-course-map': {
        const mapId = actionTarget.dataset.map || '';
        const map = getCourseMap(mapId);
        if (!map) break;
        openConfirm({
          title: '删除这份课程知识地图？',
          descHtml: `<p>将删除「<strong>${esc(map.course)}</strong>」的知识地图和它的 ${map.knowledgePoints.length} 个知识点。</p><p>已经用这些知识点创建的题库会保留，不受影响。</p>`,
          confirmLabel: '删除地图',
          tone: 'danger',
          iconName: 'trash',
          onConfirm: () => {
            state.courseMaps = (state.courseMaps || []).filter((item) => item.id !== mapId);
            if (ui.courseMapId === mapId) ui.courseMapId = state.courseMaps[0]?.id || '';
            persistState();
            renderRoute({ keepScroll: true });
            toast('已删除课程知识地图', 'success');
          },
        });
        break;
      }
      case 'cancel-course-map':
        if (ui.courseMapAbort) ui.courseMapAbort.abort();
        break;
      case 'rename-bank':
        openRenameBank(actionTarget.dataset.bank);
        break;
      case 'delete-bank':
        openDeleteBank(actionTarget.dataset.bank);
        break;
      case 'calendar-prev':
      case 'calendar-next':
      case 'calendar-today': {
        const now = new Date();
        const currentKey = calendarMonthKey(now);
        let targetKey = currentKey;
        if (action !== 'calendar-today') {
          const base = normalizeCalendarMonth(ui.calendarMonthKey) || currentKey;
          const [year, month] = base.split('-').map(Number);
          const next = new Date(year, month - 1 + (action === 'calendar-next' ? 1 : -1), 1);
          if (next.getFullYear() >= 2000) targetKey = calendarMonthKey(next);
          if (targetKey > currentKey) targetKey = currentKey;
        }
        ui.calendarMonthKey = targetKey === currentKey ? '' : targetKey;
        renderRoute({ keepScroll: true });
        break;
      }
      case 'reset-stats':
        openResetStatsConfirm();
        break;
      case 'cancel-generation':
        cancelGeneration();
        break;
      case 'select-option':
        selectQuizOption(actionTarget.dataset.value);
        break;
      case 'quiz-submit':
        submitQuizAnswer();
        break;
      case 'quiz-next':
        quizNext();
        break;
      case 'quiz-prev':
        quizPrev();
        break;
      case 'quiz-jump':
        jumpQuiz(actionTarget.dataset.index);
        break;
      case 'quiz-exit':
        openQuizExitConfirm();
        break;
      case 'quiz-finish-now':
        openExamSubmitConfirm();
        break;
      case 'quiz-return':
        closeQuizToBank();
        break;
      case 'quiz-restart':
        restartQuiz();
        break;
      case 'quiz-practice-wrong':
        practiceWrongFromSummary();
        break;
      default:
        break;
    }
  }

  function handleDocumentInput(event) {
    const target = event.target;
    if (!(target instanceof Element) || !(target.classList.contains('fill-input') || target.classList.contains('essay-input'))) return;
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;
    const question = getCurrentQuizQuestion();
    if (!question) return;
    if (quiz.mode === 'practice' && quiz.results[question.id]) return;
    quiz.drafts[question.id] = target.value;
    if (quiz.mode === 'exam') updateExamAnswerMeta();
  }

  function updateExamAnswerMeta() {
    const quiz = ui.quiz;
    if (!quiz || quiz.mode !== 'exam' || quiz.finished) return;
    const questions = getQuizQuestions();
    const answered = questions.filter((question) => isAnswerProvided(quiz.drafts[question.id])).length;
    const total = questions.length;
    const bankSub = $('#quizBankSub');
    if (bankSub) bankSub.textContent = `考试模式 · 已答 ${answered} / ${total}`;
    const sheetMeta = $('#quizSheetMeta');
    if (sheetMeta) sheetMeta.textContent = `答题卡 · 已答 ${answered} / ${total}`;
    const current = getCurrentQuizQuestion();
    const currentDot = $(`.sheet-dot[data-index="${quiz.index}"]`);
    if (currentDot && current) currentDot.classList.toggle('is-answered', isAnswerProvided(quiz.drafts[current.id]));
    const bar = $('.quiz-progress-line i');
    if (bar) bar.style.width = `${Math.round((answered / Math.max(1, total)) * 100)}%`;
  }

  function handleDocumentKeydown(event) {
    const key = event.key;
    const modalOpen = Boolean($('.modal-backdrop'));
    const fileExtractOpen = Boolean($('#fileExtractOverlay'));
    const overlayOpen = Boolean($('#genOverlay')) || fileExtractOpen;

    if (key === 'Escape') {
      if (fileExtractOpen) {
        event.preventDefault();
        return;
      }
      if (modalOpen) {
        event.preventDefault();
        closeModal();
        return;
      }
      if (overlayOpen) {
        event.preventDefault();
        cancelGeneration();
        return;
      }
      if ($('#sidebar')?.classList.contains('open')) {
        closeSidebar();
        return;
      }
      if (ui.quiz && !ui.quiz.finished) {
        event.preventDefault();
        openQuizExitConfirm();
      }
      return;
    }

    if (modalOpen || overlayOpen) return;
    const quiz = ui.quiz;
    if (!quiz || quiz.finished) return;

    const target = event.target;
    const isTyping =
      target instanceof Element && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);

    if (isTyping) {
      if (target.classList.contains('essay-input') && key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        handleQuizEnter();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (target.classList.contains('fill-input') && key === 'Enter') {
        event.preventDefault();
        handleQuizEnter();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (key === 'Enter') {
      if (target instanceof Element && target.closest('button, a, summary, input, textarea, select')) return;
      event.preventDefault();
      handleQuizEnter();
      return;
    }

    if (key === 'ArrowRight' && quiz.mode === 'exam') {
      event.preventDefault();
      quizNext();
      return;
    }
    if (key === 'ArrowLeft' && quiz.mode === 'exam') {
      event.preventDefault();
      quizPrev();
      return;
    }

    const question = getCurrentQuizQuestion();
    if (!question || question.type === 'fill' || question.type === 'essay') return;
    if (quiz.mode === 'practice' && quiz.results[question.id]) return;

    let index = -1;
    const lower = key.toLowerCase();
    if (lower.length === 1 && lower >= 'a' && lower <= 'f') index = lower.charCodeAt(0) - 97;
    else if (/^[1-6]$/.test(key)) index = Number(key) - 1;
    if (index < 0) return;
    const options = getDisplayOptions(question);
    if (index >= options.length) return;
    event.preventDefault();
    if (question.type === 'judge') selectQuizOption(index === 0);
    else selectQuizOption(index);
  }

  function handleBeforeUnload(event) {
    if (ui.quiz && !ui.quiz.finished) {
      event.preventDefault();
      event.returnValue = '';
      return '';
    }
  }

  function attachGlobalEvents() {
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('input', handleDocumentInput);
    document.addEventListener('keydown', handleDocumentKeydown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('hashchange', () => {
      if ($('#genOverlay') || $('#fileExtractOverlay')) return;
      closeSidebar();
      if ($('.modal-backdrop')) closeModal();
      renderRoute();
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 920) closeSidebar();
    });
    const menuBtn = $('#menuBtn');
    if (menuBtn) {
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.addEventListener('click', openSidebar);
    }
  }

  async function detectRuntime() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      runtime.proxy = false;
      runtime.checked = true;
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const response = await fetch(new URL('api/health', document.baseURI), {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) {
        const data = await response.json();
        runtime.proxy = Boolean(data?.proxy);
      }
    } catch {
      runtime.proxy = false;
    } finally {
      runtime.checked = true;
    }
  }

  async function init() {
    captureLanTokenFromUrl();
    attachGlobalEvents();
    const loaded = loadState();
    state = loaded.state;
    settings = loadSettings();
    if (loaded.fresh) persistState();
    await detectRuntime();
    updateConnectionPill();
    if (!location.hash) {
      history.replaceState(null, '', '#/home');
    }
    renderRoute();
    if (announcementSeenVersion() !== APP_VERSION) {
      markAnnouncementsSeen();
      setTimeout(() => {
        if (ui.quiz || document.querySelector('.modal-backdrop') || $('#genOverlay') || $('#fileExtractOverlay')) return;
        openAnnouncementModal();
      }, 400);
    }
    if (loaded.warning) {
      setTimeout(() => toast(loaded.warning, 'error', 7500), 400);
    }
  }

  init().catch((error) => {
    console.error(error);
    const page = $('#page');
    if (page) {
      page.innerHTML = emptyStateHtml({
        iconName: 'alert',
        title: '页面加载失败',
        text: `请刷新页面重试。如果问题持续存在，可以打开开发者工具查看错误信息。${esc(error?.message || '')}`,
      });
    }
    toast('页面加载失败，请刷新重试。', 'error', 6000);
  });
})();
