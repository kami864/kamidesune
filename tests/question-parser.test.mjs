import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const code = fs.readFileSync(path.join(root, 'question-parser.js'), 'utf8');
const context = vm.createContext({ console });
vm.runInContext(code, context);
const Parser = context.TilianQuestionParser;

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  } else {
    console.log(`  ✓ ${message}`);
  }
}

const mixed = `2025 年期末考试题库
一、单项选择题（每题 2 分）
1. TCP 是面向____的传输层协议。
A. 连接 B. 无连接
C. 广播 D. 组播
答案：A
解析：TCP 是面向连接的可靠传输协议。
2. 下列哪个协议属于应用层？
A．HTTP
B．TCP
C．IP
D．ICMP
【答案】A
【解析】HTTP 属于应用层协议。

二、多项选择题
1. 以下哪些属于传输层协议？（多选）
A. TCP
B. UDP
C. IP
D. HTTP
【答案】AB
【解析】IP 是网络层协议，HTTP 是应用层协议。

三、判断题
1. UDP 提供可靠传输。（ ）
答案：错误
解析：UDP 不保证数据可靠到达。

四、填空题
1. TCP 通过____建立连接。
答案：三次握手

五、简答题（每题 10 分）
1. 简述 TCP 三次握手的过程。
参考答案：客户端发送 SYN，服务器回复 SYN-ACK，客户端发送 ACK。
评分标准：客户端发送 SYN（2 分）；服务器回复 SYN-ACK（3 分）；客户端发送 ACK（2 分）；连接建立（3 分）。`;

console.log('题单解析测试');
console.log('1. 标准题单');
const parsedMixed = Parser.parseQuestionBank(mixed);
check(parsedMixed.recognized === true, '识别为题库文件');
check(parsedMixed.total === 6, '共识别 6 道题');
check(parsedMixed.counts.single === 2, '单选题 2 道');
check(parsedMixed.counts.multi === 1, '多选题 1 道');
check(parsedMixed.counts.judge === 1, '判断题 1 道');
check(parsedMixed.counts.fill === 1, '填空题 1 道');
check(parsedMixed.counts.essay === 1, '大题 1 道');
check(parsedMixed.skipped === 0, '标准题单没有跳过题目');
const firstSingle = parsedMixed.questions[0];
check(firstSingle.type === 'single' && firstSingle.answer === 0, '单选题保留答案 A');
check(firstSingle.options.join('|') === '连接|无连接|广播|组播', '单行排列的四个选项正确拆分');
check(
  firstSingle.stem === 'TCP 是面向____的传输层协议。' && parsedMixed.questions[1].stem === '下列哪个协议属于应用层？',
  '原题干与原解析的中文标点保持不变',
);
check(firstSingle.explanation.includes('面向连接'), '保留选择题解析');
check(parsedMixed.questions[2].type === 'multi' && parsedMixed.questions[2].answer.join(',') === '0,1', '多选题答案 AB 转成下标 0,1');
check(parsedMixed.questions[3].type === 'judge' && parsedMixed.questions[3].answer === false, '判断题答案「错误」转为 false');
check(parsedMixed.questions[4].type === 'fill' && parsedMixed.questions[4].answer[0] === '三次握手', '填空题保留答案');
const firstEssay = parsedMixed.questions[5];
check(firstEssay.type === 'essay', '识别出大题');
check(firstEssay.answer.includes('SYN-ACK'), '保留大题参考答案');
check(firstEssay.keywords.length === 4, '大题识别出 4 个评分点');
check(firstEssay.keywords.map((item) => item.points).join(',') === '2,3,2,3', '评分点保留各自分值');
check(firstEssay.maxScore === 10, '大题满分合计 10 分');
check(firstEssay.keywords[0].text.includes('客户端发送 SYN'), '评分点文本去除分值说明');
check(Parser.parseQuestionBank('').recognized === false, '空文本不识别为题库');

