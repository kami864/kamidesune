import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const code = fs.readFileSync(path.join(root, 'ai.js'), 'utf8');
let fetchHandler = null;
const context = vm.createContext({
  console,
  fetch: (...args) => {
    if (!fetchHandler) throw new Error('Unexpected fetch in AI tests');
    return fetchHandler(...args);
  },
});
vm.runInContext(code, context);
const AI = context.TilianAI;

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  } else {
    console.log(`  ✓ ${message}`);
  }
}

console.log('AI 出题模块测试');
console.log('----------------');

console.log('1. JSON 解析');
check(AI.parseModelJson('```json\n{"title":"A","questions":[]}\n```').title === 'A', '支持 Markdown 代码块');
check(AI.parseModelJson('好的，下面是题目：\n{"title":"B","questions":[]}').title === 'B', '支持 JSON 前后带说明文字');
check(AI.parseModelJson('{"title":"C","questions":[{"a":1,},],}').title === 'C', '支持尾逗号');
check(Array.isArray(AI.parseModelJson('[{"q":1},{"q":2}]')), '支持顶层数组');
let invalidError = '';
try {
  AI.parseModelJson('这里没有 JSON');
} catch (error) {
  invalidError = error.code || error.message;
}
check(invalidError === 'AI_PARSE', '无效内容抛出 AI_PARSE');

console.log('2. 题目结构归一化');
const questions = AI.normalizeAiQuestions(
  [
    {
      type: 'single',
      stem: '单选题一',
      options: ['A. 正确', 'B. 错误', 'C. 其他', 'D. 都不是'],
      answer: 'A',
      explanation: '单选解析',
    },
    {
      type: '单选题',
      stem: '单选题二',
      options: ['第一项', '第二项', '第三项', '第四项'],
      answer: 1,
      explanation: '单选解析二',
    },
    {
      type: '判断',
      stem: '判断题一',
      answer: '对',
      explanation: '判断解析',
    },
    {
      type: '判断',
      stem: '判断题二',
      answer: false,
      explanation: '判断解析二',
    },
    {
      type: 'fill',
      stem: '填空题一：____',
      answer: ['答案', '答案二'],
      explanation: '填空解析',
    },
    {
      type: 'single',
      stem: '无效题：选项不足',
      options: ['只有一个'],
      answer: 0,
    },
    {
      type: 'single',
      stem: '单选题一',
      options: ['重复', '重复题项', '第三', '第四'],
      answer: 0,
    },
  ],
  ['single', 'judge', 'fill'],
);
check(questions.length === 5, `5 道有效题（实际 ${questions.length}）`);
const first = questions[0];
check(first.type === 'single' && first.answer === 0 && first.options[0] === '正确', '字母答案与选项前缀处理正确');
check(questions[1].answer === 1, '数字答案下标保留正确');
check(questions[2].type === 'judge' && questions[2].answer === true, '中文判断题答案转换正确');
check(questions[3].answer === false, '布尔判断题答案保留正确');
check(questions[4].type === 'fill' && questions[4].answer.length === 2, '填空题多个可接受答案保留正确');
check(questions.every((item) => item.id && item.explanation), '每道题都带 ID 与解析');

const onlyJudge = AI.normalizeAiQuestions(
  [
    { type: 'single', stem: '不在此题型范围内', options: ['A', 'B', 'C', 'D'], answer: 0 },
    { type: 'judge', stem: '允许的判断题', answer: true },
  ],
  ['judge'],
);
check(onlyJudge.length === 1 && onlyJudge[0].type === 'judge', '过滤掉未选择题型');

