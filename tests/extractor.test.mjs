import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const code = fs.readFileSync(path.join(root, 'extractor.js'), 'utf8');
const context = vm.createContext({ console, TextDecoder, TextEncoder, URL });
vm.runInContext(code, context);
const Extractor = context.TilianExtractor;

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  } else {
    console.log(`  ✓ ${message}`);
  }
}

console.log('课程文件模块测试');
console.log('----------------');

console.log('1. 文件名与格式校验');
check(Extractor.getExtension('操作系统-第3章.PDF') === 'pdf', '扩展名不区分大小写');
check(Extractor.cleanFileStem('2024-2025-1C语言期中试卷(1).doc') === 'C语言', '清理扩展名、学年和试卷标记');
check(Extractor.detectSourceKind('C语言期中试卷.doc') === '期中试卷', '识别试卷类型');
check(Extractor.detectSourceKind('操作系统-第3章.pptx') === '第3章', '识别章节类型');
check(Extractor.detectSourceKind('操作系统课件.pptx') === '课件', '识别课件类型，不把扩展名本身当作关键词');
check(Extractor.validateFile({ name: '课程.txt', size: 100 }) === 'txt', '支持 TXT');
let unsupported = '';
try {
  Extractor.validateFile({ name: '课程.ppt', size: 100 });
} catch (error) {
  unsupported = error.code;
}
check(unsupported === 'FILE_UNSUPPORTED', '拒绝旧版 PPT 并给出错误码');
let tooLarge = '';
try {
  Extractor.validateFile({ name: '课程.pdf', size: 31 * 1024 * 1024 });
} catch (error) {
  tooLarge = error.code;
}
check(tooLarge === 'FILE_TOO_LARGE', '拒绝超过 30 MB 的文件');

console.log('2. 长资料采样');
const paragraphs = Array.from({ length: 200 }, (_, index) => `第${index}段。这是第${index}段课程知识点，包含概念、方法和例子。`);
const longText = paragraphs.join('\n');
const condensed = Extractor.condenseText(longText, 1800);
check(condensed.length <= 1800, '采样结果不超过字数上限');
check(condensed.includes('第0段') && condensed.includes('第199段'), '采样同时保留开头与结尾');
check(Extractor.condenseText('短资料', 1800) === '短资料', '未超过上限时原样返回');

console.log('3. 课程识别');
const cLanguage = Extractor.recognizeCourse({
  fileName: '2024-2025-1C语言期中试卷(1).doc',
  text: 'C语言期中试题：指针、数组、函数、结构体、scanf、printf、递归。',
});
check(cLanguage.course === 'C 语言程序设计', '根据文件名和内容识别 C 语言');
check(cLanguage.confidence === 'high', 'C 语言识别置信度高');
check(cLanguage.suggestedTitle.includes('期中试卷'), '标题包含试卷类型');

const dataStructure = Extractor.recognizeCourse({
  fileName: '期中试卷.pdf',
  text: '数据结构期末复习：线性表、栈、队列、二叉树、图的遍历、最小生成树、哈希表、时间复杂度。',
});
check(dataStructure.course === '数据结构', '根据内容识别数据结构');
check(dataStructure.confidence === 'medium', '仅凭内容识别为中等置信度');

const osFile = Extractor.recognizeCourse({
  fileName: 'chapter3.pptx',
  text: '进程调度 线程 死锁 银行家算法 虚拟内存 页表 文件系统 信号量 PV操作',
});
check(osFile.course === '操作系统', '根据内容识别操作系统');

const explicit = Extractor.recognizeCourse({
  fileName: '课程文件.pdf',
  text: '课程名称：高等数学\n导数与微分、定积分、极限、偏导数、重积分、无穷级数。',
});
check(explicit.course === '高等数学', '识别文件内显式写出的课程名称');
check(explicit.confidence === 'high', '显式课程名称置信度高');

const english = Extractor.recognizeCourse({
  fileName: '英语四级真题.pdf',
  text: '大学英语四级考试 词汇 语法 阅读理解 翻译 写作 听力',
});
check(english.course === '大学英语', '根据文件名识别大学英语');

const lower = Extractor.recognizeCourse({
  fileName: '作业3.pdf',
  text: '一、选择题。下列关于矩阵和行列式的说法正确的是？特征向量、线性方程组。',
});
check(lower.confidence === 'low', '证据不足时降低置信度');
check(lower.reason.includes('核对') || lower.reason.includes('置信度较低'), '低置信度时提示用户核对');

const unknown = Extractor.recognizeCourse({
  fileName: '游戏开发职业规划.pptx',
  text: '游戏策划、团队协作、职业规划、关卡设计、项目管理。',
});
check(unknown.course.length > 0 && unknown.confidence === 'low', '无法识别时用文件名兜底并提示核对');

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
