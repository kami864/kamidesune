/*
 * 题炼 · 题单 / 题库文件解析
 * 从上传文件提取出的文字中识别题目，保留原题干、选项、答案、解析和大题评分点。
 * 该文件不读写界面或浏览器存储，方便单独测试。
 */
(function () {
  'use strict';

  const TYPE_ORDER = ['single', 'multi', 'judge', 'fill', 'essay'];
  const TYPE_LABELS = {
    single: '单选题',
    multi: '多选题',
    judge: '判断题',
    fill: '填空题',
    essay: '大题',
  };
  const MAX_QUESTIONS = 500;
  const MAX_QUESTION_FIGURES = 4;
  const MAX_QUESTION_FORMULAS = 80;
  const MAX_FORMULA_DATA_URL_CHARS = 1200000;
  const MAX_QUESTION_FORMULA_CHARS = 5000000;
  const MAX_WARNINGS = 12;

  function emptyCounts() {
    return { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
  }

  function normalizeSource(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/\u3000/g, ' ')
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
      .split('\n')
      // 题干、选项、答案和解析保留原标点与全半角写法，只规范空白。
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n');
  }

  function cleanLine(text) {
    return String(text || '')
      .replace(/^[\s>*•·\-—]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function protectFormulaMarkers(text) {
    const markers = [];
    const protectedText = String(text || '').replace(
      /\[\[题炼公式:\d+(?:\|[\d.]+\|[\d.]+)?\]\]/g,
      (marker) => {
        const index = markers.push(marker) - 1;
        return `\uE000${index}\uE001`;
      },
    );
    return {
      text: protectedText,
      restore(value) {
        return String(value || '').replace(/\uE000(\d+)\uE001/g, (all, rawIndex) => markers[Number(rawIndex)] ?? all);
      },
    };
  }

  function normalizeKey(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[，。,.!?！？；;：:'"“”‘’（）()【】\[\]《》<>]/g, '');
  }

  function truncate(value, max) {
    const text = String(value || '').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
  }

  // ------------------------------------------------------------
  // 题型与分值
  // ------------------------------------------------------------
  function typeHintFromText(text) {
    const value = String(text || '').replace(/\s+/g, '');
    if (/多选|多项|不定项/.test(value)) return 'multi';
    if (/单选|单项/.test(value)) return 'single';
    if (/判断/.test(value)) return 'judge';
    if (/填空/.test(value)) return 'fill';
    if (/简答|解答|求解|论述|问答|主观|材料分析|综合题|计算题|计算分析|分析题|证明题|写作|作文|翻译|大题/.test(value)) return 'essay';
    if (/选择/.test(value)) return 'choice';
    return '';
  }

  // 题干里只有明确标注「（多选）」「【单选】」等才改变题型；
  // 题干正文中出现「判断」「选择」等普通词语不能当作题型依据。
  function embeddedTypeHint(text) {
    const source = String(text || '');
    const patterns = [
      /[【\[]\s*((?:单项选择|单选|多项选择|多选|不定项选择|判断|填空|简答|论述|问答|主观|材料分析|综合|计算|写作|作文|翻译)题?)\s*[】\]]/,
      /[（(]\s*((?:单项选择|单选|多项选择|多选|不定项选择|判断|填空|简答|论述|问答|主观|材料分析|综合|计算|写作|作文|翻译)题?)\s*[)）]/,
    ];
    for (const pattern of patterns) {
      const match = source.match(pattern);
      if (!match) continue;
      const type = typeHintFromText(match[1]);
      if (type && type !== 'choice') return type;
    }
    return '';
  }

  function parseSectionScore(text) {
    const match = String(text || '').match(/每(?:小)?题\s*(\d+(?:\.\d+)?)\s*分/);
    return match ? Number(match[1]) : 0;
  }

  function parseQuestionScore(text) {
    const value = String(text || '');
    const patterns = [
      /(?:本题|满分|总分|共)\s*(\d+(?:\.\d+)?)\s*分/,
      /(?:分值|得分)\s*[：:]\s*(\d+(?:\.\d+)?)\s*分?/,
      /[（(\[]\s*(\d+(?:\.\d+)?)\s*分\s*[）)\]]/,
    ];
    for (const pattern of patterns) {
      const match = value.match(pattern);
      if (match) return Number(match[1]);
    }
    return 0;
  }

  const SECTION_HEAD_RE =
    /^(?:第\s*[一二三四五六七八九十\d]+\s*(?:部分|大题|节)\s*[：:、.]?\s*|[一二三四五六七八九十]+\s*[、.．]\s*|[（(][一二三四五六七八九十]+[)）]\s*)(.{0,36})$/;
  const BARE_SECTION_RE =
    /^(?:(?:单项选择|单选|多项选择|多选|不定项选择|选择|判断|填空|简答|解答|求解|论述|问答|主观|材料分析|综合|计算|写作|作文|翻译)题?)(?:\s*[（(].*)?$/;

  function detectSectionLine(line) {
    if (!line || line.length > 80) return null;
    if (/^(?:\d{1,4}|[（(]\s*\d{1,4}\s*[)）])\s*[.、．)）]/.test(line)) return null;
    if (/[？?]\s*$/.test(line)) return null;
    let head = '';
    const matched = line.match(SECTION_HEAD_RE);
    if (matched) head = matched[1];
    else if (BARE_SECTION_RE.test(line) || BARE_SECTION_RE.test(line.replace(/\s+/g, ''))) head = line;
    if (!head) return null;
    const type = typeHintFromText(head);
    if (!type) return null;
    return { type, score: parseSectionScore(line) };
  }

  function detectTypeLine(line) {
    const match = line.match(/^(?:题型|类型)\s*[：:]\s*(.+)$/);
    if (!match) return null;
    const type = typeHintFromText(match[1]);
    return type ? { type, raw: match[1].trim() } : null;
  }

  // ------------------------------------------------------------
  // 行内标记：答案、解析、评分标准
  // ------------------------------------------------------------
  const ANSWER_RE =
    /^(?:[【\[]\s*)?(参考答案|正确答案|标准答案|答案)(?:\s*[】\]])?\s*[：:]?\s*(.*)$/;
  const EXPLANATION_RE =
    /^(?:[【\[]\s*)?(?:解析|详解|分析|点评|说明)(?:\s*[】\]])?\s*[：:]?\s*(.*)$/;
  const SCORING_RE =
    /^(?:[【\[]\s*)?(?:评分标准|评分要点|评分细则|评分说明|评分参考|给分点|得分点|采分点|阅卷要点|关键词|关键步骤)(?:\s*[】\]])?\s*[：:]?\s*(.*)$/;

  function parseMarkerLine(line) {
    let match = line.match(SCORING_RE);
    if (match) return { kind: 'scoring', content: match[1].trim() };
    match = line.match(ANSWER_RE);
    if (match) {
      const label = match[1];
      if (/^(?:解析|详解|分析|点评)/.test(match[2])) return { kind: 'explain', content: match[2].trim() };
      return { kind: 'answer', content: match[2].trim(), reference: /参考|标准/.test(label) };
    }
    match = line.match(EXPLANATION_RE);
    if (match) return { kind: 'explain', content: match[1].trim() };
    return null;
  }

  // 同一行里出现「答案：B 解析：……」时拆开处理。
  function splitInlineMarker(content, kind) {
    let text = String(content || '');
    const targets = [];
    if (kind === 'answer') {
      targets.push({ kind: 'explain', re: /(?:\s+|[；;。])(?:[【\[]\s*)?(?:解析|详解|分析|点评)(?:\s*[】\]])?\s*[：:]\s*/ });
      targets.push({ kind: 'scoring', re: /(?:\s+|[；;。])(?:[【\[]\s*)?(?:评分标准|评分要点|评分细则|评分说明|评分参考|给分点|得分点|采分点|阅卷要点|关键词|关键步骤)(?:\s*[】\]])?\s*[：:]\s*/ });
    }
    let earliest = null;
    for (const target of targets) {
      const match = target.re.exec(text);
      if (match && (!earliest || match.index < earliest.match.index)) earliest = { ...target, match };
    }
    if (!earliest) return { initial: text.trim(), tail: [] };
    const head = text.slice(0, earliest.match.index).trim();
    const tail = [{ kind: earliest.kind, content: text.slice(earliest.match.index + earliest.match[0].length).trim() }];
    return { initial: head, tail };
  }

  // ------------------------------------------------------------
  // 题号
  // ------------------------------------------------------------
  function parseQuestionStart(line) {
    const patterns = [
      { re: /^(?:第\s*)?(\d{1,4})\s*[.、．)）]\s*(.+)$/, style: 'plain' },
      { re: /^[（(]\s*(\d{1,4})\s*[)）]\s*(.+)$/, style: 'paren' },
      { re: /^[【\[]\s*(\d{1,4})\s*[】\]]\s*(.+)$/, style: 'bracket' },
    ];
    for (const pattern of patterns) {
      const match = line.match(pattern.re);
      if (!match) continue;
      const content = cleanLine(match[2]);
      if (!content) continue;
      // Word 表格里的「11．7%」「8．5%」等数值不是题号，避免被误拆成新题。
      if (/^\d+(?:[.,]\d+)*\s*[%％]?[。.]?$/.test(content)) continue;
      return { number: Number(match[1]), content, style: pattern.style };
    }
    return null;
  }

  function extractImageMarkers(line) {
    const source = String(line || '');
    if (!source.includes('[[题炼图片:')) return { text: source, ids: [] };
    const ids = [];
    const markerRe = /\[\[题炼图片:(\d+)\]\]/g;
    const text = source.replace(markerRe, (_, id) => {
      ids.push(Number(id));
      return ' ';
    });
    if (!ids.length) return { text: source, ids: [] };
    return { text: cleanLine(text), ids: [...new Set(ids)] };
  }

  // ------------------------------------------------------------
  // 集中答案区：题号范围 + 答案串，或「答案：」下面的编号答案
  // ------------------------------------------------------------
  function parseAnswerKeyLine(line) {
    const text = String(line || '').normalize('NFKC').trim();
    if (!text) return null;
    const rangeRe = /(\d{1,4})\s*[-~～—–至]\s*(\d{1,4})/g;
    const ranges = [...text.matchAll(rangeRe)];
    if (!ranges.length) return null;
    const answerMap = new Map();
    for (let i = 0; i < ranges.length; i += 1) {
      const match = ranges[i];
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end - start > 200) return null;
      const next = ranges[i + 1];
      const chunk = text.slice(match.index + match[0].length, next ? next.index : text.length);
      const letters = chunk.replace(/[\s,，;；、.．:：。]/g, '');
      if (!/^[A-Fa-f]+$/.test(letters) || letters.length !== end - start + 1) return null;
      for (let offset = 0; offset < letters.length; offset += 1) {
        answerMap.set(start + offset, letters[offset].toUpperCase());
      }
    }
    return answerMap.size ? answerMap : null;
  }

  function parseAnswerEntryStart(line) {
    const match = String(line || '').match(
      /^(\d{1,4})\s*[.．、]?\s*(?:参考答案|正确答案|标准答案|答案)\s*[：:]?\s*(.*)$/,
    );
    if (!match) return null;
    return { number: Number(match[1]), content: match[2].trim() };
  }

  function isStandaloneAnswerHeading(line) {
    return /^(?:[【\[]\s*)?(?:参考答案|正确答案|标准答案|答案)(?:\s*[】\]])?\s*[：:]?\s*$/.test(
      String(line || ''),
    );
  }

  function looksLikeNumberedAnswerBlock(lines, startIndex) {
    for (let index = startIndex; index < lines.length; index += 1) {
      const line = lines[index];
      if (!line) continue;
      return Boolean(parseAnswerEntryStart(line));
    }
    return false;
  }

  // ------------------------------------------------------------
  // 选项：支持一行一个，也支持 A. … B. … 挤在一行
  // ------------------------------------------------------------
  // 选项字母前允许是中文、空白或标点；A~F 后紧跟的分隔符用于识别连排选项。
  const OPTION_MARKER_RE = /(^|[^A-Za-z0-9])([A-Fa-fＡ-Ｆａ-ｆ])(?:\s*[.．、:：)）]\s*|\s+)/g;

  function matchOptionSegments(text) {
    const source = String(text || '');
    const matches = [];
    OPTION_MARKER_RE.lastIndex = 0;
    let match;
    while ((match = OPTION_MARKER_RE.exec(source))) {
      matches.push({
        letter: match[2].normalize('NFKC').toUpperCase(),
        markerStart: match.index + match[1].length,
        contentStart: match.index + match[0].length,
        matchIndex: match.index,
      });
    }
    return matches;
  }

  function parseOptionSegments(text) {
    const source = String(text || '');
    const matches = matchOptionSegments(source);
    if (!matches.length) return null;
    const letters = matches.map((item) => item.letter);
    if (new Set(letters).size !== letters.length) return null;
    for (let i = 1; i < letters.length; i += 1) {
      if (letters[i].charCodeAt(0) <= letters[i - 1].charCodeAt(0)) return null;
    }
    if (matches.length === 1 && matches[0].markerStart > 0) return null;
    const segments = matches
      .map((item, index) => {
        const end = index + 1 < matches.length ? matches[index + 1].markerStart : source.length;
        return cleanLine(source.slice(item.contentStart, end));
      })
      .filter(Boolean);
    if (!segments.length) return null;
    return {
      segments,
      letters,
      markerStart: matches[0].markerStart,
      firstMarkerMatchIndex: matches[0].matchIndex,
    };
  }

  function splitInlineOptions(text) {
    const source = String(text || '');
    const parsed = parseOptionSegments(source);
    if (!parsed || parsed.letters[0] !== 'A' || parsed.segments.length < 2) {
      return { stem: cleanLine(source), options: [] };
    }
    const stem = cleanLine(source.slice(0, parsed.markerStart));
    if (!stem) return { stem: cleanLine(source), options: [] };
    return { stem, options: parsed.segments };
  }

  // ------------------------------------------------------------
  // 答案归一化
  // ------------------------------------------------------------
  function parseChoiceLetters(text, optionCount) {
    const value = String(text || '').normalize('NFKC').toUpperCase().trim();
    let letters = [];
    const prefix = value.match(/^[（(【\[]?\s*([A-F](?:\s*[,，、;；/]?\s*[A-F])*)/);
    if (prefix) letters = prefix[1].match(/[A-F]/g) || [];
    if (!letters.length) {
      const stated = value.match(/(?:选|为|是|应为|应是)\s*[：:]?\s*([A-F](?:\s*[,，、;；/]?\s*[A-F])*)/);
      if (stated) letters = stated[1].match(/[A-F]/g) || [];
    }
    if (!letters.length && value.length <= 24 && !/[A-Z]{3,}/.test(value)) {
      letters = value.match(/[A-F]/g) || [];
    }
    const unique = [...new Set(letters)].filter((letter) => letter.charCodeAt(0) - 65 < optionCount);
    return unique.sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
  }

  function parseJudgeText(text) {
    const value = String(text || '')
      .normalize('NFKC')
      .trim()
      .replace(/^[（(【\[]+/, '')
      .replace(/[）)】\]]+$/, '')
      .replace(/[。.!！?？\s]+$/g, '')
      .trim()
      .toLowerCase();
    if (['true', 't', 'yes', 'y', '1', '对', '正确', '是', '√', '✓', 'right', 'correct'].includes(value)) return true;
    if (['false', 'f', 'no', 'n', '0', '错', '错误', '否', '×', '✗', 'x', 'wrong', 'incorrect'].includes(value)) return false;
    return null;
  }

  function splitFillAnswers(text) {
    const protectedText = protectFormulaMarkers(text);
    const pieces = protectedText.text
      .split(/\n|[；;|]|(?:\s*或\s*)/)
      .map((item) => protectedText.restore(item))
      .map((item) => cleanLine(item).replace(/^[：:]\s*/, ''))
      .filter(Boolean);
    return [...new Set(pieces)].slice(0, 8);
  }

  // ------------------------------------------------------------
  // 大题评分点
  // ------------------------------------------------------------
  function allocatePoints(total, count) {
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

  function cleanKeyword(text) {
    let value = String(text || '')
      .replace(/^(?:[（(]?\s*\d{1,2}\s*[)）、.．]\s*)/, '')
      .replace(/^[①-⑩]\s*/, '')
      .replace(/^(?:答出|答到|写出|提到|包含|说明|指出|给出|讲到|强调)\s*/, '')
      .replace(/\s*(?:得|给|计|占)?\s*\d+(?:\.\d+)?\s*分\s*$/g, '')
      .replace(/\s*(?:各|共|满分|总分)\s*\d+(?:\.\d+)?\s*分\s*$/g, '')
      .replace(/^[“”"'‘’《》]+|[“”"'‘’《》]+$/g, '')
      .replace(/^[：:，,。；;、\-\s]+|[：:，,。；;、\-\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (value.length > 80) value = `${value.slice(0, 80)}…`;
    return value;
  }

  function splitScoringItems(text) {
    let source = String(text || '')
      .replace(/(?:^|\n)\s*(?:\d{1,2}|[一二三四五六七八九十]+)\s*[.、．)）]\s*/g, '\n')
      .replace(/(?:^|\n)\s*[（(]\s*\d{1,2}\s*[)）]\s*/g, '\n')
      .replace(/\r/g, '\n');
    const pieces = [];
    const push = (value) => {
      const cleaned = cleanLine(value);
      if (cleaned) pieces.push(cleaned);
    };
    for (const chunk of source.split(/\n|[；;]|→|->/)) {
      const trimmed = cleanLine(chunk);
      if (!trimmed) continue;
      // 关键词清单常见用顿号 / 逗号分隔；长句内部的逗号不拆。
      const tokens = trimmed.split(/[、，,]/).map((item) => cleanLine(item)).filter(Boolean);
      if (tokens.length > 1 && tokens.every((item) => item.length <= 24)) {
        tokens.forEach(push);
      } else {
        push(trimmed);
      }
    }
    return pieces;
  }

  function parseScoringKeywords(text, scoreHint) {
    let source = String(text || '').trim();
    let perPoint = 0;
    const perPatterns = [
      /每(?:点|项|个|空|答对一点|答对一项|答出一项|答对一个|写出一点|写出一点)?\s*(\d+(?:\.\d+)?)\s*分/g,
      /各\s*(\d+(?:\.\d+)?)\s*分/g,
    ];
    for (const pattern of perPatterns) {
      let match;
      while ((match = pattern.exec(source))) {
        const value = Number(match[1]);
        if (value > 0 && (!perPoint || value > perPoint)) perPoint = value;
      }
      source = source.replace(pattern, ' ');
    }
    // 去掉「满分 10 分」「共 10 分」等总分说明，避免被当成评分点。
    source = source.replace(/(?:本题|满分|总分|共)\s*\d+(?:\.\d+)?\s*分/g, ' ');

    const rawPieces = splitScoringItems(source);
    const items = [];
    const seen = new Set();
    for (const piece of rawPieces) {
      let points = 0;
      const pointMatch = piece.match(/(\d+(?:\.\d+)?)\s*分/);
      if (pointMatch) points = Number(pointMatch[1]);
      let textPart = piece.replace(/[（(\[]?\s*\d+(?:\.\d+)?\s*分\s*[）)\]]?/g, ' ').replace(/\s+/g, ' ').trim();
      const keyword = cleanKeyword(textPart);
      if (!keyword) continue;
      const key = normalizeKey(keyword);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      items.push({ text: keyword, points, alternatives: [] });
      if (items.length >= 8) break;
    }

    if (!items.length) {
      const fallback = cleanKeyword(source);
      if (fallback) items.push({ text: fallback, points: 0, alternatives: [] });
    }
    if (!items.length) return { keywords: [], maxScore: 0 };

    let explicitSum = 0;
    let filledPerPoint = false;
    for (const item of items) {
      if (item.points > 0) explicitSum += item.points;
      else if (perPoint > 0) {
        item.points = perPoint;
        explicitSum += perPoint;
        filledPerPoint = true;
      }
    }
    const missing = items.filter((item) => !(item.points > 0));
    const hint = Number(scoreHint) > 0 ? Number(scoreHint) : 0;
    if (missing.length) {
      const target = Math.max(hint || 10, explicitSum + missing.length);
      const remaining = Math.max(missing.length, target - explicitSum);
      const allocated = allocatePoints(remaining, missing.length);
      missing.forEach((item, index) => {
        item.points = allocated[index];
      });
    }
    // 保留整数分；如果资料里写了 0.5 分，四舍五入到至少 1 分。
    for (const item of items) item.points = Math.max(1, Math.round(item.points));
    const keywords = items.map((item) => ({
      text: item.text,
      alternatives: item.alternatives,
      points: item.points,
    }));
    const maxScore = keywords.reduce((sum, item) => sum + item.points, 0);
    return { keywords, maxScore };
  }

  function splitAnswerClauses(text) {
    const pieces = [];
    const push = (value) => {
      const cleaned = cleanKeyword(value);
      if (cleaned) pieces.push(cleaned);
    };
    const protectedText = protectFormulaMarkers(text);
    for (const chunk of protectedText.text.split(/\n|｜|\||→|->|。|！|？|!|\?|；|;/)) {
      for (const part of chunk.split(/[，,]/)) push(protectedText.restore(part));
    }
    return pieces;
  }

  function deriveKeywordsFromAnswer(answer, scoreHint) {
    const clauses = [];
    const seen = new Set();
    for (const item of splitAnswerClauses(answer)) {
      let text = item.replace(/^(?:答|参考答案|答案)\s*[：:]\s*/, '').trim();
      if (text.length > 80) text = truncate(text, 80);
      const key = normalizeKey(text);
      if (text.length < 2 || !key || seen.has(key)) continue;
      seen.add(key);
      clauses.push({ text, alternatives: [], points: 0 });
      if (clauses.length >= 8) break;
    }
    if (!clauses.length) {
      const fallback = cleanKeyword(answer);
      if (fallback) clauses.push({ text: fallback, alternatives: [], points: 0 });
    }
    if (!clauses.length) return { keywords: [], maxScore: 0 };
    const target = Math.max(clauses.length, Math.round(Number(scoreHint) || 10));
    const allocated = allocatePoints(target, clauses.length);
    clauses.forEach((item, index) => {
      item.points = allocated[index];
    });
    return { keywords: clauses, maxScore: clauses.reduce((sum, item) => sum + item.points, 0) };
  }

  // ------------------------------------------------------------
  // 单题组装
  // ------------------------------------------------------------
  function looksLikeEssayPrompt(stem) {
    return (
      /^(?:请)?(?:简答|简述|论述|试述|回答|说明|分析|比较|评价|列举|为什么|如何|怎样|试分析|试说明|阐述)/.test(stem) ||
      /(?:简答|论述|大题|主观题|材料分析|综合题|计算题)/.test(stem)
    );
  }

  function looksLikeJudgePrompt(stem) {
    return /(?:判断|判断题)/.test(stem) || /[（(]\s*[)）]\s*$/.test(stem);
  }

  function applyInlineFormulas(question, formulaRegistry) {
    if (!question) return question;
    const registry = formulaRegistry instanceof Map ? formulaRegistry : new Map();
    const formulas = [];
    const keys = new Map();
    let totalChars = 0;
    const replace = (value) =>
      String(value ?? '').replace(/\[\[题炼公式:(\d+)(?:\|([\d.]+)\|([\d.]+))?\]\]/g, (all, rawId, rawWidth, rawHeight) => {
        const id = Number(rawId);
        const entry = registry.get(id);
        if (!entry) return '';
        const markerWidth = Number(rawWidth);
        const markerHeight = Number(rawHeight);
        const width = Math.max(
          4,
          Math.min(1200, Number.isFinite(markerWidth) && markerWidth > 0 ? markerWidth : Number(entry.width) || 160),
        );
        const height = Math.max(
          4,
          Math.min(1200, Number.isFinite(markerHeight) && markerHeight > 0 ? markerHeight : Number(entry.height) || 40),
        );
        const source = String(entry.dataUrl || '');
        if (!/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(source)) return '';
        if (source.length > MAX_FORMULA_DATA_URL_CHARS) return '';
        const key = `${source}|${width}|${height}`;
        if (keys.has(key)) return `[[公式:${keys.get(key)}]]`;
        if (formulas.length >= MAX_QUESTION_FORMULAS || totalChars + source.length > MAX_QUESTION_FORMULA_CHARS) return '';
        const index = formulas.length;
        formulas.push({ dataUrl: source, width, height, alt: '公式' });
        keys.set(key, index);
        totalChars += source.length;
        return `[[公式:${index}]]`;
      });

    question.stem = replace(question.stem);
    if (Array.isArray(question.options)) question.options = question.options.map(replace);
    if (Array.isArray(question.answer)) question.answer = question.answer.map(replace);
    else if (typeof question.answer === 'string') question.answer = replace(question.answer);
    if (typeof question.explanation === 'string') question.explanation = replace(question.explanation);
    if (Array.isArray(question.keywords)) {
      for (const keyword of question.keywords) {
        if (!keyword || typeof keyword !== 'object') continue;
        if (typeof keyword.text === 'string') keyword.text = replace(keyword.text);
        if (Array.isArray(keyword.alternatives)) keyword.alternatives = keyword.alternatives.map(replace);
      }
    }
    if (formulas.length) question.formulas = formulas;
    return question;
  }

  function isScoringStepLine(line) {
    return (
      /[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]/.test(line) ||
      /(?:得|给|计)\s*\d+(?:\.\d+)?\s*分/.test(line) ||
      /^(?:评分标准|评分要点|关键词|关键步骤)\s*[：:]/.test(line)
    );
  }

  function looksLikeQuestionLine(content) {
    return (
      /[？?]\s*$/.test(content) ||
      /_{2,}/.test(content) ||
      /^(?:请)?(?:简答|简述|论述|试述|回答|说明|分析|比较|评价|列举|为什么|如何|怎样)/.test(content)
    );
  }

  function buildQuestion(current, sectionType, sectionScore, formulaRegistry) {
    const stem = cleanLine(current.stemLines.join(' '));
    if (!stem) return { error: '缺少题干' };
    const answerText = current.answerLines.join(' ').trim();
    if (!answerText) return { error: '缺少答案' };
    const explanation = current.explanationLines.join(' ').trim();
    const scoringText = current.scoringLines.join(' ').trim();
    let options = current.options.map(cleanLine).filter(Boolean);
    const figures = (current.figures || [])
      .map((item) => (typeof item === 'string' ? item : item?.dataUrl))
      .filter((item) => typeof item === 'string' && item.startsWith('data:image/'))
      .slice(0, MAX_QUESTION_FIGURES);
    const embeddedHint = current.embeddedHint || embeddedTypeHint(stem);
    const hint = embeddedHint || sectionType || '';
    if (!options.length && figures.length && ['choice', 'single', 'multi'].includes(hint)) {
      const figureLetters = parseChoiceLetters(answerText, 6);
      const highestIndex = figureLetters.reduce((max, letter) => Math.max(max, letter.charCodeAt(0) - 65), 3);
      const optionCount = Math.min(6, Math.max(4, highestIndex + 1));
      options = Array.from({ length: optionCount }, (_, index) => `图 ${String.fromCharCode(65 + index)}`);
    }
    const choiceLetters = parseChoiceLetters(answerText, Math.min(options.length, 6));
    const scoreHint = parseQuestionScore(stem) || sectionScore || parseQuestionScore(scoringText) || parseQuestionScore(answerText);

    let type = '';
    let answer = null;
    let keywords = [];
    let maxScore = 0;

    if (options.length >= 2) {
      if (!['single', 'multi', 'choice', ''].includes(hint)) return { error: '题型与选项不匹配' };
      const indexes = choiceLetters.map((letter) => letter.charCodeAt(0) - 65);
      if (!indexes.length) return { error: '无法识别选择题答案' };
      if (indexes.some((index) => index >= options.length)) return { error: '答案超出选项范围' };
      if (indexes.length >= 2) {
        if (options.length < 3 || indexes.length >= options.length) return { error: '多选题答案无效' };
        type = 'multi';
        answer = indexes;
      } else {
        type = 'single';
        answer = indexes[0];
      }
    } else if (hint === 'judge') {
      const judge = parseJudgeText(answerText);
      if (judge === null) return { error: '无法识别判断题答案' };
      type = 'judge';
      answer = judge;
    } else if (hint === 'fill') {
      const answers = splitFillAnswers(answerText);
      if (!answers.length) return { error: '填空题缺少答案' };
      type = 'fill';
      answer = answers;
    } else if (hint === 'essay') {
      type = 'essay';
    } else if (hint === 'single' || hint === 'multi' || hint === 'choice') {
      return { error: '选择题缺少有效选项' };
    } else {
      const judge = parseJudgeText(answerText);
      const essayLike = looksLikeEssayPrompt(stem) || current.reference || scoringText.length > 0 || answerText.length >= 16;
      if (judge !== null && (looksLikeJudgePrompt(stem) || !/_{2,}/.test(stem)) && !essayLike) {
        type = 'judge';
        answer = judge;
      } else if (scoringText.length > 0 || current.reference || essayLike) {
        type = 'essay';
      } else if (/_{2,}/.test(stem)) {
        type = 'fill';
        answer = splitFillAnswers(answerText);
        if (!answer.length) return { error: '填空题缺少答案' };
      } else {
        type = 'fill';
        answer = splitFillAnswers(answerText);
        if (!answer.length) return { error: '填空题缺少答案' };
      }
    }

    if (type === 'essay') {
      let scoring = parseScoringKeywords(scoringText, scoreHint);
      let scoringWarning = '';
      if (!scoring.keywords.length) {
        scoring = deriveKeywordsFromAnswer(answerText, scoreHint);
        scoringWarning = '未提供评分关键词，已按参考答案拆分评分点';
      }
      if (!scoring.keywords.length) return { error: '大题缺少参考答案或评分点' };
      keywords = scoring.keywords;
      maxScore = scoring.maxScore;
      answer = answerText;
      const question = {
        type: 'essay',
        stem,
        answer,
        keywords,
        maxScore,
        explanation: explanation || (scoringText ? `评分参考：${truncate(scoringText, 500)}` : '暂无解析。'),
      };
      if (figures.length) question.figures = figures;
      return { question: applyInlineFormulas(question, formulaRegistry), scoringWarning };
    }

    const question = {
      type,
      stem,
      answer,
      explanation: explanation || '暂无解析。',
    };
    if (type === 'single' || type === 'multi') question.options = options.slice(0, 6);
    if (figures.length) question.figures = figures;
    return { question: applyInlineFormulas(question, formulaRegistry), scoringWarning: '' };
  }

  function stripUnderlineMarkers(value) {
    return String(value ?? '').replace(/\[\[u\]\]|\[\[\/u\]\]/g, '');
  }

  function splitExamSections(lines) {
    const sections = [];
    let preamble = [];
    let current = null;
    for (const rawLine of lines) {
      const line = stripUnderlineMarkers(rawLine);
      const section = detectSectionLine(line);
      if (section) {
        current = { heading: line, type: section.type, lines: [] };
        sections.push(current);
        continue;
      }
      if (current) current.lines.push(rawLine);
      else preamble.push(rawLine);
    }
    return { preamble, sections };
  }

  function extractUnderlinedAnswer(line) {
    const start = line.indexOf('[[u]]');
    const closing = line.lastIndexOf('[[/u]]');
    if (start < 0 || closing < start) return null;
    const end = closing + '[[/u]]'.length;
    const span = line
      .slice(start, end)
      .replace(/\[\[u\]\]|\[\[\/u\]\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[\s，,。；;：:、]+|[\s，,。；;：:、]+$/g, '');
    if (!span) return null;
    return { start, end, answer: span };
  }

  function splitEmbeddedChoiceOptions(line) {
    const source = cleanLine(line);
    const markerRe = /(?<![A-Za-z0-9])(?:[（(]\s*([A-Fa-f])\s*[)）]|([A-Fa-f])\s*[.．、:：)）])\s*/g;
    const matches = [];
    let match;
    while ((match = markerRe.exec(source))) matches.push({ index: match.index, contentStart: markerRe.lastIndex });
    if (!matches.length) return [];
    return matches
      .map((item, index) => cleanLine(source.slice(item.contentStart, index + 1 < matches.length ? matches[index + 1].index : source.length)))
      .filter(Boolean);
  }

  function preprocessEmbeddedAnswerExam(source) {
    if (!source.includes('[[u]]')) return null;
    const lines = source.split('\n');
    const { preamble, sections } = splitExamSections(lines);
    const output = [...preamble.map(stripUnderlineMarkers)];
    let warnings = [];
    let changed = false;

    for (const section of sections) {
      output.push(section.heading);
      if (section.type === 'single' || section.type === 'multi' || section.type === 'choice') {
        let pendingAnswer = '';
        let haveQuestion = false;
        let optionSegments = [];
        const flush = () => {
          if (!haveQuestion) return;
          for (let index = 0; index < Math.min(6, optionSegments.length); index += 1) {
            output.push(`${String.fromCharCode(65 + index)}．${optionSegments[index]}`);
          }
          if (pendingAnswer) {
            output.push(`答案：${pendingAnswer}`);
            pendingAnswer = '';
          }
          optionSegments = [];
          haveQuestion = false;
        };
        for (const rawLine of section.lines) {
          const line = stripUnderlineMarkers(rawLine);
          if (!line) continue;
          const start = parseQuestionStart(line);
          if (start) {
            flush();
            haveQuestion = true;
            const answerMatch = start.content.match(/[（(]\s*([A-Fa-f])\s*[)）]/);
            if (answerMatch) {
              pendingAnswer = answerMatch[1].toUpperCase();
              output.push(`${start.number}．${start.content.replace(answerMatch[0], '（ ）')}`);
              changed = true;
            } else {
              output.push(line);
            }
            continue;
          }
          if (!haveQuestion) continue;
          const segments = splitEmbeddedChoiceOptions(line);
          if (segments.length) optionSegments.push(...segments);
          else if (optionSegments.length && !/^答案[：:]/.test(line)) {
            optionSegments[optionSegments.length - 1] = `${optionSegments[optionSegments.length - 1]} ${line}`.trim();
          }
        }
        flush();
        continue;
      }
      if (section.type === 'fill') {
        for (const rawLine of section.lines) {
          const line = stripUnderlineMarkers(rawLine);
          if (!parseQuestionStart(line)) {
            output.push(line);
            continue;
          }
          const underlined = extractUnderlinedAnswer(rawLine);
          if (!underlined) {
            output.push(line);
            continue;
          }
          const prefix = rawLine.slice(0, underlined.start);
          const suffix = rawLine.slice(underlined.end);
          const stem = stripUnderlineMarkers(`${prefix}____${suffix}`)
            .replace(/\s+/g, ' ')
            .trim();
          output.push(stem);
          output.push(`答案：${underlined.answer}`);
          changed = true;
        }
        continue;
      }
      if (section.type === 'essay') {
        const questionBlocks = [];
        let block = null;
        for (const rawLine of section.lines) {
          const line = stripUnderlineMarkers(rawLine);
          const start = parseQuestionStart(line);
          if (start) {
            if (block) questionBlocks.push(block);
            block = { number: start.number, lines: [line] };
          } else if (block) {
            block.lines.push(line);
          }
        }
        if (block) questionBlocks.push(block);
        for (const item of questionBlocks) {
          let split = 1;
          while (split < item.lines.length) {
            const line = item.lines[split];
            if (parseQuestionScore(line) > 0) break;
            const plain = stripUnderlineMarkers(cleanLine(line));
            const stillQuestion =
              /^[（(]\s*\d+\s*[)）]/.test(plain) ||
              /^当.*为何值/.test(plain) ||
              /^(?:求出|求|矩阵|证明|判断|讨论|试)/.test(plain);
            if (!stillQuestion) break;
            split += 1;
          }
          const answerLines = item.lines.slice(split);
          if (!answerLines.length) {
            warnings.push(`第 ${item.number} 题没有找到参考答案，已跳过。`);
            continue;
          }
          output.push(...item.lines.slice(0, split));
          output.push(`答案：${answerLines.join(' ')}`);
          changed = true;
        }
        continue;
      }
      output.push(...section.lines.map(stripUnderlineMarkers));
    }
    return changed ? { source: output.join('\n'), warnings } : null;
  }

  function chineseNumeralToNumber(value) {
    const text = String(value || '').trim();
    if (/^\d+$/.test(text)) return Number(text);
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (text === '十') return 10;
    if (/^[一二三四五六七八九十]+$/.test(text)) {
      const tenIndex = text.indexOf('十');
      if (tenIndex < 0) return digits[text] || 0;
      const tens = tenIndex === 0 ? 1 : digits[text[tenIndex - 1]] || 0;
      const ones = tenIndex + 1 < text.length ? digits[text[tenIndex + 1]] || 0 : 0;
      return tens * 10 + ones;
    }
    return Number(text) || 0;
  }

  function highMathPaperHeading(line) {
    const compact = stripUnderlineMarkers(line).replace(/\s+/g, '');
    if (!compact || compact.length > 70) return null;
    const answer = /参考答案$/.test(compact);
    const base = answer ? compact.replace(/参考答案$/, '') : compact;
    const match = base.match(/^(.*?)(?:模拟)?试卷([一二三四五六七八九十\d]+)$/);
    if (!match) return null;
    const setNumber = chineseNumeralToNumber(match[2]);
    if (!setNumber) return null;
    return { setNumber, answer, title: compact };
  }

  function highMathSectionHeading(line) {
    const source = stripUnderlineMarkers(line)
      .replace(/觧/g, '解')
      .replace(
        /^\d{1,2}\s*[、.．]\s*(?=(?:填空题|选择题|判断题|计算题|解答题|简答题|证明题|求解题?)\s*[：:（(])/,
        '',
      )
      .trim();
    if (!source || source.length > 500) return null;
    if (/^(?:得分|阅卷人|评卷人|复核人|总分)$/.test(source)) return null;
    let rest = '';
    let chinesePrefix = false;
    let matched = source.match(/^([一二三四五六七八九十]+)\s*[、.．]\s*(.*)$/);
    if (matched) {
      rest = matched[2];
      chinesePrefix = true;
    }
    else {
      matched = source.match(/^(填空题|选择题|判断题|计算题|解答题|简答题|证明题|求解题?)\s*([：:].*)$/);
      if (!matched) return null;
      rest = source;
    }
    const protectedRest = protectFormulaMarkers(rest);
    const colonIndex = protectedRest.text.search(/[：:]/);
    const heading = colonIndex >= 0 && colonIndex <= 40 ? protectedRest.restore(protectedRest.text.slice(0, colonIndex)) : rest;
    const inline =
      colonIndex >= 0 && colonIndex <= 40
        ? protectedRest.restore(protectedRest.text.slice(colonIndex + 1)).trim()
        : '';
    if (!(/^解/.test(heading) || /填空|选择|判断|计算|解答|简答|证明|求解|微分方程|级数|积分|求导/.test(heading))) {
      // 答案区有时把「三．」和第一条答案写在同一行，例如「三．1. 解：…」。
      if (chinesePrefix && (!rest.trim() || /^\d/.test(rest.trim()) || /^\[\[题炼公式:/.test(rest.trim()))) {
        return { type: 'essay', inline: rest.trim() };
      }
      return null;
    }
    let type = typeHintFromText(heading);
    if (!type && (/^解/.test(heading) || /计算|解答|求解|证明|微分方程|级数|积分|求导/.test(heading))) type = 'essay';
    if (!type) return null;
    return { type, inline };
  }

  function splitHighMathSections(lines) {
    const sections = [];
    let current = null;
    for (const rawLine of lines) {
      const line = stripUnderlineMarkers(rawLine).trim();
      const heading = highMathSectionHeading(line);
      if (heading) {
        current = { type: heading.type, lines: heading.inline ? [heading.inline] : [] };
        sections.push(current);
        continue;
      }
      if (current && line) current.lines.push(line);
    }
    return sections;
  }

  function formulaTextForMeta(formulaMeta, id) {
    const entry = formulaMeta.get(Number(id));
    if (!entry) return '';
    if (Array.isArray(entry.textParts) && entry.textParts.length) return entry.textParts.join('');
    return '';
  }

  function replaceFormulaLabelTokens(line, formulaMeta) {
    return String(line || '').replace(
      /\[\[题炼公式:(\d+)(?:\|[\d.]+\|[\d.]+)?\]\]/g,
      (all, rawId, offset, whole) => {
        const text = formulaTextForMeta(formulaMeta, rawId).replace(/\s+/g, '');
        if (/^\d{1,2}$/.test(text) && /^\s*[、.．；;]/.test(whole.slice(offset + all.length))) return text;
        return all;
      },
    );
  }

  function replaceFormulaTokensWithText(line, formulaMeta) {
    return String(line || '').replace(
      /\[\[题炼公式:(\d+)(?:\|[\d.]+\|[\d.]+)?\]\]/g,
      (all, rawId) => formulaTextForMeta(formulaMeta, rawId),
    );
  }

  function splitSequentialNumberedEntries(text, maxCount = 60) {
    const source = String(text || '');
    const markerRe = /(?<!\d)(\d{1,2})\s*[、.．]\s*/g;
    const labels = [];
    let match;
    while ((match = markerRe.exec(source)) && labels.length < maxCount) {
      const before = match.index > 0 ? source[match.index - 1] : '';
      if (before && !/[\s；;，,、\]\[]/.test(before)) continue;
      const number = Number(match[1]);
      if (number !== labels.length + 1) continue;
      labels.push({ number, start: match.index, contentStart: markerRe.lastIndex });
    }
    const entries = [];
    for (let index = 0; index < labels.length; index += 1) {
      const label = labels[index];
      const end = index + 1 < labels.length ? labels[index + 1].start : source.length;
      const raw = source
        .slice(label.contentStart, end)
        .replace(/^[\s，,；;]+|[\s，,；;]+$/g, '')
        .trim();
      entries.push({ number: label.number, raw });
    }
    return entries;
  }

  function countHighMathQuestionStarts(section, formulaMeta) {
    const numbers = new Set();
    for (const rawLine of section.lines) {
      const line = replaceFormulaLabelTokens(rawLine, formulaMeta);
      const start = parseQuestionStart(line);
      if (start && (start.style === 'plain' || ['fill', 'single', 'multi', 'choice'].includes(section.type))) {
        numbers.add(start.number);
      }
      if (section.type === 'essay') {
        const protectedLine = protectFormulaMarkers(line);
        for (const match of protectedLine.text.matchAll(/\s+(\d{1,2})\s*[、.．]\s*/g)) {
          numbers.add(Number(match[1]));
        }
      }
    }
    return numbers.size;
  }

  function insertEmbeddedFormulaAnswerLabel(text, formulaMeta, labelNumber) {
    const pattern = new RegExp(`^${labelNumber}\\s*[、.．]`);
    return String(text || '').replace(
      /\[\[题炼公式:(\d+)(?:\|[\d.]+\|[\d.]+)?\]\]/g,
      (all, rawId) => {
        const parts = formulaMeta.get(Number(rawId))?.textParts;
        if (Array.isArray(parts) && parts.some((part) => pattern.test(String(part).trim()))) {
          return `${labelNumber}．${all}`;
        }
        return all;
      },
    );
  }

  function extractHighMathAnswerMap(section, formulaMeta, hint) {
    const normalized = section.lines.map((line) => replaceFormulaLabelTokens(line, formulaMeta));
    const map = new Map();
    if (section.type === 'single' || section.type === 'multi' || section.type === 'choice') {
      const plain = replaceFormulaTokensWithText(normalized.join(' '), formulaMeta);
      let letters = (plain.match(/[A-F]/g) || []).map((letter) => letter.toUpperCase());
      if (hint > 0) letters = letters.slice(0, hint);
      for (let index = 0; index < letters.length; index += 1) {
        map.set(index + 1, { raw: letters[index], letters: [letters[index]] });
      }
      return map;
    }
    if (section.type === 'fill') {
      const entries = splitSequentialNumberedEntries(normalized.join('\n'), hint > 0 ? hint : 30);
      for (const entry of entries) {
        if (entry.raw) map.set(entry.number, { raw: entry.raw });
      }
      return map;
    }
    let answerText = normalized.join('\n');
    let entries = splitSequentialNumberedEntries(answerText, 60);
    if (hint > entries.length) {
      for (let attempt = 0; attempt < hint && entries.length < hint; attempt += 1) {
        const expected = entries.length + 1;
        const updated = insertEmbeddedFormulaAnswerLabel(answerText, formulaMeta, expected);
        if (updated === answerText) break;
        answerText = updated;
        entries = splitSequentialNumberedEntries(answerText, 60);
      }
    }
    for (const entry of entries) {
      if (entry.raw) map.set(entry.number, { raw: entry.raw });
    }
    if (!map.size && hint > 0) {
      const joined = answerText;
      const tokens = Array.from(joined.matchAll(/\[\[题炼公式:\d+(?:\|[\d.]+\|[\d.]+)?\]\]/g)).map((item) => item[0]);
      if (tokens.length === hint) {
        tokens.forEach((raw, index) => map.set(index + 1, { raw }));
      } else {
        const cleanLines = joined
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        if (cleanLines.length === hint) cleanLines.forEach((raw, index) => map.set(index + 1, { raw }));
      }
    }
    return map;
  }

  function splitHighMathQuestionBlocks(section, expectedCount, formulaMeta) {
    let normalized = section.lines
      .map((line) => replaceFormulaLabelTokens(line, formulaMeta).trim())
      .filter(Boolean)
      .filter((line) => !/^(?:得分|阅卷人|评卷人|复核人|总分)$/.test(line))
      .filter((line) => !/^[（(]\s*每(?:空|题|小)?[^）)]*分[^）)]*[）)]$/.test(line));
    if (section.type === 'essay') {
      const splitLines = [];
      for (const line of normalized) {
        let cursor = 0;
        const pattern = /\s+(\d{1,2}\s*[、.．]\s*)/g;
        let match;
        while ((match = pattern.exec(line))) {
          if (match.index > cursor) splitLines.push(line.slice(cursor, match.index).trim());
          cursor = match.index + 1;
          pattern.lastIndex = match.index + 1;
        }
        if (cursor < line.length) splitLines.push(line.slice(cursor).trim());
        else if (cursor === 0) splitLines.push(line);
      }
      normalized = splitLines.filter(Boolean);
    }
    const starts = normalized.map((line) => {
      const start = parseQuestionStart(line);
      if (!start) return null;
      if (start.style !== 'plain' && !['fill', 'single', 'multi', 'choice'].includes(section.type)) return null;
      return start;
    });
    const firstExplicit = starts.findIndex(Boolean);
    const blocks = [];
    let sequence = 1;
    if (firstExplicit < 0) {
      for (const line of normalized) blocks.push({ number: sequence++, lines: [line] });
      return blocks;
    }
    if (firstExplicit > 0) {
      for (const line of normalized.slice(0, firstExplicit)) blocks.push({ number: sequence++, lines: [line] });
    }
    let current = null;
    for (let index = firstExplicit; index < normalized.length; index += 1) {
      const line = normalized[index];
      const start = starts[index];
      if (start) {
        if (current) blocks.push(current);
        current = { number: start.number, lines: [start.content] };
      } else if (current) {
        current.lines.push(line);
      }
    }
    if (current) blocks.push(current);
    let resultBlocks = blocks;
    if (expectedCount > 0 && resultBlocks.length > expectedCount) resultBlocks = resultBlocks.slice(0, expectedCount);
    resultBlocks.forEach((block, index) => {
      block.number = index + 1;
    });
    if (['single', 'multi', 'choice'].includes(section.type)) {
      for (const block of resultBlocks) {
        block.lines = block.lines.map((line) =>
          line
            .replace(
              /(^|\s)([A-F])\s*[.．、:：)）]\s*(?=[A-FＡ-Ｆ]\s*[.．、:：)）])/g,
              (all, prefix, letter) => `${prefix}${letter}． （空） `,
            )
            .replace(/(^|[\s])([A-F])(?=\[\[题炼公式:)/g, '$1$2． '),
        );
      }
    }
    return resultBlocks;
  }

  function highMathSectionTitle(type) {
    if (type === 'fill') return '一、填空题';
    if (type === 'single' || type === 'multi' || type === 'choice') return '二、选择题';
    return '三、解答题';
  }

  function preprocessMultiSetExam(source, formulaMeta) {
    if (!formulaMeta || !formulaMeta.size) return null;
    const lines = stripUnderlineMarkers(source).split('\n');
    const segments = [];
    let current = null;
    for (const line of lines) {
      const heading = highMathPaperHeading(line);
      if (heading) {
        current = { ...heading, lines: [] };
        segments.push(current);
      } else if (current) {
        current.lines.push(line);
      }
    }
    const questionPapers = segments.filter((segment) => !segment.answer);
    const answerPapers = segments.filter((segment) => segment.answer);
    if (questionPapers.length < 2 || answerPapers.length < 2) return null;
    const output = [];
    const warnings = [];
    let imported = 0;
    for (const paper of questionPapers) {
      const answerPaper = answerPapers.find((item) => item.setNumber === paper.setNumber);
      if (!answerPaper) {
        warnings.push(`试卷${paper.setNumber}没有找到参考答案，已跳过。`);
        continue;
      }
      const questionSections = splitHighMathSections(paper.lines);
      const answerSections = splitHighMathSections(answerPaper.lines);
      if (!questionSections.length || !answerSections.length) continue;
      for (let index = 0; index < questionSections.length; index += 1) {
        const questionSection = questionSections[index];
        const answerSection =
          answerSections[index] ||
          answerSections.find((item) => item.type === questionSection.type && !item._used);
        if (!answerSection) continue;
        answerSection._used = true;
        const hint = countHighMathQuestionStarts(questionSection, formulaMeta);
        const answers = extractHighMathAnswerMap(answerSection, formulaMeta, hint);
        const blocks = splitHighMathQuestionBlocks(questionSection, answers.size || hint, formulaMeta);
        if (!blocks.length) continue;
        const prepared = [];
        for (const block of blocks) {
          const answer = answers.get(block.number);
          if (!answer || !answer.raw) {
            if (warnings.length < 20) warnings.push(`试卷${paper.setNumber}第 ${block.number} 题没有找到答案，已跳过。`);
            continue;
          }
          prepared.push({ block, answer });
        }
        if (!prepared.length) continue;
        output.push(highMathSectionTitle(questionSection.type));
        for (const { block, answer } of prepared) {
          output.push(`${block.number}．${block.lines[0] || ''}`);
          output.push(...block.lines.slice(1));
          const isChoice = ['single', 'multi', 'choice'].includes(questionSection.type);
          output.push(`答案：${answer.raw}`);
          imported += 1;
        }
      }
    }
    if (!imported) return null;
    warnings.unshift(`已自动拆分为 ${questionPapers.length} 套试卷，并按套匹配参考答案。`);
    return { source: output.join('\n'), warnings };
  }

  // ------------------------------------------------------------
  // 主解析流程
  // ------------------------------------------------------------
  function parseQuestionBank(input, options = {}) {
    const source = normalizeSource(input);
    const counts = emptyCounts();
    const questions = [];
    const warnings = [];
    const pushWarning = (message) => {
      if (warnings.length < MAX_WARNINGS) warnings.push(message);
    };
    if (!source.trim()) {
      return { recognized: false, total: 0, counts, questions, warnings, skipped: 0, truncated: false, figureCount: 0, formulaCount: 0, formulaFillCount: 0 };
    }
    const imageRegistry = new Map();
    for (const image of Array.isArray(options.images) ? options.images : []) {
      const id = Number(image?.id);
      if (Number.isInteger(id) && typeof image?.dataUrl === 'string' && image.dataUrl.startsWith('data:image/')) {
        imageRegistry.set(id, image);
      }
    }
    const formulaRegistry = new Map();
    const formulaMeta = new Map();
    for (const formula of Array.isArray(options.formulas) ? options.formulas : []) {
      const id = Number(formula?.id);
      if (Number.isInteger(id)) formulaMeta.set(id, formula);
    }
    for (const formula of Array.isArray(options.formulas) ? options.formulas : []) {
      const id = Number(formula?.id);
      if (
        Number.isInteger(id) &&
        typeof formula?.dataUrl === 'string' &&
        /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(formula.dataUrl) &&
        formula.dataUrl.length <= MAX_FORMULA_DATA_URL_CHARS
      ) {
        formulaRegistry.set(id, {
          id,
          dataUrl: formula.dataUrl,
          width: Number(formula.width) || 0,
          height: Number(formula.height) || 0,
        });
      }
    }
    const requestedFormulaIds = new Set();
    for (const match of source.matchAll(/\[\[题炼公式:(\d+)(?:\|[\d.]+\|[\d.]+)?\]\]/g)) {
      requestedFormulaIds.add(Number(match[1]));
    }
    const missingFormulaIds = Array.from(requestedFormulaIds).filter((id) => !formulaRegistry.has(id));
    if (requestedFormulaIds.size && missingFormulaIds.length) {
      return {
        recognized: false,
        total: 0,
        counts,
        questions: [],
        warnings: [
          '这份文件含有 WMF / EMF 公式图，但公式图片还没有完全转换成功。为避免导入缺少公式的残缺题库，已暂停识别；请在本地完整版重试，或使用「图片试卷」逐页识别。',
        ],
        skipped: 0,
        truncated: false,
        figureCount: 0,
        formulaCount: 0,
        formulaFillCount: 0,
      };
    }
    const attachImages = (target, imageIds) => {
      if (!target || !Array.isArray(imageIds) || !imageIds.length) return;
      target.figures = Array.isArray(target.figures) ? target.figures : [];
      for (const id of imageIds) {
        if (target.figures.length >= MAX_QUESTION_FIGURES) break;
        if (target.figures.some((item) => item.id === id)) continue;
        const image = imageRegistry.get(id);
        if (image) target.figures.push({ id, dataUrl: image.dataUrl });
      }
    };

    const prepared = preprocessMultiSetExam(source, formulaMeta) || preprocessEmbeddedAnswerExam(source);
    const workingSource = prepared ? prepared.source : stripUnderlineMarkers(source);
    if (Array.isArray(prepared?.warnings)) {
      for (const warning of prepared.warnings) pushWarning(warning);
    }
    const lines = workingSource.split('\n');
    let current = null;
    let sectionQuestions = [];
    let sectionAnswerMap = new Map();
    let answerBlock = null;
    let sectionType = '';
    let sectionScore = 0;
    let lastNumber = 0;
    let skipped = 0;
    let truncated = false;

    const stashCurrent = () => {
      if (!current) return;
      sectionQuestions.push(current);
      current = null;
    };

    const finishAnswerEntry = () => {
      if (!answerBlock?.current) return;
      const text = answerBlock.current.lines.map((item) => item.trim()).filter(Boolean).join(' ').trim();
      if (text) sectionAnswerMap.set(answerBlock.current.number, text);
      answerBlock.current = null;
    };

    const finishAnswerBlock = () => {
      if (!answerBlock) return;
      finishAnswerEntry();
      answerBlock = null;
    };

    const commitSection = () => {
      finishAnswerBlock();
      stashCurrent();
      let scoringFallbackCount = 0;
      for (const raw of sectionQuestions) {
        if (questions.length >= MAX_QUESTIONS) {
          truncated = true;
          break;
        }
        if (!raw.answerLines.length && sectionAnswerMap.has(raw.number)) {
          raw.answerLines.push(sectionAnswerMap.get(raw.number));
        }
        const built = buildQuestion(raw, raw.sectionType, raw.sectionScore, formulaRegistry);
        if (built.question) {
          questions.push(built.question);
          counts[built.question.type] += 1;
          if (built.scoringWarning) {
            scoringFallbackCount += 1;
          }
        } else {
          skipped += 1;
          pushWarning(`第 ${raw.number} 题${built.error || '格式不完整'}，已跳过。`);
        }
      }
      if (scoringFallbackCount > 0) {
        pushWarning(`有 ${scoringFallbackCount} 道大题未提供评分关键词，已按参考答案拆分评分点。`);
      }
      sectionQuestions = [];
      sectionAnswerMap = new Map();
    };

    const canStartNew = (start, line) => {
      if (!current) return true;
      if (current.state === 'stem' || current.state === 'options') return true;
      if (start.number !== lastNumber + 1) return false;
      const insideScoring = current.state === 'scoring' || (current.state === 'answer' && current.reference);
      if (insideScoring && isScoringStepLine(line)) return false;
      // 题号连续且不是带分值的评分步骤时，按下一题处理。
      // 这样即使 PDF 提取后题与题之间没有空行，也能正确切分。
      return true;
    };

    const applyMarker = (marker) => {
      if (!current) return;
      if (marker.kind === 'answer') {
        if (marker.reference) current.reference = true;
        const split = splitInlineMarker(marker.content, 'answer');
        if (split.initial) current.answerLines.push(split.initial);
        current.state = 'answer';
        for (const tail of split.tail) {
          if (!tail.content) continue;
          if (tail.kind === 'explain') {
            current.explanationLines.push(tail.content);
            current.state = 'explain';
          } else {
            current.scoringLines.push(tail.content);
            current.state = 'scoring';
          }
        }
      } else if (marker.kind === 'explain') {
        if (marker.content) current.explanationLines.push(marker.content);
        current.state = 'explain';
      } else if (marker.kind === 'scoring') {
        if (marker.content) current.scoringLines.push(marker.content);
        current.state = 'scoring';
      }
    };

    const appendToCurrent = (line) => {
      if (!current) return;
      if (current.state === 'stem') current.stemLines.push(line);
      else if (current.state === 'options') {
        if (current.options.length) current.options[current.options.length - 1] = `${current.options[current.options.length - 1]} ${line}`.trim();
        else current.stemLines.push(line);
      } else if (current.state === 'answer') current.answerLines.push(line);
      else if (current.state === 'explain') current.explanationLines.push(line);
      else current.scoringLines.push(line);
    };

    for (let index = 0; index < lines.length; index += 1) {
      const rawLine = lines[index];
      if (!rawLine) continue;

      // 正在解析「答案：」下面的编号答案区。
      if (answerBlock) {
        const nextSection = detectSectionLine(rawLine);
        if (nextSection) {
          finishAnswerBlock();
          commitSection();
          sectionType = nextSection.type;
          sectionScore = nextSection.score;
          lastNumber = 0;
          continue;
        }
        const entry = parseAnswerEntryStart(rawLine);
        if (entry) {
          finishAnswerEntry();
          answerBlock.current = { number: entry.number, lines: entry.content ? [entry.content] : [] };
          continue;
        }
        if (answerBlock.current) answerBlock.current.lines.push(rawLine);
        continue;
      }

      const imageExtraction = extractImageMarkers(rawLine);
      const line = imageExtraction.text;
      const imageIds = imageExtraction.ids;
      if (!line) {
        attachImages(current, imageIds);
        continue;
      }

      const section = detectSectionLine(line);
      if (section) {
        commitSection();
        sectionType = section.type;
        sectionScore = section.score;
        lastNumber = 0;
        continue;
      }

      const typeLine = detectTypeLine(line);
      if (typeLine) {
        commitSection();
        sectionType = typeLine.type;
        sectionScore = 0;
        lastNumber = 0;
        continue;
      }

      // 选择题集中答案：1-10 ABBAD ADCAB，11-20 DDACB ...
      const answerKey = parseAnswerKeyLine(line);
      if (answerKey) {
        stashCurrent();
        for (const [number, answer] of answerKey) sectionAnswerMap.set(number, answer);
        continue;
      }

      // 简答题 / 大题集中答案：先出现单独一行「答案：」，下面是「1．答案：……」的编号条目。
      if (isStandaloneAnswerHeading(line) && looksLikeNumberedAnswerBlock(lines, index + 1)) {
        stashCurrent();
        answerBlock = { current: null };
        continue;
      }

      const start = parseQuestionStart(line);
      if (start) {
        const essayContext = current && (current.sectionType === 'essay' || current.embeddedHint === 'essay');
        // 简答题中的「（1）（2）」是题目小问，不是新的题目。
        if (essayContext && start.style !== 'plain') {
          attachImages(current, imageIds);
          appendToCurrent(line);
          continue;
        }
        if (!canStartNew(start, line)) {
          attachImages(current, imageIds);
          appendToCurrent(line);
          continue;
        }
        stashCurrent();
        const { stem, options } = splitInlineOptions(start.content);
        current = {
          number: start.number,
          stemLines: [stem],
          options,
          answerLines: [],
          explanationLines: [],
          scoringLines: [],
          figures: [],
          state: options.length ? 'options' : 'stem',
          reference: false,
          embeddedHint: embeddedTypeHint(stem),
          sectionType,
          sectionScore,
        };
        attachImages(current, imageIds);
        lastNumber = start.number;
        continue;
      }

      if (!current) continue;
      attachImages(current, imageIds);

      const marker = parseMarkerLine(line);
      if (marker) {
        applyMarker(marker);
        continue;
      }

      if (current.state === 'stem' || current.state === 'options') {
        const optionParsed = parseOptionSegments(line);
        if (optionParsed) {
          // 选项必须从 A 开始、按 A、B、C… 的顺序出现；
          // 已收集过选项后又出现 A.，多半是另一个题目混入了同一题，避免重复选项。
          const expectedLetter = String.fromCharCode(65 + current.options.length);
          if (optionParsed.letters[0] !== expectedLetter) {
            appendToCurrent(line);
            continue;
          }
          if (optionParsed.markerStart > 0 && current.state === 'stem') {
            const lead = cleanLine(line.slice(0, optionParsed.markerStart));
            if (lead) current.stemLines.push(lead);
          }
          current.options.push(...optionParsed.segments);
          current.state = 'options';
          continue;
        }
      }

      appendToCurrent(line);
    }

    commitSection();
    const formulaFillCount = questions.filter((question) => {
      if (question.type !== 'fill') return false;
      const answers = Array.isArray(question.answer) ? question.answer : [question.answer];
      return answers.some((item) => typeof item === 'string' && item.includes('[[公式:'));
    }).length;
    if (truncated) {
      pushWarning(`题单超过 ${MAX_QUESTIONS} 道，只保留了前 ${questions.length} 道。`);
    }
    return {
      recognized: questions.length > 0,
      total: questions.length,
      counts,
      questions,
      warnings,
      skipped,
      truncated,
      figureCount: questions.reduce((sum, question) => sum + (question.figures?.length || 0), 0),
      formulaCount: questions.reduce((sum, question) => sum + (question.formulas?.length || 0), 0),
      formulaFillCount,
    };
  }

  globalThis.TilianQuestionParser = {
    MAX_QUESTIONS,
    TYPE_LABELS,
    TYPE_ORDER,
    deriveKeywordsFromAnswer,
    parseQuestionBank,
    parseScoringKeywords,
  };
})();
