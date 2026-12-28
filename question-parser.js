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
    if (/简答|论述|问答|主观|材料分析|综合题|计算题|计算分析|分析题|证明题|写作|作文|翻译|大题/.test(value)) return 'essay';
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
    /^(?:(?:单项选择|单选|多项选择|多选|不定项选择|选择|判断|填空|简答|论述|问答|主观|材料分析|综合|计算|写作|作文|翻译)题?)(?:\s*[（(].*)?$/;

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
    const pieces = String(text || '')
      .split(/\n|[；;|]|(?:\s*或\s*)/)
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
    for (const chunk of String(text || '').split(/\n|｜|\||→|->|。|！|？|!|\?|；|;/)) {
      for (const part of chunk.split(/[，,]/)) push(part);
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

  function buildQuestion(current, sectionType, sectionScore) {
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
      return { question, scoringWarning };
    }

    const question = {
      type,
      stem,
      answer,
      explanation: explanation || '暂无解析。',
    };
    if (type === 'single' || type === 'multi') question.options = options.slice(0, 6);
    if (figures.length) question.figures = figures;
    return { question, scoringWarning: '' };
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
      return { recognized: false, total: 0, counts, questions, warnings, skipped: 0, truncated: false, figureCount: 0 };
    }
    const imageRegistry = new Map();
    for (const image of Array.isArray(options.images) ? options.images : []) {
      const id = Number(image?.id);
      if (Number.isInteger(id) && typeof image?.dataUrl === 'string' && image.dataUrl.startsWith('data:image/')) {
        imageRegistry.set(id, image);
      }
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

    const lines = source.split('\n');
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
        const built = buildQuestion(raw, raw.sectionType, raw.sectionScore);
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
