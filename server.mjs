#!/usr/bin/env node
/**
 * 题炼 · 本地服务
 * 做三件事：
 *   1. 提供静态页面与随项目分发的文件解析库
 *   2. 代理 OpenAI 兼容的 /chat/completions 请求，避免浏览器跨域问题
 *   3. 用本地 word-extractor 解析旧版 Word (.doc)，文件不会发往外部网络
 * 运行不需要 npm install，Node.js 18+ 即可。
 */
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const APP_NAME = '题炼';
const VERSION = '1.9.0';

const argv = process.argv.slice(2);
const noOpen = argv.includes('--no-open');
const portArg = readArg('--port') ?? process.env.PORT;
const preferredPort = Number(portArg) || 8787;
let activePort = preferredPort;

function readArg(name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  return argv[index + 1];
}

const PUBLIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/elysia.css', { file: 'elysia.css', type: 'text/css; charset=utf-8' }],
  ['/generator.js', { file: 'generator.js', type: 'text/javascript; charset=utf-8' }],
  ['/extractor.js', { file: 'extractor.js', type: 'text/javascript; charset=utf-8' }],
  ['/question-parser.js', { file: 'question-parser.js', type: 'text/javascript; charset=utf-8' }],
  ['/ai.js', { file: 'ai.js', type: 'text/javascript; charset=utf-8' }],
  ['/vision.js', { file: 'vision.js', type: 'text/javascript; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/sakura-click.js', { file: 'sakura-click.js', type: 'text/javascript; charset=utf-8' }],
  ['/favicon.svg', { file: 'favicon.svg', type: 'image/svg+xml' }],
  ['/elysia-hero.webp', { file: 'elysia-hero.webp', type: 'image/webp' }],
  ['/favicon.ico', { file: 'favicon.ico', type: 'image/x-icon' }],
]);

const MAX_BODY_BYTES = 1_500_000;
const MAX_WORD_BYTES = 35 * 1024 * 1024;
const MAX_FORMULA_BODY_BYTES = 24 * 1024 * 1024;
const MAX_FORMULA_ITEMS = 900;
const MAX_VISION_BODY_BYTES = 28 * 1024 * 1024;
const AI_TIMEOUT_MS = 150_000;
const LAN_HOST = '0.0.0.0';
const LAN_MAX_PAYLOAD_BYTES = 9 * 1024 * 1024;
const LAN_SLOT_TTL_MS = 30 * 60 * 1000;
const require = createRequire(import.meta.url);

let WordExtractor = null;
let wordExtractorLoadError = '';
try {
  WordExtractor = require(path.join(ROOT, 'vendor', 'node_modules', 'word-extractor'));
} catch (error) {
  wordExtractorLoadError = error?.message || String(error);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: { message, ...extra } });
}

async function readBody(req, limit = MAX_BODY_BYTES, tooLargeMessage = '请求内容太大，请减少生成的题目数量后重试。') {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const error = new Error(tooLargeMessage);
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readBinaryBody(req, limit) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const error = new Error('文件太大，无法读取。');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function validateChatMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return '缺少对话内容。';
  if (messages.length > 24) return '对话内容过长。';
  let messageSize = 0;
  let imageCount = 0;
  for (const message of messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role)) return '对话内容格式不正确。';
    if (typeof message.content === 'string') {
      messageSize += message.content.length;
      continue;
    }
    if (!Array.isArray(message.content) || message.role === 'assistant') return '对话内容格式不正确。';
    for (const part of message.content) {
      if (!part || typeof part !== 'object') return '对话内容格式不正确。';
      if (part.type === 'text' && typeof part.text === 'string') {
        messageSize += part.text.length;
        continue;
      }
      if (part.type === 'image_url' && typeof part.image_url?.url === 'string') {
        const url = part.image_url.url;
        if (!/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(url)) {
          return '图片格式不正确，图片识别仅支持 PNG、JPG、WebP 或 GIF。';
        }
        if (url.length > 8 * 1024 * 1024) return '单张图片太大，请压缩后重试。';
        imageCount += 1;
        messageSize += url.length;
        continue;
      }
      return '图片消息格式不正确。';
    }
  }
  if (messageSize > MAX_VISION_BODY_BYTES - 512 * 1024) return '输入内容太长，请减少图片数量或压缩图片后重试。';
  if (imageCount > 16) return '一次最多识别 16 张图片，请分批上传。';
  return '';
}