console.log('3. 提示词');
const messages = AI.buildQuestionMessages({
  prompt: 'TCP 三次握手',
  title: '',
  count: 5,
  types: ['single', 'judge', 'fill'],
  difficulty: 'medium',
});
const joined = messages.map((message) => message.content).join('\n');
check(messages.length === 2 && messages[0].role === 'system', '包含 system 与 user 两条消息');
check(joined.includes('TCP 三次握手') && joined.includes('共 5 题'), '包含主题与数量');
check(joined.includes('单选题 2 道') && joined.includes('判断题 2 道') && joined.includes('填空题 1 道'), '题型配额正确');
check(
  joined.includes('"type":"single"') && joined.includes('"type":"judge"') && joined.includes('"type":"fill"'),
  '提示词包含所选三种题型的 JSON 示例',
);
const materialMessages = AI.buildQuestionMessages({
  prompt: '',
  material: '进程是资源分配的基本单位，线程是 CPU 调度的基本单位。',
  fileName: '操作系统-第3章.pdf',
  courseHint: '操作系统',
  title: '',
  count: 5,
  types: ['single', 'judge'],
  difficulty: 'medium',
});
const materialJoined = materialMessages.map((message) => message.content).join('\n');
check(materialJoined.includes('课程文件') && materialJoined.includes('课程资料摘录'), '课程文件模式使用资料摘录提示词');
check(materialJoined.includes('操作系统-第3章.pdf') && materialJoined.includes('初步识别到的课程：操作系统'), '提示词带上文件名与初步识别的课程');
check(!materialJoined.includes('【题目 / 主题 / 知识点】'), '课程文件模式不混入普通主题提示词');

console.log('4. 100 题上限与分批生成');
check(AI.MAX_QUESTION_COUNT === 100, 'AI 出题上限为 100 题');
const cappedMessages = AI.buildQuestionMessages({
  prompt: 'TCP 三次握手',
  title: '',
  count: 150,
  types: ['single', 'judge', 'fill'],
  difficulty: 'medium',
});
const cappedJoined = cappedMessages.map((message) => message.content).join('\n');
check(cappedJoined.includes('共 100 题'), '超过 100 题时提示词按 100 题处理');

const batchSizes = [];
const progress = [];
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  const userText = payload.messages.map((message) => message.content).join('\n');
  const match = userText.match(/共 (\d+) 题/);
  const count = Number(match?.[1]) || 0;
  const batchNumber = batchSizes.length + 1;
  batchSizes.push(count);
  const questions = Array.from({ length: count }, (_, index) => ({
    type: 'single',
    stem: `分批测试第${batchNumber}批第${index + 1}题`,
    options: ['选项甲', '选项乙', '选项丙', '选项丁'],
    answer: 0,
    explanation: '用于测试分批生成的解析。',
  }));
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '分批生成的题库',
                subject: '测试课程',
                questions,
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
  };
};
const batched = await AI.generateQuestionsWithAI({
  prompt: '测试主题',
  title: '分批测试',
  count: 150,
  types: ['single'],
  difficulty: 'medium',
  config: { baseUrl: 'http://mock.local/v1', model: 'mock-model', apiKey: '' },
  proxy: false,
  onProgress: (item) => progress.push(item.completed),
});
check(batched.questions.length === 100 && batched.requested === 100, '请求 150 题时最多生成 100 题');
check(batchSizes.length === 5 && batchSizes.every((size) => size === 20), '100 题自动拆成 5 批、每批 20 题');
check(progress.join(',') === '20,40,60,80,100', '分批生成时按完成数量回调进度');
check(new Set(batched.questions.map((question) => question.stem)).size === 100, '合并后的题目不重复');
check(batched.description.includes('共 100 道题'), '题库简介使用最终题目总数');

