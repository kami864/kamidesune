import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const code = fs.readFileSync(path.join(root, 'generator.js'), 'utf8');
const context = vm.createContext({ console });
vm.runInContext(code, context);
const generator = context.TilianGenerator;

const sample = `TCP（传输控制协议）是一种面向连接的、可靠的传输层协议。TCP 在通信前通过三次握手建立连接，通信结束后通过四次挥手释放连接。TCP 提供流量控制和拥塞控制机制，能够避免发送方压垮接收方或网络。UDP（用户数据报协议）是一种无连接的传输层协议，它不保证数据可靠到达，但开销小、传输速度快。TCP 适用于对可靠性要求较高的场景，例如文件传输和网页浏览；UDP 适用于实时性要求较高的场景，例如视频会议和在线游戏。`;

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  } else {
    console.log(`  ✓ ${message}`);
  }
}

function validateQuestion(question, allowedTypes) {
  if (!question || !question.stem || !question.explanation) return '缺少题干或解析';
  if (!allowedTypes.includes(question.type)) return '题型不在选择范围内';
  if (question.type === 'single') {
    if (!Array.isArray(question.options) || question.options.length < 4) return '选项不足';
    if (new Set(question.options).size !== question.options.length) return '选项重复';
    if (!Number.isInteger(question.answer) || question.answer < 0 || question.answer >= question.options.length) {
      return '答案下标无效';
    }
    if (!question.stem.includes('____')) return '题干缺少横线';
  }
  if (question.type === 'judge') {
    if (typeof question.answer !== 'boolean') return '判断题答案不是布尔值';
    if (!question.stem.startsWith('根据资料判断：')) return '判断题题干格式异常';
  }
  if (question.type === 'fill') {
    if (!Array.isArray(question.answer) || !question.answer.length) return '填空题没有答案';
    if (!question.stem.includes('____')) return '填空题题干缺少横线';
  }
  if (question.type === 'multi') {
    if (!Array.isArray(question.options) || question.options.length < 3 || question.options.length > 6) return '多选选项数量异常';
    if (new Set(question.options).size !== question.options.length) return '多选选项重复';
    if (!Array.isArray(question.answer) || question.answer.length < 2 || question.answer.length >= question.options.length) {
      return '多选答案数量异常';
    }
    if (new Set(question.answer).size !== question.answer.length) return '多选答案重复';
    if (question.answer.some((index) => !Number.isInteger(index) || index < 0 || index >= question.options.length)) {
      return '多选答案下标无效';
    }
    if (!question.stem.includes('多选')) return '多选题题干缺少标识';
  }
  if (question.type === 'essay') {
    if (typeof question.answer !== 'string' || !question.answer.trim()) return '大题缺少参考答案';
    if (!Array.isArray(question.keywords) || !question.keywords.length) return '大题缺少评分关键词';
    if (question.keywords.some((item) => !item.text || !Number.isInteger(item.points) || item.points <= 0)) {
      return '大题评分点格式异常';
    }
    const total = question.keywords.reduce((sum, item) => sum + item.points, 0);
    if (question.maxScore !== total) return '大题满分与评分点合计不一致';
  }
  return '';
}

console.log('本地资料出题引擎测试');
console.log('----------------------');

console.log('1. 句子与关键词提取');
const sentences = generator.extractSentences(sample);
check(sentences.length === 6, `提取到 6 句话（实际 ${sentences.length}）`);
const keywords = generator.extractKeywords(sentences, sample);
const tcpResult = generator.generateFromLocalMaterial({
  material: sample,
  count: 10,
  types: ['single', 'judge', 'fill'],
});
check(tcpResult.title === 'TCP 与 UDP · 题库', `自动标题合理：${tcpResult.title}`);
console.log('   关键词：', keywords.slice(0, 18).map((item) => item.term).join(' / '));
check(keywords.some((item) => item.term === '三次握手'), '识别出“三次握手”');
check(keywords.some((item) => item.term === '四次挥手'), '识别出“四次挥手”');
check(keywords.some((item) => item.term === 'TCP'), '识别出“TCP”');
check(keywords.some((item) => item.term === 'UDP'), '识别出“UDP”');
check(!keywords.some((item) => /较高|较低的场|层协$|的场/.test(item.term)), '没有混入重复片段的碎片词');