function runCommand(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(Object.assign(new Error('公式转换超时，请减少公式数量后重试。'), { statusCode: 504 }));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 20000) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 20000) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function handleConvertFormulas(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' });
    res.end('Method Not Allowed');
    return;
  }
  if (process.platform !== 'win32') {
    return sendError(res, 501, 'WMF / EMF 公式转换目前只支持 Windows 本地版。', { code: 'FORMULA_CONVERTER_UNAVAILABLE' });
  }
  let body;
  try {
    body = JSON.parse(await readBody(req, MAX_FORMULA_BODY_BYTES, '公式图片总量太大，无法转换。'));
  } catch (error) {
    return sendError(res, error.statusCode || 400, error.statusCode ? error.message : '请求格式不正确，应为 JSON。');
  }
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  if (!rawItems.length) return sendError(res, 400, '没有需要转换的公式图片。');
  if (rawItems.length > MAX_FORMULA_ITEMS) {
    return sendError(res, 413, `一次最多转换 ${MAX_FORMULA_ITEMS} 张公式图片，请减少文件内容后重试。`);
  }
  const items = [];
  for (const raw of rawItems) {
    const id = typeof raw?.id === 'number' || typeof raw?.id === 'string' ? raw.id : '';
    const dataUrl = typeof raw?.dataUrl === 'string' ? raw.dataUrl.trim() : '';
    const match = dataUrl.match(/^data:(image\/(?:x-wmf|x-emf));base64,([a-z0-9+/=\s]+)$/i);
    if (!match) return sendError(res, 400, '公式图片数据格式不正确，仅支持 WMF / EMF。');
    const base64 = match[2].replace(/\s+/g, '');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > 2 * 1024 * 1024) return sendError(res, 413, '单张公式图片超过 2 MB，无法转换。');
    items.push({
      id,
      mime: match[1].toLowerCase(),
      width: Number(raw?.width) || 0,
      height: Number(raw?.height) || 0,
      base64,
    });
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'tilian-formula-'));
  const inputFile = path.join(tempDir, 'input.json');
  const outputFile = path.join(tempDir, 'output.json');
  const script = path.join(ROOT, 'formula-converter.ps1');
  try {
    await writeFile(inputFile, JSON.stringify({ items }), 'utf8');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const result = await runCommand(
      powershell,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        script,
        '-InputFile',
        inputFile,
        '-OutputFile',
        outputFile,
      ],
      150000,
    );
    if (result.code !== 0) {
      const detail = String(result.stderr || result.stdout || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      return sendError(res, 500, `公式转换失败${detail ? `：${detail}` : '。'}`, { code: 'FORMULA_CONVERSION_FAILED' });
    }
    let output;
    try {
      output = JSON.parse(await readFile(outputFile, 'utf8'));
    } catch {
      return sendError(res, 500, '公式转换组件没有返回有效结果。', { code: 'FORMULA_CONVERSION_EMPTY' });
    }
    return sendJson(res, 200, { ok: true, items: Array.isArray(output.items) ? output.items : [] });
  } catch (error) {
    return sendError(res, error.statusCode || 500, error.message || '公式转换失败。', { code: 'FORMULA_CONVERSION_FAILED' });
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

function normalizeChatEndpoint(baseUrl) {
  let url;
  try {
    url = new URL(String(baseUrl || '').trim());
  } catch {
    throw Object.assign(new Error('Base URL 格式不正确，请填写完整的 http(s) 地址。'), { statusCode: 400 });
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw Object.assign(new Error('Base URL 只支持 http 或 https 协议。'), { statusCode: 400 });
  }
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!pathname.endsWith('/chat/completions')) {
    pathname = `${pathname}/chat/completions`;
  }
  url.pathname = pathname;
  url.hash = '';
  url.search = '';
  return url.toString();
}

function cleanUpstreamMessage(rawMessage, apiKey) {
  let message = String(rawMessage || '').trim();
  if (!message) message = '模型服务返回了错误，但未提供详细说明。';
  if (apiKey) message = message.split(apiKey).join('***');
  if (message.length > 700) message = `${message.slice(0, 700)}…`;
  return message;
}