console.log('5. AI 学习分析');
const analysisConfig = { baseUrl: 'http://mock.local/v1', model: 'mock-model', apiKey: '' };
let analysisCalls = 0;
let analysisMessages = [];
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  analysisCalls += 1;
  analysisMessages = payload.messages;
  const content =
    analysisCalls === 1
      ? '这不是 JSON'
      : JSON.stringify({
          course: '数据结构',
          overview: '围绕线性结构与树形结构展开。',
          knowledgePoints: [
            { name: '线性表', importance: '重点', difficulty: '基础', summary: '顺序存储与链式存储。', tip: '比较两种存储方式。' },
            { name: '二叉树', importance: '了解', difficulty: '偏难', summary: '树与遍历。', tip: '手写递归遍历。' },
          ],
          learningPath: ['先学线性表', '再学二叉树'],
          examFocus: ['链表操作', '二叉树遍历'],
        });
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [{ message: { content }, finish_reason: 'stop' }],
      }),
  };
};
const knowledgeAnalysis = await AI.analyzeCourseKnowledge({
  course: '数据结构',
  title: '数据结构期中复习',
  material: '线性表是最基本的数据结构，二叉树是一种树形结构。',
  questions: [{ stem: '栈和队列有什么区别？', typeLabel: '单选题', correctAnswer: 'A', explanation: '栈后进先出。' }],
  config: analysisConfig,
  proxy: false,
});
check(analysisCalls === 2, '课程知识点 JSON 解析失败时会自动重试');
check(knowledgeAnalysis.course === '数据结构' && knowledgeAnalysis.knowledgePoints.length === 2, '课程知识点分析归一化成功');
check(knowledgeAnalysis.knowledgePoints[0].importance === 'high' && knowledgeAnalysis.knowledgePoints[0].difficulty === 'easy', '中文重要程度与难度映射正确');
check(knowledgeAnalysis.knowledgePoints[1].importance === 'low' && knowledgeAnalysis.knowledgePoints[1].difficulty === 'hard', '了解与偏难映射正确');
check(knowledgeAnalysis.learningPath.length === 2 && knowledgeAnalysis.examFocus.length === 2, '保留学习路径与常见考点');
check(analysisMessages.map((message) => message.content).join('\n').includes('线性表是最基本的数据结构'), '课程分析提示词包含课程资料');

let weakPrompt = '';
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  weakPrompt = payload.messages.map((message) => message.content).join('\n');
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: '样本较少，指针与链表相关题目错误较集中。',
                weakPoints: [
                  { name: '链表指针操作', level: '高', evidence: '链表题作答 2 次均错误。', suggestion: '重画指针变化过程。' },
                  { name: '复杂度分析', level: '中', evidence: '部分题目耗时较长。', suggestion: '练习循环次数统计。' },
                ],
                nextSteps: ['重做本次错题', '整理指针操作步骤'],
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
  };
};
const weakAnalysis = await AI.analyzeWeakKnowledge({
  bankTitle: '数据结构 · 链表练习',
  subject: '数据结构',
  totalQuestions: 10,
  attempts: 2,
  answers: 10,
  accuracy: 0.5,
  questions: [
    {
      stem: '单链表插入节点时需要修改几个指针？',
      typeLabel: '单选题',
      attempts: 2,
      correct: 0,
      wrong: 2,
      accuracy: 0,
      lastCorrect: false,
      lastGiven: 'B. 1 个',
      correctAnswer: 'C. 2 个',
      explanation: '先连接后继，再修改前驱的 next。',
    },
  ],
  config: analysisConfig,
  proxy: false,
});
check(weakAnalysis.summary.includes('样本较少'), '薄弱点分析保留样本量提示');
check(weakAnalysis.weakPoints.length === 2 && weakAnalysis.weakPoints[0].level === 'high', '薄弱点与等级归一化成功');
check(weakAnalysis.nextSteps.length === 2, '薄弱点分析保留下一步建议');
check(weakPrompt.includes('【练习次数】2') && weakPrompt.includes('【累计作答】10 题次'), '薄弱点提示词包含练习规模');
check(weakPrompt.includes('单链表插入节点时需要修改几个指针') && weakPrompt.includes('最近一次答错'), '薄弱点提示词包含题目与最近作答');
check(AI.normalizeWeakAnalysis({ summary: '掌握得很好。', weakPoints: [], nextSteps: [] })?.weakPoints.length === 0, '没有明显薄弱点时允许返回空列表');
let noPracticeCode = '';
try {
  await AI.analyzeWeakKnowledge({ bankTitle: '空练习', attempts: 0, questions: [], config: analysisConfig, proxy: false });
} catch (error) {
  noPracticeCode = error.code;
}
check(noPracticeCode === 'AI_NO_PRACTICE', '没有练习记录时拒绝生成薄弱点分析');

