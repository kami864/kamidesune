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
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const APP_NAME = '题炼';
const VERSION = '1.4.0';

const argv = process.argv.slice(2);
const noOpen = argv.includes('--no-open');
const portArg = readArg('--port') ?? process.env.PORT;
const preferredPort = Number(portArg) || 8787;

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
  ['/ai.js', { file: 'ai.js', type: 'text/javascript; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/sakura-click.js', { file: 'sakura-click.js', type: 'text/javascript; charset=utf-8' }],
  ['/favicon.svg', { file: 'favicon.svg', type: 'image/svg+xml' }],
  ['/elysia-hero.webp', { file: 'elysia-hero.webp', type: 'image/webp' }],
  ['/favicon.ico', { file: 'favicon.ico', type: 'image/x-icon' }],
]);

const MAX_BODY_BYTES = 1_500_000;
const MAX_WORD_BYTES = 35 * 1024 * 1024;
const AI_TIMEOUT_MS = 150_000;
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

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error('请求内容太大，请减少生成的题目数量后重试。');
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
    body = JSON.parse(await readBody(req));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    return sendError(res, 400, '请求格式不正确，应为 JSON。');
  }

  const { baseUrl, apiKey = '', model, messages, temperature, max_tokens } = body || {};

  if (!model || typeof model !== 'string') {
    return sendError(res, 400, '缺少模型名称，请先在「AI 设置」中填写模型。');
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return sendError(res, 400, '缺少对话内容。');
  }
  if (messages.length > 24) {
    return sendError(res, 400, '对话内容过长。');
  }
  let messageSize = 0;
  for (const message of messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
      return sendError(res, 400, '对话内容格式不正确。');
    }
    messageSize += message.content.length;
  }
  if (messageSize > 90_000) {
    return sendError(res, 400, '输入内容太长，请精简资料后重试。');
  }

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

const server = http.createServer(async (req, res) => {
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
      time: new Date().toISOString(),
    });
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
});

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