async function handleChat(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req, MAX_VISION_BODY_BYTES, '请求内容太大，请减少图片数量或压缩图片后重试。'));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    return sendError(res, 400, '请求格式不正确，应为 JSON。');
  }

  const { baseUrl, apiKey = '', model, messages, temperature, max_tokens } = body || {};

  if (!model || typeof model !== 'string') {
    return sendError(res, 400, '缺少模型名称，请先在「AI 设置」中填写模型。');
  }
  const messageProblem = validateChatMessages(messages);
  if (messageProblem) return sendError(res, 400, messageProblem);

  let endpoint;
  try {
    endpoint = normalizeChatEndpoint(baseUrl);
  } catch (error) {
    return sendError(res, error.statusCode || 400, error.message);
  }

  const payload = {
    model: model.trim(),
    messages,
    stream: false,
  };
  if (Number.isFinite(temperature)) {
    payload.temperature = Math.max(0, Math.min(2, temperature));
  }
  if (Number.isFinite(max_tokens) && max_tokens > 0) {
    payload.max_tokens = Math.min(16_000, Math.floor(max_tokens));
  }

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (error) {
    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return sendError(
      res,
      502,
      isTimeout
        ? '模型服务响应超时，请稍后重试；如果题目较多，可以减少数量。'
        : '无法连接到模型服务，请检查 Base URL、网络连接，或本地模型是否已经启动。',
      { code: 'proxy_network_error' },
    );
  }

  let rawText;
  try {
    rawText = await upstreamResponse.text();
  } catch {
    return sendError(res, 502, '读取模型服务响应失败，请重试。', { code: 'proxy_read_error' });
  }

  let upstreamData;
  try {
    upstreamData = JSON.parse(rawText);
  } catch {
    const preview = cleanUpstreamMessage(rawText, apiKey).slice(0, 220);
    return sendError(
      res,
      upstreamResponse.ok ? 502 : upstreamResponse.status,
      upstreamResponse.ok
        ? `模型服务返回了无法解析的内容：${preview}`
        : `模型服务请求失败：${preview}`,
    );
  }

  if (!upstreamResponse.ok) {
    const upstreamError = upstreamData?.error;
    const message =
      (typeof upstreamError === 'string' ? upstreamError : upstreamError?.message) ||
      upstreamData?.message ||
      `模型服务请求失败（HTTP ${upstreamResponse.status}）。`;
    return sendJson(res, upstreamResponse.status, {
      error: {
        message: cleanUpstreamMessage(message, apiKey),
        code: upstreamError?.code || 'upstream_error',
        upstreamStatus: upstreamResponse.status,
      },
    });
  }

  return sendJson(res, 200, upstreamData);
}

const VENDOR_MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream',
  '.bin': 'application/octet-stream',
};

async function serveVendor(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }
  const relative = pathname.slice('/vendor/'.length);
  if (!relative || relative === 'node_modules' || relative.startsWith('node_modules/')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 · 页面不存在');
    return;
  }
  const vendorRoot = path.resolve(ROOT, 'vendor');
  const filePath = path.resolve(vendorRoot, relative);
  if (filePath !== vendorRoot && !filePath.startsWith(`${vendorRoot}${path.sep}`)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 · 禁止访问');
    return;
  }
  try {
    const content = await readFile(filePath);
    const type = VENDOR_MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 · 页面不存在');
  }
}

async function handleExtractWord(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' });
    res.end('Method Not Allowed');
    return;
  }
  const extension = String(req.headers['x-file-extension'] || '').toLowerCase();
  if (!['doc', 'docx'].includes(extension)) {
    return sendError(res, 400, '只支持解析 .doc 或 .docx 文件。');
  }
  if (!WordExtractor) {
    return sendError(res, 501, `旧版 Word 解析组件未能加载：${wordExtractorLoadError || '未知错误'}`, {
      code: 'WORD_PARSER_UNAVAILABLE',
    });
  }
  let buffer;
  try {
    buffer = await readBinaryBody(req, MAX_WORD_BYTES);
  } catch (error) {
    return sendError(res, error.statusCode || 400, error.message);
  }
  if (!buffer.length) return sendError(res, 400, '文件内容为空。');

  try {
    const extractor = new WordExtractor();
    const document = await extractor.extract(buffer);
    const text = String(document.getBody() || '');
    return sendJson(res, 200, {
      ok: true,
      text,
      format: extension,
    });
  } catch {
    return sendError(
      res,
      422,
      '本地服务无法读取这份 Word 文件。它可能已加密或损坏，可以尝试另存为 .docx 或 PDF。',
      { code: 'WORD_PARSE_ERROR' },
    );
  }
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }
  const entry = PUBLIC_FILES.get(pathname);
  if (!entry) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 · 页面不存在');
    return;
  }
  try {
    const filePath = path.join(ROOT, entry.file);
    const content = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': entry.type,
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`读取文件失败：${error.message}`);
  }
}