console.log('6. 课程知识地图与追加出题');
let outlinePrompt = '';
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  outlinePrompt = payload.messages.map((message) => message.content).join('\n');
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                course: '高等数学（同济版）',
                overview: '研究函数、极限、微分与积分。',
                knowledgePoints: [
                  { name: '函数与极限', importance: 'high', difficulty: 'medium', summary: '极限的定义与计算。', tip: '先练等价无穷小。' },
                  { name: '导数与微分', importance: '高', difficulty: '中', summary: '导数刻画变化率。', tip: '记牢基本公式。' },
                  { name: '不定积分', importance: 'medium', difficulty: 'hard', summary: '求原函数。', tip: '多做换元与分部。' },
                  { name: '常微分方程', importance: 'low', difficulty: '偏难', summary: '求解微分方程。', tip: '先判断类型。' },
                ],
                learningPath: ['函数与极限', '导数与微分', '积分', '微分方程'],
                examFocus: ['极限计算', '中值定理', '积分技巧'],
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
  };
};
const outline = await AI.generateCourseOutline({ course: '高等数学', config: analysisConfig, proxy: false });
check(outline.course === '高等数学', '课程知识地图保留用户输入的课程名');
check(outline.knowledgePoints.length === 4 && outline.knowledgePoints[0].name === '函数与极限', '课程知识地图知识点归一化成功');
check(outline.knowledgePoints[1].importance === 'high' && outline.knowledgePoints[1].difficulty === 'medium', '课程知识地图重要程度与难度映射正确');
check(outline.learningPath.length === 4 && outline.examFocus.length === 3, '课程知识地图保留学习路径与常见考点');
check(Boolean(outline.generatedAt), '课程知识地图带有生成时间');
check(outlinePrompt.includes('【课程名称】高等数学') && outlinePrompt.includes('8 到 10 个最核心的知识模块'), '课程知识地图提示词包含课程名称与知识模块要求');
let noCourseCode = '';
try {
  await AI.generateCourseOutline({ course: '   ', config: analysisConfig, proxy: false });
} catch (error) {
  noCourseCode = error.code;
}
check(noCourseCode === 'AI_NO_COURSE', '没有输入课程名称时拒绝生成知识地图');

const appendMessages = AI.buildQuestionMessages({
  prompt: '高等数学 · 极限',
  title: '高等数学 · 极限',
  count: 5,
  types: ['single'],
  difficulty: 'medium',
  existingQuestions: ['求极限 lim(x→0) sin x / x。', '求极限 lim(x→0) sin x / x。', '连续与可导的关系是什么？'],
});
const appendUserText = appendMessages[1].content;
check(appendUserText.includes('【已有题目（本次是追加出题，禁止重复）】'), '追加出题提示词包含已有题目区块');
check(appendUserText.includes('连续与可导的关系是什么？'), '追加出题提示词列出已有题目');
check(appendUserText.split('求极限 lim(x→0) sin x / x。').length - 1 === 1, '追加出题提示词对已有题目去重');
const normalUserText = AI.buildQuestionMessages({
  prompt: '高等数学 · 极限',
  title: '高等数学 · 极限',
  count: 5,
  types: ['single'],
  difficulty: 'medium',
})[1].content;
check(!normalUserText.includes('【已有题目（本次是追加出题，禁止重复）】'), '普通出题提示词不包含已有题目区块');

let appendCalls = 0;
let appendPromptHasExisting = true;
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  appendCalls += 1;
  const text = payload.messages.map((message) => message.content).join('\n');
  if (!text.includes('已有旧题：极限的定义')) appendPromptHasExisting = false;
  const countMatch = text.match(/共 (\d+) 题：/);
  const batchCount = Math.min(20, Number(countMatch?.[1]) || 1);
  const questions = Array.from({ length: batchCount }, (_, index) => ({
    type: 'single',
    stem: `追加测试题 ${appendCalls}-${index + 1}：关于极限性质的说法。`,
    options: ['说法甲', '说法乙', '说法丙', '说法丁'],
    answer: 0,
    explanation: '测试解析。',
  }));
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({ title: '高等数学追加', subject: '高等数学', questions }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
  };
};
const appended = await AI.generateQuestionsWithAI({
  prompt: '高等数学 · 极限',
  title: '高等数学追加',
  count: 21,
  types: ['single'],
  difficulty: 'medium',
  existingQuestions: ['已有旧题：极限的定义'],
  config: analysisConfig,
  proxy: false,
});
check(appendCalls === 2 && appendPromptHasExisting, '分批追加出题时每一批都携带已有题目');
check(appended.questions.length === 21, '分批追加出题的题目合并完整');
check(appended.description.includes('共 21 道题'), '追加出题使用最终题目总数');