console.log('2. 三种题型混合生成 10 题');
for (let round = 0; round < 20; round += 1) {
  const result = generator.generateFromLocalMaterial({
    material: sample,
    count: 10,
    types: ['single', 'judge', 'fill'],
  });
  if (result.questions.length !== 10) {
    check(false, `第 ${round + 1} 轮题量不是 10（实际 ${result.questions.length}）`);
    break;
  }
  const typeSet = new Set(result.questions.map((q) => q.type));
  if (typeSet.size !== 3) {
    check(false, `第 ${round + 1} 轮没有覆盖三种题型：${[...typeSet].join(',')}`);
    break;
  }
  const seen = new Set();
  let problem = '';
  for (const q of result.questions) {
    const error = validateQuestion(q, ['single', 'judge', 'fill']);
    if (error) {
      problem = error;
      break;
    }
    const key = q.stem.replace(/\s+/g, '');
    if (seen.has(key)) {
      problem = '题干重复';
      break;
    }
    seen.add(key);
  }
  if (problem) {
    check(false, `第 ${round + 1} 轮校验失败：${problem}`);
    break;
  }
  if (round === 19) check(true, '20 轮随机生成全部通过校验');
}

console.log('3. 单选与填空可以组合，题目有解析和原文');
const fillOnly = generator.generateFromLocalMaterial({
  material: sample,
  count: 7,
  types: ['fill'],
});
check(fillOnly.questions.length === 7, `仅填空生成 7 题（实际 ${fillOnly.questions.length}）`);
check(fillOnly.questions.every((q) => q.type === 'fill'), '全部为填空题');
check(fillOnly.questions.every((q) => q.explanation.includes('原文：')), '每题都附带原文解析');

const singleOnly = generator.generateFromLocalMaterial({
  material: sample,
  count: 5,
  types: ['single'],
});
check(singleOnly.questions.length > 0, '仅单选也能生成题目');
check(singleOnly.questions.every((q) => q.type === 'single'), '全部为单选题');
check(singleOnly.questions.every((q) => !validateQuestion(q, ['single'])), '单选题结构合法');

console.log('4. 判断题真假变化');
const false1 = generator.makeFalseStatement('TCP 是一种面向连接的传输层协议。');
check(Boolean(false1) && false1.includes('不是'), `“是”句可以改写为错误判断：${false1}`);
const false2 = generator.makeFalseStatement('TCP 提供流量控制机制。');
check(Boolean(false2) && false2.includes('不提供'), `“提供”句可以改写：${false2}`);
const false3 = generator.makeFalseStatement('TCP 在通信前通过三次握手建立连接。');
check(Boolean(false3) && false3 !== 'TCP 在通信前通过三次握手建立连接。', `其他动作句可以改写：${false3}`);
const false4 = generator.makeFalseStatement('TCP 的默认端口是 80。');
check(Boolean(false4) && (false4.includes('不是') || false4.includes('81')), `含数字/判断句可以改写：${false4}`);

console.log('5. 中文主题标题');
const photosynthesis = '光合作用是指绿色植物利用光能，把二氧化碳和水转化成储存能量的有机物，并释放氧气的过程。光合作用主要发生在叶绿体中，叶绿体里的叶绿素能够吸收光能。光反应阶段需要光，产生 ATP 和 NADPH；暗反应阶段不直接需要光，利用 ATP 和 NADPH 将二氧化碳固定并还原成糖类。光合作用把光能转化为化学能，是地球上绝大多数生物能量和有机物的来源。';
const photoResult = generator.generateFromLocalMaterial({
  material: photosynthesis,
  count: 10,
  types: ['single', 'judge', 'fill'],
});
check(photoResult.title === '光合作用 · 题库', `中文资料标题合理：${photoResult.title}`);
check(photoResult.questions.length === 10, '光合作用资料可以生成 10 题');
for (const question of photoResult.questions) {
  const error = validateQuestion(question, ['single', 'judge', 'fill']);
  if (error) {
    check(false, `光合作用题目校验失败：${error}`);
    break;
  }
}

console.log('6. 异常输入');
let tooShort = '';
try {
  generator.generateFromLocalMaterial({ material: 'TCP 是传输层协议。', count: 5, types: ['fill'] });
} catch (error) {
  tooShort = error.userMessage || error.message;
}
check(Boolean(tooShort), '资料太短时给出可读的错误提示');
let tooFewTerms = '';
try {
  generator.generateFromLocalMaterial({
    material: '今天天气很好。我们一起去公园散步。公园里的花开得很漂亮。',
    count: 5,
    types: ['single', 'judge', 'fill'],
  });
} catch (error) {
  tooFewTerms = error.userMessage || error.message;
}
check(Boolean(tooFewTerms), '缺少关键术语时给出提示');