console.log('2. 行内选项与无小节标题的题单');
const inline = `1. 以下哪些说法正确？（多选） A. 甲 B. 乙 C. 丙 D. 丁
答案：A、C
2. 地球是圆的。
答案：对
3. 水的化学式是____。
答案：H2O
4. 简述光合作用的意义。
参考答案：光合作用把光能转化为化学能，并释放氧气，是生物能量和有机物的来源。
评分标准：光能转化为化学能（4 分）、释放氧气（3 分）、生物能量和有机物来源（3 分）`;
const parsedInline = Parser.parseQuestionBank(inline);
check(parsedInline.total === 4, '连续题号共识别 4 道题');
check(parsedInline.counts.multi === 1 && parsedInline.counts.judge === 1 && parsedInline.counts.fill === 1 && parsedInline.counts.essay === 1, '四种题型自动推断正确');
check(parsedInline.questions[0].options.join('|') === '甲|乙|丙|丁', '题干同行的选项可以拆分');
check(parsedInline.questions[0].answer.join(',') === '0,2', '多选题识别顿号分隔答案');
check(parsedInline.questions[1].answer === true, '判断题答案「对」转为 true');
check(parsedInline.questions[2].answer[0] === 'H2O', '无小节标题的填空题仍可识别');
check(parsedInline.questions[3].type === 'essay', '以「简述」开头的题目识别为大题');
check(parsedInline.questions[3].maxScore === 10, '没有指定分值的大题仍按 10 分计算');
check(parsedInline.questions[3].keywords.every((item) => item.points > 0), '每个评分点都有分值');

console.log('3. 大题评分点降级与异常题');
const fallback = `1. 简述 TCP 挥手过程。
参考答案：客户端发送 FIN；服务器回复 ACK；服务器发送 FIN；客户端回复 ACK。
2. 缺少答案的题目
A. 一
B. 二
3. 请写出一个分数点。
参考答案：答出关键词即可。
评分标准：每点 2 分：可靠性、可靠性、有序性
4. 这道选择题只有两个选项
A. 甲
B. 乙`;
const parsedFallback = Parser.parseQuestionBank(fallback);
check(parsedFallback.questions[0]?.type === 'essay', '没有评分标准的大题仍可导入');
check(parsedFallback.questions[0]?.keywords.length === 4, '按参考答案拆分出关键步骤');
check(parsedFallback.skipped >= 1, '缺少答案或选项的题目被跳过');
check(parsedFallback.warnings.some((warning) => warning.includes('跳过')), '跳过题目时给出提示');
check(parsedFallback.questions.some((question) => question.type === 'essay' && question.keywords.some((item) => item.text.includes('可靠性'))), '每点分值与去重评分点生效');
const fallbackScoring = Parser.parseQuestionBank('1. 简答题\n答案：甲；乙\n评分标准：每点 2 分：可靠、有序');
check(fallbackScoring.questions[0]?.maxScore === 4, '「每点 2 分」时各评分点累加');
const directScoring = Parser.parseScoringKeywords('建立连接（2分）；数据传输（3分）；释放连接（2分）', 10);
check(directScoring.keywords.reduce((sum, item) => sum + item.points, 0) === 7, '评分点分值与满分不一致时以实际分值合计为准');

console.log('4. 普通课程资料不会被误判');
const notes = `计算机网络笔记
1. 计算机网络是一组自治计算机通过通信链路互连。
2. 数据链路层负责相邻节点之间的数据传输。
3. 网络层负责将分组从源主机传送到目的主机。`;
const parsedNotes = Parser.parseQuestionBank(notes);
check(parsedNotes.recognized === false && parsedNotes.total === 0, '没有答案的课程笔记不会被当成题库');
const prose = 'TCP 是一种面向连接的协议。它通过三次握手建立连接。UDP 不保证可靠性。';
check(Parser.parseQuestionBank(prose).recognized === false, '普通说明文字不会被当成题库');