console.log('7. 多选题');
const fourTypeMessages = AI.buildQuestionMessages({
  prompt: '数据结构',
  title: '多选题测试',
  count: 5,
  types: ['single', 'multi', 'judge', 'fill'],
  difficulty: 'medium',
});
const fourTypeText = fourTypeMessages.map((message) => message.content).join('\n');
check(
  fourTypeText.includes('单选题 2 道') && fourTypeText.includes('多选题 1 道') && fourTypeText.includes('判断题 1 道') && fourTypeText.includes('填空题 1 道'),
  '四种题型的配额正确',
);
check(fourTypeText.includes('"type":"multi"') && fourTypeText.includes('"answer":[0,2]'), '提示词包含多选题 JSON 示例');
check(fourTypeText.includes('至少包含 2 个正确下标') && fourTypeText.includes('至少 2 个正确选项'), '提示词明确多选题的答案规则');

const multiRaw = {
  type: 'multi',
  stem: '以下哪些是偶数？',
  options: ['A. 2', 'B. 3', 'C. 4', 'D. 5'],
  answer: [0, 2],
  explanation: '2 和 4 是偶数。',
};
const normalizedMulti = AI.normalizeQuestion(multiRaw, ['multi']);
check(normalizedMulti?.type === 'multi' && normalizedMulti.options.join(',') === '2,3,4,5', '多选题归一化并移除选项前缀');
check(normalizedMulti?.answer.join(',') === '0,2', '多选题保留正确选项下标');
const multiByLetters = AI.normalizeQuestion(
  { type: '多选题', stem: '以下哪些是偶数？', options: ['2', '3', '4', '5'], answer: ['A', 'C'] },
  ['multi'],
);
check(multiByLetters?.answer.join(',') === '0,2', '多选题支持字母数组答案');
const multiByString = AI.normalizeQuestion(
  { type: 'multiple_answers', stem: '以下哪些是偶数？', options: ['2', '3', '4', '5'], answer: 'A、C' },
  ['multi'],
);
check(multiByString?.answer.join(',') === '0,2', '多选题兼容常见类型名与字符串答案');
const multiByText = AI.normalizeQuestion(
  { type: 'multi', stem: '以下哪些是水果？', options: ['苹果', '石头', '橘子', '木头'], answer: ['橘子', '苹果'] },
  ['multi'],
);
check(multiByText?.answer.join(',') === '0,2', '多选题支持按选项文本匹配并排序');
check(AI.normalizeQuestion({ ...multiRaw, answer: [0] }, ['multi']) === null, '只有一个正确选项时不识别为多选题');
check(AI.normalizeQuestion({ ...multiRaw, answer: [0, 1, 2, 3] }, ['multi']) === null, '所有选项都正确时不识别为多选题');
check(AI.normalizeQuestion(multiRaw, ['single']) === null, '未选择的题型不会被保留');
const multiFiltered = AI.normalizeAiQuestions(
  [multiRaw, { type: 'single', stem: '不允许的单选题', options: ['A', 'B', 'C', 'D'], answer: 0 }],
  ['multi'],
);
check(multiFiltered.length === 1 && multiFiltered[0].type === 'multi', '多选题按允许题型筛选');

