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

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