console.log('5. 集中答案区与简答题小问');
const centralized = `选 择 题
1．第一道题的正确答案是（ ）
A．甲B．乙C．丙D．丁
2．第二道题的正确答案是（ ）
A 甲 B 乙 C 丙 D 丁
3．第三道题的正确答案是（ ）
Ａ．甲　Ｂ．乙　Ｃ．丙　Ｄ．丁
4．第四道题的正确答案是（ ）
A．甲 B．乙 C．丙 D．丁
1-2 BC，3-4 AD
简 答 题
1．关于第一个简答题：
（1）小问一是什么？
（2）小问二是什么？
2．第二个简答题。
答案：
1．答案：（1）第一个要点。
（2）第二个补充。
2答案：第二个简答题的参考答案。`;
const parsedCentralized = Parser.parseQuestionBank(centralized);
check(parsedCentralized.recognized && parsedCentralized.total === 6, '集中答案区可以还原选择题与简答题');
check(
  parsedCentralized.counts.single === 4 && parsedCentralized.counts.essay === 2 && parsedCentralized.counts.fill === 0,
  '底部按题号对应的答案能正确套回各选择题',
  JSON.stringify(parsedCentralized.counts),
);
check(parsedCentralized.skipped === 0, '有集中答案区时不会再把题目判成缺少答案');
check(
  parsedCentralized.questions.slice(0, 4).map((question) => question.answer).join(',') === '1,2,0,3',
  '范围答案串按 1-2 BC、3-4 AD 正确映射',
);
check(
  parsedCentralized.questions.slice(0, 4).every((question) => question.options?.join('|') === '甲|乙|丙|丁'),
  '全角选项、无空格连排选项和空格分隔选项均可识别',
);
check(
  parsedCentralized.questions[3].stem === '第四道题的正确答案是（ ）',
  '集中答案行不会被当成题目内容或选项',
);
const shortEssays = parsedCentralized.questions.filter((question) => question.type === 'essay');
check(shortEssays.length === 2, '简答题中的（1）（2）仍是小问，不会被拆成新题');
check(
  shortEssays[0].stem.includes('（1）小问一是什么？') && shortEssays[0].stem.includes('（2）小问二是什么？'),
  '简答题题干保留全部小问',
);
check(
  shortEssays[0].answer.includes('第一个要点') && shortEssays[0].answer.includes('第二个补充') && !shortEssays[0].answer.includes('第二道题'),
  '简答题底部答案按题号合并对应的小问答案',
);
check(shortEssays[1].answer === '第二个简答题的参考答案。', '无编号点的「2答案：」也能对应到第 2 题');
check(
  shortEssays.every((question) => Array.isArray(question.keywords) && question.keywords.length > 0),
  '集中答案还原的大题也会生成关键词评分点',
);
const spacedHeading = '选 择 题\n1．没有选项的题目（ ）\n答案：B';
const parsedMissingOptions = Parser.parseQuestionBank(spacedHeading);
check(parsedMissingOptions.total === 0 && parsedMissingOptions.skipped === 1, '只有图片、没有可读选项的选择题会跳过而不是变成填空题');
check(parsedMissingOptions.warnings.some((warning) => warning.includes('选择题缺少有效选项')), '缺少选项时给出可读提示');

console.log('6. Word 表格中的小数百分比不当作题号');
const withTable = `选 择 题
1．下表是某资料：
国家
11．7%
12．8%
8．5%
上述材料表明（ ）
①材料一②材料二
A．甲 B．乙 C．丙 D．丁
答案：C`;
const parsedWithTable = Parser.parseQuestionBank(withTable);
check(parsedWithTable.total === 1 && parsedWithTable.counts.single === 1 && parsedWithTable.skipped === 0, '表格里的 11．7% 等数值不会生成假题目或导致原题被跳过');
check(
  parsedWithTable.questions[0]?.stem.includes('11．7%') && parsedWithTable.questions[0]?.stem.includes('12．8%') && parsedWithTable.questions[0]?.stem.includes('上述材料表明'),
  '表格文字仍保留在当前题干中',
);
check(parsedWithTable.questions[0]?.answer === 2 && parsedWithTable.questions[0]?.options?.join('|') === '甲|乙|丙|丁', '含表格的题目选项与答案仍能正确解析');