console.log('8. 大题与按题型题量');
const fiveTypeMessages = AI.buildQuestionMessages({
  prompt: 'TCP 三次握手',
  title: '大题测试',
  count: 99,
  types: ['single', 'multi', 'judge', 'fill', 'essay'],
  typeCounts: { single: 4, multi: 2, judge: 2, fill: 1, essay: 2 },
  difficulty: 'medium',
});
const fiveTypeText = fiveTypeMessages.map((message) => message.content).join('\n');
check(
  fiveTypeText.includes('共 11 题：单选题 4 道、多选题 2 道、判断题 2 道、填空题 1 道、大题 2 道'),
  '提示词严格采用各题型指定数量',
);
check(fiveTypeText.includes('"type":"essay"') && fiveTypeText.includes('"keywords"'), '提示词包含大题与评分关键词 JSON 示例');
check(fiveTypeText.includes('3 到 5 个关键词或关键步骤') && fiveTypeText.includes('合计 10 分'), '提示词明确大题的评分点与分值要求');
const exactQuota = AI.allocateTypes(99, ['single', 'essay', 'fill'], { single: 2, essay: 3, fill: 4 });
check(exactQuota.single === 2 && exactQuota.essay === 3 && exactQuota.fill === 4 && exactQuota.judge === 0, 'AI 题型配额采用指定数量并忽略未选题型');

const essayRaw = {
  type: 'essay',
  stem: '简述 TCP 三次握手的过程。',
  answer: '客户端发送 SYN，服务器回复 SYN-ACK，客户端发送 ACK。',
  keywords: [
    { text: '客户端发送 SYN', alternatives: ['客户端发起同步'], points: 4 },
    { text: '服务器回复 SYN-ACK', alternatives: [], points: 3 },
    { text: '客户端发送 ACK', alternatives: ['最终确认'], points: 3 },
  ],
  maxScore: 10,
  explanation: '按三个关键步骤给分。',
};
const normalizedEssay = AI.normalizeQuestion(essayRaw, ['essay']);
check(normalizedEssay?.type === 'essay' && normalizedEssay.answer.includes('SYN-ACK'), '大题归一化并保留完整参考答案');
check(normalizedEssay?.keywords.length === 3 && normalizedEssay.keywords[0].alternatives[0] === '客户端发起同步', '大题保留关键词与同义表述');
check(normalizedEssay?.keywords.map((item) => item.points).join(',') === '4,3,3' && normalizedEssay.maxScore === 10, '大题保留各评分点分值');
const essayByString = AI.normalizeQuestion(
  {
    type: '简答题',
    stem: '说明可靠传输的实现方式。',
    answer: '确认重传、流量控制、拥塞控制。',
    keywords: '确认重传（4分）；流量控制（3分）；拥塞控制（3分）',
  },
  ['essay'],
);
check(essayByString?.type === 'essay' && essayByString.keywords.length === 3, '大题兼容简答题类型名与字符串评分点');
check(essayByString?.maxScore === 10 && essayByString.keywords[0].text.includes('确认重传'), '字符串评分点去除分值说明');
const essayNoPoints = AI.normalizeQuestion(
  { type: 'essay', stem: '说明三次握手。', answer: '三次握手建立连接。', keywords: ['三次握手', '建立连接'], maxScore: 10 },
  ['essay'],
);
check(essayNoPoints?.keywords.map((item) => item.points).join(',') === '5,5' && essayNoPoints.maxScore === 10, '未写分值的评分点按满分均分');
const essayFromAnswer = AI.normalizeQuestion(
  {
    type: 'essay',
    stem: '简述 TCP 四次挥手。',
    answer: '客户端发送 FIN，服务器回复 ACK，服务器发送 FIN，客户端回复 ACK。',
  },
  ['essay'],
);
check(essayFromAnswer?.type === 'essay' && essayFromAnswer.keywords.length >= 2, '没有单独关键词时从参考答案提取评分点');
const essayInferred = AI.normalizeQuestion(
  {
    stem: '简述 TCP 三次握手。',
    answer: 'SYN、SYN-ACK、ACK。',
    keywords: [{ text: 'SYN', points: 4 }, { text: 'SYN-ACK', points: 3 }, { text: 'ACK', points: 3 }],
  },
  ['essay'],
);
check(essayInferred?.type === 'essay', '未写题型时可根据关键词字段推断为大题');
check(AI.normalizeQuestion({ type: 'essay', stem: '没有答案的大题' }, ['essay']) === null, '既没有参考答案也没有评分点时不保留大题');
check(AI.normalizeQuestion(essayRaw, ['single']) === null, '未要求大题时过滤掉大题');