console.log('7. 100 题上限');
const bigMaterial = Array.from({ length: 60 }, (_, index) => {
  const number = String(index + 1).padStart(2, '0');
  return `「测试术语${number}」是指第${index + 1}个用于验证出题数量的课程概念。`;
}).join('\n');
const bigResult = generator.generateFromLocalMaterial({
  material: bigMaterial,
  count: 120,
  types: ['single', 'judge', 'fill'],
});
const bigTypeCounts = bigResult.questions.reduce(
  (counts, question) => {
    counts[question.type] = (counts[question.type] || 0) + 1;
    return counts;
  },
  { single: 0, judge: 0, fill: 0 },
);
check(bigResult.requested === 100, '请求 120 题时本地引擎按上限 100 题处理');
check(bigResult.questions.length === 100, '资料充足时可以生成 100 题');
check(new Set(bigResult.questions.map((question) => question.stem)).size === 100, '100 道题互不重复');
check(bigTypeCounts.single === 34 && bigTypeCounts.judge === 33 && bigTypeCounts.fill === 33, '100 题按题型平均分配');
check(
  bigResult.questions.every((question) => !validateQuestion(question, ['single', 'judge', 'fill'])),
  '100 道题全部通过结构和答案校验',
);

console.log('8. 多选题');
const fourTypeQuotas = generator.allocateTypes(10, ['single', 'multi', 'judge', 'fill']);
check(
  fourTypeQuotas.single === 3 && fourTypeQuotas.multi === 3 && fourTypeQuotas.judge === 2 && fourTypeQuotas.fill === 2,
  '四种题型平均分配配额',
);
const multiOnly = generator.generateFromLocalMaterial({
  material: sample,
  count: 4,
  types: ['multi'],
});
check(multiOnly.questions.length > 0 && multiOnly.questions.every((question) => question.type === 'multi'), '仅多选也能生成题目');
check(multiOnly.questions.every((question) => !validateQuestion(question, ['multi'])), '多选题结构合法');
check(multiOnly.questions.every((question) => question.options.length === 4 && question.answer.length === 2), '多选题包含 2 个正确选项与 2 个干扰项');
const mixedMulti = generator.generateFromLocalMaterial({
  material: sample,
  count: 12,
  types: ['single', 'multi', 'judge', 'fill'],
});
check(mixedMulti.questions.some((question) => question.type === 'multi'), '混合出题时包含多选题');
check(mixedMulti.questions.every((question) => !validateQuestion(question, ['single', 'multi', 'judge', 'fill'])), '混合出题全部通过校验');

console.log('9. 大题与按题型题量');
const essayOnly = generator.generateFromLocalMaterial({
  material: sample,
  typeCounts: { essay: 2 },
});
check(essayOnly.requested === 2, '仅大题时按指定题量请求');
check(essayOnly.questions.length === 2 && essayOnly.questions.every((question) => question.type === 'essay'), '仅大题可以生成指定数量');
check(essayOnly.questions.every((question) => !validateQuestion(question, ['essay'])), '大题包含参考答案、关键词与满分');
check(essayOnly.typeCounts.essay === 2, '返回实际题型配额');

const exactResult = generator.generateFromLocalMaterial({
  material: sample,
  count: 10,
  types: ['single', 'multi', 'judge', 'fill'],
  typeCounts: { single: 1, multi: 1, judge: 1, fill: 1, essay: 1 },
});
const exactCounts = exactResult.questions.reduce(
  (counts, question) => {
    counts[question.type] = (counts[question.type] || 0) + 1;
    return counts;
  },
  { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 },
);
check(exactResult.requested === 5, '按题型题量时总题数取各题型之和');
check(exactResult.questions.length === 5, '按题型题量可以生成混合题目');
check(
  exactCounts.single === 1 && exactCounts.multi === 1 && exactCounts.judge === 1 && exactCounts.fill === 1 && exactCounts.essay === 1,
  '五种题型数量与指定值一致',
);
check(exactResult.questions.every((question) => !validateQuestion(question, ['single', 'multi', 'judge', 'fill', 'essay'])), '按题型题量生成的题目全部通过校验');
const fixedQuotas = generator.allocateTypes(10, ['single', 'essay'], { single: 2, essay: 3, judge: 9 });
check(fixedQuotas.single === 2 && fixedQuotas.essay === 3 && fixedQuotas.judge === 0, '题型配额只采用允许的题型');
let essayTooFew = '';
try {
  generator.generateFromLocalMaterial({
    material: '今天天气很好。我们一起去公园散步。公园里的花开得很漂亮。',
    typeCounts: { essay: 1 },
  });
} catch (error) {
  essayTooFew = error.userMessage || error.message;
}
check(Boolean(essayTooFew), '本地大题同样在资料不足时给出提示');
let localLimitError = '';
try {
  generator.generateFromLocalMaterial({
    material: sample,
    typeCounts: { single: 60, essay: 60 },
  });
} catch (error) {
  localLimitError = error.code || error.message;
}
check(localLimitError === 'LOCAL_COUNT_LIMIT', '本地出题的各题型数量合计超过 100 题时拒绝生成');

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