console.log('7. 整图选项与题目配图');
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const figureText = `选 择 题
1．从图片中选择正确答案（ ）
[[题炼图片:1]]
答案：B
2．普通文字题
A．甲 B．乙 C．丙 D．丁
答案：C
简 答 题
1．结合图片说明材料内容。
[[题炼图片:2]]
参考答案：图片反映了近代史的重要事件。`;
const parsedFigures = Parser.parseQuestionBank(figureText, {
  images: [
    { id: 1, dataUrl: tinyPng },
    { id: 2, dataUrl: tinyPng },
  ],
});
check(parsedFigures.total === 3 && parsedFigures.skipped === 0, '整图选项题与带图简答题都能导入');
check(parsedFigures.counts.single === 2 && parsedFigures.counts.essay === 1, '整图选择题识别为选择题而不是填空题');
const figureChoice = parsedFigures.questions[0];
check(
  figureChoice.type === 'single' &&
    figureChoice.answer === 1 &&
    figureChoice.options?.join('|') === '图 A|图 B|图 C|图 D',
  '没有文字选项时生成 A/B/C/D 选项并匹配答案 B',
);
check(figureChoice.figures?.length === 1 && figureChoice.figures[0] === tinyPng, '选择题保留原始题目配图');
check(figureChoice.stem === '从图片中选择正确答案（ ）' && !figureChoice.stem.includes('题炼图片'), '图片标记不会混入题干');
check(parsedFigures.questions[1].options?.join('|') === '甲|乙|丙|丁', '普通文字选择题不受图片题影响');
check(parsedFigures.questions[2].figures?.length === 1 && parsedFigures.questions[2].answer.includes('近代史'), '简答题同样保留题目配图和参考答案');
check(parsedFigures.figureCount === 2, '解析结果统计题目配图数量');
const noFigures = Parser.parseQuestionBank('选 择 题\n1．图片题（ ）\n[[题炼图片:1]]\n答案：B');
check(noFigures.total === 0 && noFigures.skipped === 1, '没有读取到图片数据时不会生成残缺的图片题');

console.log('8. 自动编号、下划线答案与内联公式');
const embeddedExamText = `选择题（每小题3分，共6分）
1. 下列式子正确的是（ C ）：
（A） [[题炼公式:1|11|10]] （B）[[题炼公式:2|12|10]]
（C）[[题炼公式:3|13|10]] （D）[[题炼公式:4|14|10]]
2. 第二题的答案为（ A ）：
（A）甲 （B）乙 （C）丙 （D）丁
填空题（每小题3分）
1. 计算结果为[[u]] [[/u]][[题炼公式:5|15|10]][[u]] 。[[/u]]
三、计算题.
1. 求[[题炼公式:6|16|10]]的值。（5分）
[[题炼公式:7|17|10]]（5分）`;
const embeddedFormulas = Array.from({ length: 7 }, (_, index) => ({
  id: index + 1,
  dataUrl: tinyPng,
  width: 20 + index,
  height: 10,
}));
const embeddedParsed = Parser.parseQuestionBank(embeddedExamText, { formulas: embeddedFormulas });
check(
  embeddedParsed.total === 4 &&
    embeddedParsed.counts.single === 2 &&
    embeddedParsed.counts.fill === 1 &&
    embeddedParsed.counts.essay === 1,
  '无显式「答案：」的试卷可用括号答案、下划线填空和分数行原题导入',
);
check(
  embeddedParsed.questions[0]?.answer === 2 && embeddedParsed.questions[0]?.options?.length === 4,
  '括号内答案从题干剥离并转换为选项索引',
);
check(
  embeddedParsed.questions[0]?.options.every((option) => option.includes('[[公式:')) &&
    embeddedParsed.questions[0]?.formulas?.length === 4,
  '题干和四个选项中的内联公式均按位置保留',
);
check(
  embeddedParsed.questions[1]?.answer === 0 && embeddedParsed.questions[1]?.options?.join('|') === '甲|乙|丙|丁',
  '重复或错位的 Word 自动编号不影响选项字母顺序',
);
const embeddedFill = embeddedParsed.questions[2];
check(
  embeddedFill?.type === 'fill' &&
    embeddedFill?.stem.includes('____') &&
    embeddedFill?.answer?.some((item) => item.includes('[[公式:')) &&
    embeddedFill?.formulas?.length >= 1,
  '下划线内的公式答案被分离出来，题干保留下划线空位',
);
check(
  embeddedParsed.questions[3]?.type === 'essay' &&
    embeddedParsed.questions[3]?.answer.includes('[[公式:') &&
    !embeddedParsed.questions[3]?.stem.includes('题炼公式'),
  '计算题的题干与参考答案分别保留公式图',
);
check(embeddedParsed.skipped === 0 && embeddedParsed.formulaCount >= 7, '内联公式试卷无跳过并统计公式数量');