const essayBatchPrompts = [];
fetchHandler = async (url, options) => {
  const payload = JSON.parse(options.body);
  const text = payload.messages.map((message) => message.content).join('\n');
  essayBatchPrompts.push(text);
  const spec = [
    ['单选题', 'single'],
    ['多选题', 'multi'],
    ['判断题', 'judge'],
    ['填空题', 'fill'],
    ['大题', 'essay'],
  ];
  const questions = [];
  const batchNo = essayBatchPrompts.length;
  for (const [label, type] of spec) {
    const match = text.match(new RegExp(`${label} (\\d+) 道`));
    const count = Number(match?.[1]) || 0;
    for (let index = 0; index < count; index += 1) {
      const stem = `大题分批测试 ${batchNo}-${type}-${index + 1}`;
      if (type === 'single') {
        questions.push({ type, stem, options: ['甲', '乙', '丙', '丁'], answer: 0, explanation: '测试解析' });
      } else if (type === 'multi') {
        questions.push({ type, stem, options: ['甲', '乙', '丙', '丁'], answer: [0, 1], explanation: '测试解析' });
      } else if (type === 'judge') {
        questions.push({ type, stem, answer: true, explanation: '测试解析' });
      } else if (type === 'fill') {
        questions.push({ type, stem: `${stem} ____`, answer: ['测试'], explanation: '测试解析' });
      } else {
        questions.push({
          type,
          stem,
          answer: '测试参考答案。',
          keywords: [{ text: '测试关键词一', points: 5 }, { text: '测试关键词二', points: 5 }],
          maxScore: 10,
          explanation: '按关键词给分。',
        });
      }
    }
  }
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [
          {
            message: { content: JSON.stringify({ title: '大题分批测试', subject: '测试课程', questions }) },
            finish_reason: 'stop',
          },
        ],
      }),
  };
};
const essayBatchResult = await AI.generateQuestionsWithAI({
  prompt: '测试课程',
  title: '大题分批测试',
  count: 50,
  types: ['single', 'multi', 'judge', 'fill', 'essay'],
  typeCounts: { essay: 9, single: 1 },
  difficulty: 'medium',
  config: analysisConfig,
  proxy: false,
});
check(essayBatchPrompts.length === 2, '包含大题的较多题量会自动分批');
check(essayBatchPrompts.every((text) => /共 (?:[1-8]) 题/.test(text)), '每批不超过大题批次上限 8 题');
check(essayBatchPrompts.some((text) => text.includes('单选题 1 道') && text.includes('大题 7 道')) && essayBatchPrompts.some((text) => text.includes('大题 2 道')), '分批时按题型保留各自配额');
check(essayBatchResult.questions.length === 10 && essayBatchResult.requested === 10, '分批后题目总数按指定题型数量合计');
const essayBatchCounts = essayBatchResult.questions.reduce(
  (counts, question) => {
    counts[question.type] = (counts[question.type] || 0) + 1;
    return counts;
  },
  { single: 0, multi: 0, judge: 0, fill: 0, essay: 0 },
);
check(essayBatchCounts.essay === 9 && essayBatchCounts.single === 1, '分批后每种题型数量与指定值一致');
check(essayBatchResult.typeCounts.essay === 9 && essayBatchResult.typeCounts.single === 1, 'AI 结果返回题型配额');
let essayLimitError = '';
try {
  await AI.generateQuestionsWithAI({
    prompt: '测试课程',
    title: '超限测试',
    count: 1,
    types: ['essay'],
    typeCounts: { essay: 101 },
    difficulty: 'medium',
    config: analysisConfig,
    proxy: false,
  });
} catch (error) {
  essayLimitError = error.code || error.message;
}
check(essayLimitError === 'AI_COUNT_LIMIT', '各题型数量合计超过 100 题时拒绝生成');

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
