import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const context = vm.createContext({ console, crypto: globalThis.crypto, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync(path.join(root, 'ai.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'vision.js'), 'utf8'), context);
const Vision = context.TilianVision;

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  } else {
    console.log(`  ✓ ${message}`);
  }
}

console.log('图片试卷识别模块测试');
console.log('----------------------');
console.log('1. 模型配置检查');
check(Vision.checkVisionReady({ baseUrl: '', model: 'gpt-4o' }).ready === false, '缺少 Base URL 时提示未就绪');
check(Vision.checkVisionReady({ baseUrl: 'https://example.com/v1', model: '' }).ready === false, '缺少图片模型时提示未就绪');
const ready = Vision.checkVisionReady({ baseUrl: 'https://example.com/v1', model: 'qwen-vl-max' });
check(ready.ready && ready.text.includes('qwen-vl-max'), '支持视觉的模型配置可进入识别');

console.log('2. 视觉模型 JSON 规范化');
const normalized = Vision.normalizeVisionPayload({
  title: '高数测试卷',
  subject: '高等数学',
  papers: [
    {
      label: '试卷一',
      questions: [
        {
          type: 'single',
          stem: "设 \\(f(x)=x^2\\)，则 \\(f'(2)\\) 等于（ ）",
          options: ['\\(2\\)', '\\(4\\)', '\\(8\\)', '\\(16\\)'],
          answer: 'B',
          explanation: "\\(f'(x)=2x\\)。",
        },
        {
          type: 'multi',
          stem: '下列哪些是偶函数？',
          options: ['\\(x^2\\)', '\\(x\\)', '\\(\\cos x\\)', '\\(x^3\\)'],
          answer: ['A', 'C'],
        },
        {
          type: 'judge',
          stem: '\\(\\int_0^1 x\\,dx = 1/2\\)。',
          answer: false,
        },
        {
          type: 'fill',
          stem: '计算 \\(\\int_0^1 2x\\,dx = ____\\)。',
          answer: ['1'],
        },
        {
          type: 'essay',
          stem: '求 \\(\\lim_{x\\to 0}\\frac{\\sin x}{x}\\)。',
          answer: '利用重要极限 \\(\\lim_{x\\to 0}\\frac{\\sin x}{x}=1\\)，所以原式等于 1。',
          maxScore: 10,
        },
      ],
    },
    {
      label: '试卷二',
      questions: [
        {
          type: 'single',
          stem: '没有答案的题',
          options: ['甲', '乙'],
          answer: null,
        },
        {
          type: 'fill',
          stem: '两个空 ____ 和 ____',
          answer: ['1', '2'],
        },
      ],
    },
  ],
});
check(normalized.title === '高数测试卷' && normalized.subject === '高等数学', '保留模型返回的标题和课程名');
check(normalized.questions.length === 5, '完整题目被保留');
check(normalized.skipped === 2, '无答案题和多空填空题被跳过而不是伪造');
const single = normalized.questions[0];
check(single.type === 'single' && single.answer === 1 && single.options.length === 4, '单选题字母答案转成选项索引');
check(single.stem.includes('\\(f(x)=x^2\\)'), '题干保留 LaTeX 定界符供前端渲染');
check(single.stem.startsWith('【试卷一】'), '多套试卷的题目标记试卷来源');
const multi = normalized.questions[1];
check(multi.type === 'multi' && Array.isArray(multi.answer) && multi.answer.join(',') === '0,2', '多选题多个字母答案正确还原');
check(normalized.questions[2].type === 'judge' && normalized.questions[2].answer === false, '判断题 true/false 正确转换');
check(normalized.questions[3].type === 'fill' && normalized.questions[3].answer.join('|') === '1', '填空题答案转成数组');
check(
  normalized.questions[4].type === 'essay' &&
    normalized.questions[4].answer.includes('\\lim') &&
    normalized.questions[4].keywords?.length > 0,
  '大题保留参考公式并生成评分点',
);

console.log('3. 错误返回');
let emptyError = '';
try {
  Vision.normalizeVisionPayload({ title: '空' });
} catch (error) {
  emptyError = error.message;
}
check(emptyError.includes('没有 questions'), '空结果给出可读错误');
let invalidError = '';
try {
  Vision.normalizeVisionPayload({ title: '空', questions: [{ type: 'single', stem: '题目', options: ['甲', '乙'], answer: null }] });
} catch (error) {
  invalidError = error.message;
}
check(invalidError.includes('没有识别出可用的完整题目'), '全部题目缺少答案时明确报错');

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