// ============================================================
// 手机同步（局域网互传）
// ============================================================
const lan = {
  server: null,
  port: 0,
  token: '',
  startedAt: 0,
  slots: { pc: null, phone: null },
};

function isLoopbackRequest(req) {
  const address = String(req.socket?.remoteAddress || '');
  return address === '::1' || address === '127.0.0.1' || address === '::ffff:127.0.0.1' || address.startsWith('127.');
}

function tokenMatches(req) {
  const supplied = String(req.headers['x-tilian-lan-token'] || '');
  if (!lan.token || !supplied) return false;
  const received = Buffer.from(supplied, 'utf8');
  const expected = Buffer.from(lan.token, 'utf8');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function getLanAddresses() {
  const list = [];
  let interfaces = {};
  try {
    interfaces = os.networkInterfaces();
  } catch {
    interfaces = {};
  }
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries || []) {
      if (!entry || entry.internal) continue;
      const family = typeof entry.family === 'string' ? entry.family : entry.family === 4 ? 'IPv4' : 'IPv6';
      if (family !== 'IPv4') continue;
      const address = String(entry.address || '');
      if (!address || address.startsWith('169.254.')) continue;
      const lower = name.toLowerCase();
      let priority = 30;
      if (address.startsWith('192.168.')) priority = 0;
      else if (address.startsWith('10.')) priority = 1;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) priority = 2;
      if (/wi-?fi|wlan|wireless|无线/.test(lower)) priority -= 3;
      else if (/ethernet|以太网/.test(lower)) priority -= 2;
      if (/virtual|vmware|virtualbox|vbox|wsl|hyper-v|vethernet|docker|tailscale|zerotier|vpn|tap|tun|loopback/.test(lower)) priority += 30;
      list.push({ address, name: String(name), priority });
    }
  }
  list.sort((a, b) => a.priority - b.priority || a.address.localeCompare(b.address));
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (seen.has(item.address)) continue;
    seen.add(item.address);
    result.push({ address: item.address, name: item.name });
  }
  return result;
}

function pruneLanSlots(now = Date.now()) {
  for (const target of ['pc', 'phone']) {
    const slot = lan.slots[target];
    if (slot && now - slot.offeredAt > LAN_SLOT_TTL_MS) lan.slots[target] = null;
  }
}

function lanSlotInfo(slot) {
  if (!slot) return null;
  return { offeredAt: new Date(slot.offeredAt).toISOString(), size: slot.size, meta: slot.meta };
}

function lanSlotsInfo() {
  pruneLanSlots();
  return { pc: lanSlotInfo(lan.slots.pc), phone: lanSlotInfo(lan.slots.phone) };
}

function lanSession(includeToken = false) {
  pruneLanSlots();
  const info = {
    enabled: Boolean(lan.server),
    port: lan.port || 0,
    startedAt: lan.startedAt ? new Date(lan.startedAt).toISOString() : '',
    addresses: lan.server ? getLanAddresses() : [],
    slots: lanSlotsInfo(),
  };
  if (includeToken && lan.token) info.token = lan.token;
  return info;
}

function summarizeLanPayload(payload) {
  const banks = Array.isArray(payload?.banks) ? payload.banks : [];
  const attempts = Array.isArray(payload?.attempts) ? payload.attempts : [];
  const courseMaps = Array.isArray(payload?.courseMaps) ? payload.courseMaps : [];
  let questions = 0;
  for (const bank of banks) {
    if (Array.isArray(bank?.questions)) questions += bank.questions.length;
  }
  return {
    banks: banks.length,
    questions,
    attempts: attempts.length,
    courseMaps: courseMaps.length,
    exportedAt: typeof payload?.exportedAt === 'string' ? payload.exportedAt : '',
  };
}

async function readLanJsonBody(req, limit = 120_000) {
  const text = await readBody(req, limit, '同步请求内容太大。');
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    const error = new Error('请求格式不正确，应为 JSON。');
    error.statusCode = 400;
    throw error;
  }
}