console.log('9. 多套试卷按套匹配参考答案');
const multiSetText = `高等数学（下）试卷一
一、填空题
（1）第一套填空题[[题炼公式:1|20|10]]
二、选择题
（1）第一套选择题[[题炼公式:2|20|10]]（ ）
A. 甲 B. 乙 C. 丙 D. 丁
三、计算题
1、求第一套计算题[[题炼公式:3|20|10]]
2、求第一套计算题二[[题炼公式:4|20|10]]
高等数学（下）试卷二
一、填空题
（1）第二套填空题[[题炼公式:5|20|10]]
二、选择题
（1）第二套选择题[[题炼公式:6|20|10]]（ ）
A. 甲 B. 乙 C. 丙 D. 丁
三、计算题
1、求第二套计算题[[题炼公式:7|20|10]]
2、求第二套计算题二[[题炼公式:8|20|10]]
高等数学（下）模拟试卷一参考答案
一、填空题：
1.[[题炼公式:9|20|10]]
二、选择题：
1.[[题炼公式:10|20|10]]
三、计算题
1、解：[[题炼公式:11|20|10]]
2、解：[[题炼公式:12|20|10]]
高等数学（下）模拟试卷二参考答案
一、填空题：
1.[[题炼公式:13|20|10]]
二、选择题：
1.[[题炼公式:14|20|10]]
三、计算题
1、解：[[题炼公式:15|20|10]]
2、解：[[题炼公式:16|20|10]]`;
const multiFormulas = Array.from({ length: 16 }, (_, index) => ({
  id: index + 1,
  dataUrl: tinyPng,
  width: 30 + index,
  height: 10,
  textParts:
    index + 1 === 10 ? ['B'] : index + 1 === 14 ? ['D'] : index + 1 === 9 || index + 1 === 13 ? ['1'] : [],
}));
const multiParsed = Parser.parseQuestionBank(multiSetText, { formulas: multiFormulas });
check(
  multiParsed.total === 8 &&
    multiParsed.counts.fill === 2 &&
    multiParsed.counts.single === 2 &&
    multiParsed.counts.essay === 4,
  '两套试卷的填空、选择和计算题都能按套拆开',
);
check(multiParsed.skipped === 0, '多选题卷没有因为题号重新从 1 开始而漏题');
check(
  multiParsed.questions[1]?.answer === 1 &&
    multiParsed.questions.filter((question) => question.type === 'single')[1]?.answer === 3,
  '每套试卷的选择题答案使用本套答案区的字母',
);
check(
  multiParsed.questions[0]?.stem.includes('第一套填空题') &&
    multiParsed.questions[4]?.stem.includes('第二套填空题') &&
    multiParsed.questions[4]?.answer?.[0]?.includes('[[公式:'),
  '两套试卷的题干与参考答案没有错配',
);
const missingFormulaData = Parser.parseQuestionBank('选 择 题\n1．含公式[[题炼公式:1|20|10]]（ ）\nA．甲 B．乙 C．丙 D．丁\n答案：A');
check(
  missingFormulaData.total === 0 && missingFormulaData.warnings.some((warning) => warning.includes('公式图片还没有完全转换')),
  '公式图未转换成功时拒绝生成缺少公式的残缺题库',
);

console.log('');
if (failures) {
  console.error(`共 ${failures} 项失败。`);
  process.exit(1);
}
console.log('全部测试通过。');
