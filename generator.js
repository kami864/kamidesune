/*
 * 题炼 · 本地资料出题引擎
 * 不联网、不调用模型：从粘贴的资料中提取关键句和术语，
 * 生成填空、单选、多选、判断和大题。
 *
 * 说明：这是基于规则的轻量引擎，适合快速自测；
 * 生成的题目会附带原文，建议对照原文核对。
 */
(function () {
  'use strict';

  const TYPE_ORDER = ['single', 'multi', 'judge', 'fill', 'essay'];
  const MAX_QUESTION_COUNT = 100;

  const BAD_EDGE = new Set(
    '的了是在和与及对为以把被就都而也其这那有无可将从到由于不并且或但如若因所让使要会能需该各每某本之者'.split(''),
  );

  const STOP_TERMS = new Set([
    '一个', '一种', '一些', '这个', '那个', '这些', '那些', '我们', '他们', '它们', '自己',
    '可以', '能够', '需要', '必须', '应该', '可能', '往往', '通常', '一般', '主要', '其中',
    '通过', '进行', '以及', '或者', '如果', '因为', '所以', '但是', '然后', '并且', '而且',
    '不过', '虽然', '即使', '因此', '于是', '以便', '从而', '上述', '如下', '例如', '比如',
    '包括', '包含', '作为', '成为', '具有', '属于', '位于', '用于', '使用', '对于', '关于',
    '由于', '目的', '方面', '情况', '时候', '过程', '方式', '方法', '问题', '内容', '部分',
    '这样', '怎样', '什么', '怎么', '为了', '不是', '就是', '没有', '已经', '还是', '同时',
    '之后', '之前', '之间', '以上', '以下', '其他', '另外', '此外', '不同', '相同', '所有',
    '每个', '各种', '这种', '那种', '一种', '一种', '这里', '那里', '也就是说', '也就是说',
    '适用', '场景', '提供', '保证', '采用', '支持', '比较', '相对', '相关',
  ]);

  const FUNCTION_PHRASES = [
    '通过', '进行', '可以', '一种', '一个', '以及', '或者', '如果', '因为', '所以', '但是',
    '然后', '其中', '这个', '那个', '我们', '他们', '它们', '需要', '能够', '必须', '应该',
    '主要', '通常', '一般', '可能', '往往', '使用', '用于', '作为', '成为', '具有', '属于',
    '位于', '不同', '相同', '其他', '另外', '此外', '同时', '之后', '之前', '之间', '以上',
    '以下', '方面', '情况', '时候', '过程', '方式', '方法', '问题', '内容', '部分', '上述',
    '如下', '例如', '比如', '包括', '包含', '的是', '不是', '就是', '没有', '已经', '还是',
  ];

  // 用于过滤重复片段时，不允许出现在词中间的虚词
  const NGRAM_BAD_INTERNAL = new Set(
    '的了是和与及把被就都而也其这那将从到于并且或但如若因所让使该各每某之者'.split(''),
  );

  const EN_STOPWORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one',
    'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'its', 'may', 'new', 'now', 'old',
    'see', 'two', 'way', 'who', 'boy', 'did', 'she', 'use', 'that', 'with', 'have', 'this',
    'will', 'your', 'from', 'they', 'know', 'want', 'been', 'good', 'much', 'some', 'time',
    'very', 'when', 'come', 'here', 'just', 'like', 'long', 'make', 'many', 'more', 'only',
    'over', 'such', 'take', 'than', 'them', 'well', 'were', 'what', 'into', 'also', 'back',
    'after', 'other', 'which', 'their', 'there', 'about', 'would', 'these', 'could', 'should',
    'because', 'between', 'through', 'during', 'before', 'without', 'within', 'include',
    'including', 'used', 'using', 'based', 'often', 'usually', 'called', 'known', 'each',
    'both', 'same', 'different', 'first', 'second', 'third', 'most', 'such', 'only', 'very',
  ]);

  function normalizeTypeCounts(typeCounts, allowedTypes) {
    if (!typeCounts || typeof typeCounts !== 'object' || Array.isArray(typeCounts)) return null;
    const quotas = { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
    let total = 0;
    for (const type of allowedTypes) {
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

  function splitScore(total, count) {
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

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function rotate(list, offset) {
    if (!list.length) return [];
    const n = ((offset % list.length) + list.length) % list.length;
    return list.slice(n).concat(list.slice(0, n));
  }

  function cleanSentence(raw) {
    return String(raw || '')
      .replace(/^[\s]*#{1,6}[\s]*/, '')
      .replace(/^[\s]*(?:[-*•·]|[（(]?[0-9一二三四五六七八九十]+[）).、])\s*/, '')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractSentences(text) {
    const normalized = String(text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    const chunks = normalized.split(
      /(?<=[。！？!?；;])|\n+|(?<=[.!?])\s+(?=[A-Z0-9“"'(])/,
    );
    const result = [];
    const seen = new Set();

    for (const chunk of chunks) {
      let sentence = cleanSentence(chunk);
      if (sentence.length < 10) continue;
      if (sentence.length > 260) continue;
      if (/[？?]\s*$/.test(sentence)) continue;
      if (/[：:]\s*$/.test(sentence)) continue;
      if (/^(例如|比如|比如說|譬如|如图|如表|如下|见图|注：|备注：)/.test(sentence) && sentence.length < 26) continue;

      if (/[；;]$/.test(sentence)) {
        sentence = sentence.slice(0, -1) + (/[\u4e00-\u9fa5]/.test(sentence) ? '。' : '.');
      }
      if (!/[。！？!?；;.!?]$/.test(sentence)) {
        sentence += /[\u4e00-\u9fa5]/.test(sentence) ? '。' : '.';
      }
      const key = sentence.replace(/\s+/g, '').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(sentence);
    }
    return result;
  }

  function normalizeTerm(raw) {
    if (raw === null || raw === undefined) return '';
    let term = String(raw).trim();
    if (!term) return '';

    term = term
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/^[\s"'“”‘’「」『』（）()【】\[\]《》<>]+/g, '')
      .replace(/[\s"'“”‘’「」『』（）()【】\[\]《》<>]+$/g, '')
      .replace(/^[「『“"'（(【\[]+/, '')
      .replace(/[」』”"'）)】\]]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();

    term = term
      .replace(/^(?:所谓|其中|通常|一般|一种|一个|一些|某些|有些|这种|那种)/, '')
      .replace(/(?:的|地|得)$/, '')
      .replace(/^[和与及或]+/, '')
      .replace(/[和与及或]+$/, '')
      .replace(/[，。；：、！？!?,.!?;:]+$/, '')
      .trim();

    if (term.length < 2 || term.length > 24) return '';
    if (!/^[\u4e00-\u9fa5A-Za-z0-9.+#_/%℃+\- ]+$/.test(term)) return '';
    if (/^\d+(?:\.\d+)?$/.test(term)) return '';
    if (STOP_TERMS.has(term)) return '';
    if (BAD_EDGE.has(term[0]) || BAD_EDGE.has(term[term.length - 1])) return '';
    if (FUNCTION_PHRASES.some((phrase) => term.includes(phrase))) return '';
    return term;
  }

  function isGoodNgram(term) {
    if (!term || term.length < 2) return false;
    const chars = [...term];
    for (let i = 1; i < chars.length; i += 1) {
      if (NGRAM_BAD_INTERNAL.has(chars[i])) return false;
    }
    // “性要求较”这类以词缀开头、以程度副词结尾的片段，通常是被截断的残片
    if (chars.length >= 3 && chars[0] === '性' && !'能质状别格命感'.includes(chars[1])) return false;
    if ('较更最很挺太越'.includes(chars[chars.length - 1])) return false;
    if (/较高|较低|较大|较小|较好|较差|很高|很低|很大|很小|非常|比较|十分|特别|更加|越来越/.test(term)) return false;
    return true;
  }

  function addMatchTerms(map, material, regex, weight, source) {
    for (const match of material.matchAll(regex)) {
      const candidate = match[1] ?? match[2] ?? match[3] ?? match[4] ?? '';
      if (candidate) addTerm(map, candidate, weight, source);
    }
  }

  function addTerm(map, raw, weight, source) {
    const term = normalizeTerm(raw);
    if (!term) return;
    const existing = map.get(term);
    if (existing) {
      existing.freq += 1;
      if (weight > existing.score) existing.score = weight;
      existing.sources.add(source);
    } else {
      map.set(term, { term, score: weight, freq: 1, sources: new Set([source]) });
    }
  }

  function extractKeywords(sentences, material) {
    const map = new Map();
    const sourceText = String(material || sentences.join('\n'));

    // 被加粗、引号、括号标记的内容，往往是作者强调的重点
    addMatchTerms(map, sourceText, /\*\*([^*\n]{2,30})\*\*/g, 4.2, 'mark');
    addMatchTerms(
      map,
      sourceText,
      /「([^」\n]{2,30})」|『([^』\n]{2,30})』|“([^”\n]{2,30})”|"([^"\n]{2,30})"/g,
      4.0,
      'quote',
    );
    addMatchTerms(
      map,
      sourceText,
      /（([^（）\n]{2,30})）|\(([^()\n]{2,30})\)/g,
      2.5,
      'parenthesis',
    );

    // “术语：解释”这样的标题行
    for (const line of sourceText.split(/\n/)) {
      const cleaned = line.replace(/^[\s#>*\-•·]+/, '');
      const match = cleaned.match(/^([^\n：:，。；]{2,24})[：:]/);
      if (match) addTerm(map, match[1], 3.4, 'heading');
    }

    // 定义句：X 是 Y / X 指 Y
    for (const match of sourceText.matchAll(
      /([\u4e00-\u9fa5]{2,10})(?=(?:是指|指的是|是一种|是一个|称为|叫做|简称|表示|属于|包括|分为|由|是|指))/g,
    )) {
      addTerm(map, match[1], 3.0, 'definition');
    }
    for (const match of sourceText.matchAll(
      /(?:是指|指的是|是一种|是一个|称为|叫做|简称|表示|属于|包括|分为|是|指)([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,16})/g,
    )) {
      addTerm(map, match[1], 2.7, 'definition');
    }

    // 常见动作后面的宾语
    const verbPatterns = [
      /(?:通过|采用|利用|使用)([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,12}?)(?=[，。；、]|建立|实现|完成|进行|释放|避免|来|以)/g,
      /(?:提供|具有|包含|支持)([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,12}?)(?=[，。；、]|和|与|及|以及|机制|功能|能力|的)/g,
      /(?:建立|释放|打开|关闭|创建|删除|分配|回收)([\u4e00-\u9fa5]{2,8}?)(?=[，。；、]|的)/g,
      /(?:对)([\u4e00-\u9fa5]{2,8}?)(?=有|提出|要求)/g,
      /(?:和|与|及|、)([\u4e00-\u9fa5]{2,8}?)(?=机制|功能|能力|技术|方法|协议|算法)/g,
    ];
    for (const pattern of verbPatterns) {
      for (const match of sourceText.matchAll(pattern)) {
        addTerm(map, match[1], 2.2, 'verb');
      }
    }

    // “例如 A、B 和 C”中的例子，也常常是重要术语
    for (const match of sourceText.matchAll(
      /(?:例如|比如|譬如|如)([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9、,，和与及/\-\s]{1,48})/g,
    )) {
      const chunk = match[1].trim().replace(/[。；;，,]+$/, '');
      if (!chunk) continue;
      const hasSeparator = /[、,，和与及/]/.test(chunk);
      if (!hasSeparator) {
        addTerm(map, chunk, 2.4, 'example');
        continue;
      }
      const parts = chunk.split(/[、,，/]|(?:和|与|及)/).map((item) => item.trim()).filter(Boolean);
      for (const part of parts) addTerm(map, part, 2.3, 'example');
    }

    // 重复出现的中文片段，大概率是这段资料的核心概念。
    // 只取高频片段，再剔除“更高频长片段中的子片段”，避免产生“较高的场”这种碎片。
    const ngramCounts = new Map();
    for (const sentence of sentences) {
      const runs = sentence.match(/[\u4e00-\u9fa5]{2,}/g) || [];
      const inThisSentence = new Set();
      for (const run of runs) {
        for (let size = 2; size <= 5; size += 1) {
          for (let start = 0; start + size <= run.length; start += 1) {
            const rawNgram = run.slice(start, start + size);
            if (!isGoodNgram(rawNgram)) continue;
            const term = normalizeTerm(rawNgram);
            if (!term || inThisSentence.has(term)) continue;
            inThisSentence.add(term);
            const stat = ngramCounts.get(term) || { count: 0 };
            stat.count += 1;
            ngramCounts.set(term, stat);
          }
        }
      }
    }
    const frequentNgrams = [...ngramCounts.entries()]
      .filter(([, stat]) => stat.count >= 2)
      .map(([term, stat]) => ({ term, count: stat.count }))
      .sort((a, b) => b.count - a.count || b.term.length - a.term.length)
      .slice(0, 1600);
    for (const entry of frequentNgrams) {
      const isFragment = frequentNgrams.some(
        (longer) =>
          longer.term.length > entry.term.length &&
          longer.term.includes(entry.term) &&
          longer.count >= entry.count,
      );
      if (isFragment) continue;
      const score = 1.2 + Math.min(entry.count, 7) * 0.33 + Math.min(entry.term.length, 5) * 0.14;
      addTerm(map, entry.term, score, 'repeat');
    }

    // 英文缩写、专有名词
    for (const match of sourceText.matchAll(/[A-Za-z][A-Za-z0-9.+#_/-]{1,24}/g)) {
      let word = match[0].replace(/[.,;:]+$/, '');
      if (word.length < 2) continue;
      if (EN_STOPWORDS.has(word.toLowerCase())) continue;
      const allCapsOrSymbols = /^[A-Z0-9.+#_/-]+$/.test(word);
      addTerm(map, word, allCapsOrSymbols ? 2.6 : 2.0, 'english');
      if (word.includes('/')) {
        for (const part of word.split('/')) {
          if (part.length >= 2 && !EN_STOPWORDS.has(part.toLowerCase())) {
            addTerm(map, part, allCapsOrSymbols ? 2.5 : 1.9, 'english');
          }
        }
      }
    }

    // 带单位的数字、以及年份
    for (const match of sourceText.matchAll(
      /(\d+(?:\.\d+)?\s?(?:%|％|℃|km|m|kg|g|s|ms|GB|MB|KB|TB|Hz|年|月|日|小时|分钟|秒|次|个|种|层|位|字节|比特))/g,
    )) {
      addTerm(map, match[1], 1.9, 'number');
    }
    for (const match of sourceText.matchAll(/(?:19|20)\d{2}年/g)) {
      addTerm(map, match[0], 1.7, 'number');
    }

    const keywords = [...map.values()]
      .map((keyword) => ({
        term: keyword.term,
        score: keyword.score + Math.min(keyword.freq, 10) * 0.05,
        freq: keyword.freq,
      }))
      .sort((a, b) => b.score - a.score || b.term.length - a.term.length);

    return keywords.slice(0, 140);
  }

  function termCategory(term) {
    if (/^[0-9.%℃]+$/.test(term)) return 'number';
    if (/[A-Za-z]/.test(term) && /^[A-Za-z0-9.+#_/%℃+\- ]+$/.test(term)) return 'latin';
    return 'chinese';
  }

  function overlaps(a, b) {
    return a === b || a.includes(b) || b.includes(a);
  }

  function termsInSentence(sentence, keywords) {
    const present = keywords
      .filter((keyword) => sentence.includes(keyword.term))
      .sort(
        (a, b) =>
          b.score + Math.min(b.term.length, 8) * 0.08 - (a.score + Math.min(a.term.length, 8) * 0.08) ||
          b.term.length - a.term.length,
      );
    const chosen = [];
    for (const keyword of present) {
      if (chosen.some((item) => overlaps(item.term, keyword.term))) continue;
      chosen.push(keyword);
      if (chosen.length >= 5) break;
    }
    return chosen;
  }

  function makeCloze(sentence, term) {
    const index = sentence.indexOf(term);
    if (index < 0) return sentence;
    return `${sentence.slice(0, index)}____${sentence.slice(index + term.length)}`;
  }

  function pickDistractors(correctTerm, sentence, keywords, count) {
    const category = termCategory(correctTerm);
    const candidates = keywords.filter(
      (keyword) =>
        keyword.term !== correctTerm &&
        !sentence.includes(keyword.term) &&
        !overlaps(keyword.term, correctTerm),
    );
    const sameCategory = shuffle(candidates.filter((keyword) => termCategory(keyword.term) === category));
    const otherCategory = shuffle(candidates.filter((keyword) => termCategory(keyword.term) !== category));
    const picked = sameCategory.slice(0, count);
    if (picked.length < count) picked.push(...otherCategory.slice(0, count - picked.length));
    if (picked.length < count) return null;
    return picked.map((keyword) => keyword.term);
  }

  function makeFalseStatement(sentence) {
    let text = String(sentence || '')
      .trim()
      .replace(/[。.!！?？；;]+$/, '')
      .trim();
    if (!text) return '';

    // 已经是明显的否定表达时，不再叠加“不”，只考虑数字变换
    const alreadyNegative =
      /并非|不是|不属于|不包括|不包含|不能|不会|没有|不通过|不采用|不支持|不具有|不需要|不必|不可以|不必须|不是由/.test(
        text,
      );

    if (!alreadyNegative) {
      const copula = text.match(/(?<![但可而若要于就总只算凡不])是(?!否)/);
      if (copula && copula.index !== undefined) {
        return `${text.slice(0, copula.index)}不是${text.slice(copula.index + 1)}。`;
      }

      const replacements = [
        ['包括', '不包括'],
        ['包含', '不包含'],
        ['属于', '不属于'],
        ['采用', '不采用'],
        ['支持', '不支持'],
        ['具有', '不具有'],
        ['需要', '不需要'],
        ['必须', '不必'],
        ['可以', '不可以'],
        ['能够', '不能'],
        ['保证', '不保证'],
        ['适用于', '不适用于'],
        ['适合', '不适合'],
        ['提供', '不提供'],
        ['允许', '不允许'],
        ['通过', '不通过'],
        ['用于', '不用于'],
      ];
      let best = null;
      for (const [positive, negative] of replacements) {
        const index = text.indexOf(positive);
        if (index < 0) continue;
        if (!best || index < best.index || (index === best.index && positive.length > best.positive.length)) {
          best = { index, positive, negative };
        }
      }
      if (best) {
        return `${text.slice(0, best.index)}${best.negative}${text.slice(best.index + best.positive.length)}。`;
      }

      const byComposition = text.match(/由([^，。；]{1,20}?)(组成|构成|产生|决定)/);
      if (byComposition) {
        return text.replace('由', '不是由') + '。';
      }
    }

    const number = text.match(/\d+(?:\.\d+)?/);
    if (number && number.index !== undefined) {
      const raw = number[0];
      const value = Number(raw);
      if (Number.isFinite(value)) {
        const changed = raw.includes('.')
          ? (value + 0.5).toFixed(Math.min(2, (raw.split('.')[1] || '').length + 1)).replace(/\.?0+$/, '')
          : String(value + 1);
        const changedText = `${text.slice(0, number.index)}${changed}${text.slice(number.index + raw.length)}`;
        if (changedText !== text) return `${changedText}。`;
      }
    }

    return '';
  }

  function factIsJudgeWorthy(sentence) {
    if (sentence.length < 12) return false;
    if (/^(例如|比如|譬如|如图|如表|如下|见图)/.test(sentence)) return false;
    return true;
  }

  function generateFromLocalMaterial(input) {
    const material = String(input.material || '').trim();
    const requestedTypes = TYPE_ORDER.filter((type) => (input.types || TYPE_ORDER).includes(type));
    const fixedQuotas = normalizeTypeCounts(input.typeCounts, TYPE_ORDER);
    const types = fixedQuotas
      ? TYPE_ORDER.filter((type) => fixedQuotas[type] > 0)
      : requestedTypes;
    if (!types.length) {
      const error = new Error('请至少选择一种题型。');
      error.code = 'LOCAL_NO_TYPES';
      error.userMessage = error.message;
      throw error;
    }
    const fixedTotal = fixedQuotas
      ? types.reduce((sum, type) => sum + fixedQuotas[type], 0)
      : 0;
    if (fixedQuotas && fixedTotal > MAX_QUESTION_COUNT) {
      const error = new Error(`各题型数量合计不能超过 ${MAX_QUESTION_COUNT} 题。`);
      error.code = 'LOCAL_COUNT_LIMIT';
      error.userMessage = `各题型数量合计最多 ${MAX_QUESTION_COUNT} 题，请调低数量后再试。`;
      throw error;
    }
    const requestedCount = fixedQuotas
      ? Math.max(1, fixedTotal)
      : Math.max(1, Math.min(MAX_QUESTION_COUNT, Number(input.count) || 10));

    const sentences = extractSentences(material);
    if (sentences.length < 2) {
      const error = new Error('资料内容太少，至少需要两三句完整的陈述。');
      error.code = 'LOCAL_TOO_SHORT';
      error.userMessage =
        '这段资料太短了，至少需要两三句完整的陈述。可以再粘贴一些笔记或课文，并用「」标出重点词。';
      throw error;
    }

    const keywords = extractKeywords(sentences, material);
    if (keywords.length < 4) {
      const error = new Error('没有从资料中提取到足够的关键词。');
      error.code = 'LOCAL_TOO_FEW_TERMS';
      error.userMessage =
        '没有从资料中提取到足够的关键词。可以补充更完整的定义句，或用「」、**加粗**标出重要术语后再试。';
      throw error;
    }

    const facts = sentences
      .map((sentence, index) => ({
        sentence,
        index,
        terms: termsInSentence(sentence, keywords),
      }))
      .filter((fact) => fact.terms.length > 0 || factIsJudgeWorthy(fact.sentence));

    const shuffledFacts = shuffle(facts);
    const quotas = allocateTypes(requestedCount, types, fixedQuotas);
    const exactQuotas = Boolean(fixedQuotas);
    const allowedTypes = TYPE_ORDER.filter((type) => types.includes(type));
    const poolLimit = requestedCount + 4;

    function factsForType(type) {
      const typeIndex = allowedTypes.indexOf(type);
      const offset = facts.length
        ? Math.floor((facts.length * typeIndex) / Math.max(1, allowedTypes.length))
        : 0;
      return rotate(shuffledFacts, offset).filter((fact) =>
        type === 'judge' || type === 'multi' ? factIsJudgeWorthy(fact.sentence) : fact.terms.length > 0,
      );
    }

    const pools = { single: [], multi: [], judge: [], fill: [], essay: [] };
    const labels = { single: 'single', multi: 'multi', judge: 'judge', fill: 'fill', essay: 'essay' };

    // 每种题型、每句话最多取两个候选。先遍历完全部句子，再打乱候选顺序，
    // 否则题量较少时会被前几句话“吃满”，后面的资料永远轮不到。
    if (types.includes('fill')) {
      const orderedFacts = factsForType('fill');
      for (const fact of orderedFacts) {
        let made = 0;
        for (const keyword of rotate(fact.terms, fact.index % Math.max(1, fact.terms.length))) {
          if (made >= 2) break;
          const cloze = makeCloze(fact.sentence, keyword.term);
          pools.fill.push({
            type: 'fill',
            stem: `根据资料填空：${cloze}`,
            answer: [keyword.term],
            explanation: `原文：${fact.sentence}`,
            _sentence: fact.sentence,
            _concept: `${fact.index}|cloze|${keyword.term}`,
          });
          made += 1;
        }
      }
      pools.fill = shuffle(pools.fill);
    }

    if (types.includes('essay')) {
      const orderedFacts = factsForType('essay');
      for (const fact of orderedFacts) {
        const terms = [...new Set(fact.terms.map((item) => item.term).filter(Boolean))].slice(0, 4);
        if (!terms.length) continue;
        const topic = terms[0];
        const points = splitScore(10, terms.length);
        const keywords = terms.map((term, index) => ({
          text: term,
          alternatives: [],
          points: points[index],
        }));
        pools.essay.push({
          type: 'essay',
          stem: `根据资料，简述「${topic}」的相关要点。`,
          answer: fact.sentence,
          keywords,
          maxScore: points.reduce((sum, value) => sum + value, 0),
          explanation: `参考原文：${fact.sentence}`,
          _sentence: fact.sentence,
          _concept: `${fact.index}|essay|${topic}`,
        });
        if (pools.essay.length >= poolLimit + 2) break;
      }
      pools.essay = shuffle(pools.essay);
    }

    if (types.includes('single')) {
      const orderedFacts = factsForType('single');
      for (const fact of orderedFacts) {
        let made = 0;
        for (const keyword of rotate(fact.terms, fact.index % Math.max(1, fact.terms.length))) {
          if (made >= 2) break;
          const distractors = pickDistractors(keyword.term, fact.sentence, keywords, 3);
          if (!distractors) continue;
          const options = shuffle([keyword.term, ...distractors]);
          const answer = options.indexOf(keyword.term);
          pools.single.push({
            type: 'single',
            stem: `根据资料，选择最合适的一项填入横线：${makeCloze(fact.sentence, keyword.term)}`,
            options,
            answer,
            explanation: `原文：${fact.sentence}`,
            _sentence: fact.sentence,
            _concept: `${fact.index}|cloze|${keyword.term}`,
          });
          made += 1;
        }
      }
      pools.single = shuffle(pools.single);
    }

    if (types.includes('multi')) {
      const orderedFacts = factsForType('multi').filter((fact) => factIsJudgeWorthy(fact.sentence));
      const trueChoices = orderedFacts
        .filter((fact) => fact.sentence.length >= 10 && fact.sentence.length <= 160)
        .map((fact) => ({ text: fact.sentence, fact }));
      const falseChoices = orderedFacts
        .map((fact) => ({ text: makeFalseStatement(fact.sentence), fact }))
        .filter((item) => item.text && item.text.length >= 8 && item.text.length <= 160 && item.text !== item.fact.sentence);
      if (trueChoices.length >= 2 && falseChoices.length >= 2) {
        const seenCombinations = new Set();
        const maxCandidates = poolLimit + 8;
        const rounds = Math.max(trueChoices.length, falseChoices.length) * 3;
        for (let i = 0; i < rounds && pools.multi.length < maxCandidates; i += 1) {
          const firstTrue = trueChoices[i % trueChoices.length];
          const secondTrue = trueChoices[(i + 1) % trueChoices.length];
          const firstFalse = falseChoices[i % falseChoices.length];
          const secondFalse = falseChoices[(i + 1) % falseChoices.length];
          if (firstTrue.fact.index === secondTrue.fact.index) continue;
          const texts = [firstTrue.text, secondTrue.text, firstFalse.text, secondFalse.text];
          if (new Set(texts).size !== texts.length) continue;
          const combinationKey = `${firstTrue.fact.index}|${secondTrue.fact.index}|${firstFalse.fact.index}|${secondFalse.fact.index}`;
          if (seenCombinations.has(combinationKey)) continue;
          seenCombinations.add(combinationKey);
          const options = shuffle(texts);
          const answer = options
            .map((text, index) => (text === firstTrue.text || text === secondTrue.text ? index : -1))
            .filter((index) => index >= 0)
            .sort((a, b) => a - b);
          if (answer.length !== 2) continue;
          const topic = firstTrue.fact.terms?.[0]?.term || firstTrue.fact.sentence.slice(0, 12);
          pools.multi.push({
            type: 'multi',
            stem: `根据资料，围绕「${topic}」的内容，以下哪些说法是正确的？（多选）`,
            options,
            answer,
            explanation: `原文：${firstTrue.fact.sentence} ${secondTrue.fact.sentence} 其余选项与原文不符。`,
            _sentence: firstTrue.fact.sentence,
            _concept: `${firstTrue.fact.index}|${secondTrue.fact.index}|multi|${i}`,
          });
        }
        pools.multi = shuffle(pools.multi);
      }
    }

    if (types.includes('judge')) {
      const orderedFacts = factsForType('judge');
      const truePool = [];
      const falsePool = [];
      for (const fact of orderedFacts) {
        const trueStem = `根据资料判断：${fact.sentence}`;
        truePool.push({
          type: 'judge',
          stem: trueStem,
          answer: true,
          explanation: `原文：${fact.sentence}`,
          _sentence: fact.sentence,
          _concept: `${fact.index}|judge|true`,
        });
        const falseStatement = makeFalseStatement(fact.sentence);
        if (falseStatement) {
          falsePool.push({
            type: 'judge',
            stem: `根据资料判断：${falseStatement}`,
            answer: false,
            explanation: `原文：${fact.sentence}（题干说法与原文意思相反。）`,
            _sentence: fact.sentence,
            _concept: `${fact.index}|judge|false`,
          });
        }
      }
      const offset = Math.ceil(falsePool.length / 2);
      const rotatedFalse = rotate(falsePool, offset);
      for (let i = 0; i < Math.max(truePool.length, rotatedFalse.length); i += 1) {
        if (pools.judge.length >= poolLimit + 2) break;
        if (truePool[i]) pools.judge.push(truePool[i]);
        if (pools.judge.length >= poolLimit + 2) break;
        if (rotatedFalse[i]) pools.judge.push(rotatedFalse[i]);
      }
    }

    const chosen = [];
    const chosenObjects = new Set();
    const usedConcepts = new Set();
    const sentenceCounts = new Map();
    const judgeSentences = new Set();
    const maxPerSentence = 2;

    function canTake(candidate) {
      if (!candidate || chosenObjects.has(candidate)) return false;
      if (usedConcepts.has(candidate._concept)) return false;
      if ((sentenceCounts.get(candidate._sentence) || 0) >= maxPerSentence) return false;
      if (candidate.type === 'judge' && judgeSentences.has(candidate._sentence)) return false;
      return true;
    }

    function take(candidate) {
      chosen.push(candidate);
      chosenObjects.add(candidate);
      usedConcepts.add(candidate._concept);
      sentenceCounts.set(candidate._sentence, (sentenceCounts.get(candidate._sentence) || 0) + 1);
      if (candidate.type === 'judge') judgeSentences.add(candidate._sentence);
    }

    // 先满足各题型的配额
    for (const type of allowedTypes) {
      const need = quotas[type] || 0;
      let have = 0;
      for (const candidate of pools[type]) {
        if (have >= need || chosen.length >= requestedCount) break;
        if (!canTake(candidate)) continue;
        take(candidate);
        have += 1;
      }
    }

    // 指定了每种题型的数量时，不拿其他题型来凑数；只按原题数生成。
    if (!exactQuotas) {
      // 某种题型数量不足时，用其他题型的候选补齐
      let progressed = true;
      while (chosen.length < requestedCount && progressed) {
        progressed = false;
        for (const type of allowedTypes) {
          if (chosen.length >= requestedCount) break;
          const candidate = pools[type].find((item) => canTake(item));
          if (candidate) {
            take(candidate);
            progressed = true;
          }
        }
      }
    }

    if (!chosen.length) {
      const error = new Error('资料中的信息不足以生成题目。');
      error.code = 'LOCAL_NO_QUESTIONS';
      error.userMessage =
        '资料中的信息还不足以生成题目。可以粘贴包含定义、特点、步骤或例子的完整段落，并用「」标出关键词后再试。';
      throw error;
    }

    const questions = shuffle(chosen).map((candidate) => {
      const question = {
        type: labels[candidate.type] || candidate.type,
        stem: candidate.stem,
        answer: candidate.answer,
        explanation: candidate.explanation,
      };
      if (candidate.options) question.options = candidate.options;
      if (candidate.keywords) {
        question.keywords = candidate.keywords;
        question.maxScore = candidate.maxScore;
      }
      return question;
    });

    const fallbackTitle = extractTitle(material);
    const warning =
      questions.length < requestedCount
        ? `根据这段资料可以生成 ${questions.length} 道不重复的题目，少于你要求的 ${requestedCount} 道。`
        : '';

    return {
      title: fallbackTitle,
      subject: '本地资料',
      description: `从你提供的资料中提取关键句生成，共 ${questions.length} 道题。本地规则出题，建议对照原文核对。`,
      questions,
      requested: requestedCount,
      typeCounts: quotas,
      warning,
    };
  }

  function extractTitle(material) {
    const source = String(material || '');
    const explicitHeading = source
      .split(/\n/)
      .map((line) => line.trim())
      .find((line) => /^#{1,6}\s+\S/.test(line));
    if (explicitHeading) {
      return `${explicitHeading.replace(/^#{1,6}\s+/, '').trim().slice(0, 26)} · 题库`;
    }

    const definition = source.match(
      /(?:^|[。；\n])\s*([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,11})(?:是指|指的是|是一种|是一个)/,
    );
    if (definition) {
      const subject = normalizeTerm(definition[1]);
      if (subject) return `${subject} · 题库`;
    }

    const acronyms = [...new Set(source.match(/\b[A-Z][A-Z0-9+#-]{1,7}\b/g) || [])]
      .filter((word) => word.length >= 2)
      .slice(0, 2);
    if (acronyms.length) {
      return `${acronyms.join(' 与 ')} · 题库`;
    }

    const lines = source
      .split(/\n/)
      .map((line) => line.replace(/^[\s#>*\-•·]+/, '').trim())
      .filter((line) => line.length >= 4);
    const first = lines[0] || '资料练习题库';
    const cleaned = first.replace(/[。.!！?？；;：:]+$/, '');
    const short = cleaned.length > 22 ? `${cleaned.slice(0, 22)}…` : cleaned;
    return `${short} · 题库`;
  }

  globalThis.TilianGenerator = {
    allocateTypes,
    normalizeTypeCounts,
    extractSentences,
    extractKeywords,
    generateFromLocalMaterial,
    makeCloze,
    makeFalseStatement,
    normalizeTerm,
    shuffle,
  };
})();