function methodNotAllowed(res, allow) {
  res.writeHead(405, { Allow: allow, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
}

async function startLanServer() {
  if (lan.server) return lan;
  let lastError = null;
  const startPort = (Number(activePort) || preferredPort) + 1;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = startPort + attempt;
    const candidate = http.createServer(handleRequest);
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          candidate.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          candidate.off('error', onError);
          candidate.on('error', (error) => console.error(`手机同步服务错误：${error.message}`));
          resolve();
        };
        candidate.once('error', onError);
        candidate.once('listening', onListening);
        candidate.listen(port, LAN_HOST);
      });
    } catch (error) {
      lastError = error;
      try {
        candidate.close();
      } catch {}
      if (error?.code !== 'EADDRINUSE') break;
      continue;
    }
    lan.server = candidate;
    lan.port = port;
    lan.token = randomBytes(24).toString('base64url');
    lan.startedAt = Date.now();
    lan.slots = { pc: null, phone: null };
    console.log(`  手机同步已开启：局域网端口 ${port}（仅同一 Wi-Fi 内可访问）`);
    return lan;
  }
  const reason = lastError?.code === 'EADDRINUSE' ? '附近的端口都被占用了' : lastError?.message || '局域网服务启动失败';
  throw Object.assign(new Error(`无法开启手机同步：${reason}`), { statusCode: 500 });
}

async function stopLanServer() {
  const target = lan.server;
  lan.server = null;
  lan.port = 0;
  lan.token = '';
  lan.startedAt = 0;
  lan.slots = { pc: null, phone: null };
  if (!target) return;
  try {
    if (typeof target.closeAllConnections === 'function') target.closeAllConnections();
  } catch {}
  await new Promise((resolve) => {
    try {
      target.close(() => resolve());
    } catch {
      resolve();
    }
  });
  console.log('  手机同步已关闭');
}

async function handleLanRequest(req, res, pathname) {
  if (pathname === '/api/lan/session') {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
    if (isLoopbackRequest(req)) return sendJson(res, 200, lanSession(Boolean(lan.token)));
    if (lan.token && tokenMatches(req)) return sendJson(res, 200, lanSession(false));
    return sendError(res, 401, '手机同步配对码无效或已过期。请在电脑上重新开启手机同步并重新扫码。', { code: 'LAN_TOKEN_INVALID' });
  }

  if (pathname === '/api/lan/start') {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!isLoopbackRequest(req)) return sendError(res, 403, '只能在运行题炼的电脑上开启或关闭手机同步。', { code: 'LAN_LOCAL_ONLY' });
    await startLanServer();
    return sendJson(res, 200, lanSession(true));
  }

  if (pathname === '/api/lan/stop') {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!isLoopbackRequest(req)) return sendError(res, 403, '只能在运行题炼的电脑上开启或关闭手机同步。', { code: 'LAN_LOCAL_ONLY' });
    await stopLanServer();
    return sendJson(res, 200, lanSession(false));
  }

  if (!lan.token || !tokenMatches(req)) {
    return sendError(res, 401, '手机同步配对码无效或已过期。请在电脑上重新开启手机同步并重新扫码。', { code: 'LAN_TOKEN_INVALID' });
  }

  if (pathname === '/api/lan/slots') {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
    return sendJson(res, 200, { ok: true, enabled: Boolean(lan.server), slots: lanSlotsInfo() });
  }

  if (pathname === '/api/lan/offer') {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    const body = await readLanJsonBody(req, LAN_MAX_PAYLOAD_BYTES + 256 * 1024);
    const target = String(body?.target || '');
    if (!['pc', 'phone'].includes(target)) return sendError(res, 400, '同步目标不正确。');
    const payload = body?.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return sendError(res, 400, '同步数据格式不正确。');
    if (!Array.isArray(payload.banks) || !Array.isArray(payload.attempts)) return sendError(res, 400, '同步数据缺少题库或答题记录。');
    if (payload.courseMaps !== undefined && !Array.isArray(payload.courseMaps)) {
      return sendError(res, 400, '同步数据中的课程知识地图格式不正确。');
    }
    const size = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    if (size > LAN_MAX_PAYLOAD_BYTES) return sendError(res, 413, '同步数据太大，请先精简或删除部分题库后再试。');
    const meta = summarizeLanPayload(payload);
    lan.slots[target] = { payload, meta, size, offeredAt: Date.now() };
    return sendJson(res, 200, { ok: true, enabled: Boolean(lan.server), target, slots: lanSlotsInfo() });
  }

  if (pathname === '/api/lan/take') {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    const body = await readLanJsonBody(req);
    const target = String(body?.target || '');
    if (!['pc', 'phone'].includes(target)) return sendError(res, 400, '同步目标不正确。');
    pruneLanSlots();
    const slot = lan.slots[target];
    if (!slot) return sendJson(res, 200, { ok: true, empty: true, payload: null, slots: lanSlotsInfo() });
    lan.slots[target] = null;
    return sendJson(res, 200, {
      ok: true,
      empty: false,
      payload: slot.payload,
      meta: slot.meta,
      offeredAt: new Date(slot.offeredAt).toISOString(),
      slots: lanSlotsInfo(),
    });
  }

  if (pathname === '/api/lan/clear') {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    const body = await readLanJsonBody(req);
    const target = String(body?.target || '');
    if (!['pc', 'phone'].includes(target)) return sendError(res, 400, '同步目标不正确。');
    lan.slots[target] = null;
    return sendJson(res, 200, { ok: true, slots: lanSlotsInfo() });
  }

  return sendError(res, 404, '未知的手机同步接口。');
}

async function handleRequest(req, res) {
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
  } catch {
    return sendError(res, 400, '请求地址不正确。');
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      app: APP_NAME,
      version: VERSION,
      proxy: true,
      formulaConversion: process.platform === 'win32',
      visionProxy: true,
      time: new Date().toISOString(),
    });
  }

  if (pathname.startsWith('/api/lan/')) {
    try {
      await handleLanRequest(req, res, pathname);
    } catch (error) {
      if (!res.headersSent) {
        sendError(res, error.statusCode || 500, error.message || '手机同步处理失败。');
      } else {
        res.end();
      }
    }
    return;
  }

  if (pathname === '/api/chat') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end('Method Not Allowed');
      return;
    }
    try {
      await handleChat(req, res);
    } catch (error) {
      if (!res.headersSent) {
        sendError(res, 500, `本地服务处理请求时出错：${error.message}`);
      } else {
        res.end();
      }
    }
    return;
  }

  if (pathname === '/api/convert-formulas') {
    try {
      await handleConvertFormulas(req, res);
    } catch (error) {
      if (!res.headersSent) {
        sendError(res, error.statusCode || 500, `本地服务处理公式时出错：${error.message}`);
      } else {
        res.end();
      }
    }
    return;
  }

  if (pathname === '/api/extract-word') {
    try {
      await handleExtractWord(req, res);
    } catch (error) {
      if (!res.headersSent) {
        sendError(res, 500, `本地服务处理文件时出错：${error.message}`);
      } else {
        res.end();
      }
    }
    return;
  }

  if (pathname.startsWith('/vendor/')) {
    await serveVendor(req, res, pathname);
    return;
  }

  await serveStatic(req, res, pathname);
}

const server = http.createServer(handleRequest);

function listen(port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

function openBrowser(url) {
  if (noOpen) return;
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
    child.on('error', () => {});
    child.unref();
  } catch {
    // 打不开浏览器也没关系，控制台里已经给出了地址。
  }
}

async function isTilianRunning(port) {
  try {
    const response = await fetch(`http://${HOST}:${port}/api/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data?.app === APP_NAME && data?.proxy === true;
  } catch {
    return false;
  }
}

async function main() {
  let port = preferredPort;
  let lastError;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await listen(port);
      activePort = port;
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (error.code !== 'EADDRINUSE') break;

      // 如果占用端口的是已经运行中的题炼，直接打开那个实例，
      // 避免同一台电脑上出现多个端口、多个互不相通的数据目录。
      if (await isTilianRunning(port)) {
        const existingUrl = `http://${HOST}:${port}`;
        console.log('');
        console.log('  题炼已经在运行，正在打开现有实例。');
        console.log(`  打开地址：${existingUrl}`);
        console.log('  你的题库仍保存在原来的浏览器数据中。');
        console.log('');
        openBrowser(existingUrl);
        return;
      }
      port += 1;
    }
  }
  if (lastError) {
    console.error(`\n启动失败：${lastError.message}\n`);
    process.exit(1);
  }

  const url = `http://${HOST}:${port}`;
  console.log('');
  console.log('  题炼 · 本地刷题工作台已启动');
  console.log(`  打开地址：${url}`);
  console.log('  关闭本窗口即可停止服务。');
  console.log('');
  openBrowser(url);
}

main();

process.on('SIGINT', () => {
  console.log('\n已停止。');
  process.exit(0);
});
