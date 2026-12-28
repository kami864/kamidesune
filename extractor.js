/*
 * 题炼 · 课程文件读取与课程识别
 *
 * 浏览器端：
 *   - PDF：Mozilla PDF.js（vendor/pdf.min.js）
 *   - DOCX / PPTX：fflate 解压 + DOMParser 读取 XML
 *   - TXT / Markdown / HTML：内置解码与清洗
 * 旧版 Word .doc：
 *   - 通过本地服务 /api/extract-word 使用 word-extractor 解析（不上传到外网）
 */
(function () {
  'use strict';

  const MAX_FILE_BYTES = 30 * 1024 * 1024;
  const MAX_TEXT_CHARS = 300000;
  const MAX_PDF_PAGES = 120;
  const AI_MATERIAL_MAX = 18000;
  const LOCAL_MATERIAL_MAX = 24000;
  const DETECT_MATERIAL_MAX = 18000;
  const MAX_ZIP_ENTRY_BYTES = 80 * 1024 * 1024;
  const MAX_DOCX_IMAGES = 12;
  const MAX_DOCX_IMAGE_BYTES = 1000 * 1000;
  const MAX_DOCX_IMAGES_TOTAL_BYTES = 2 * 1000 * 1000;
  const MAX_DOCX_IMAGE_UNZIP_BYTES = 8 * 1024 * 1024;
  const MAX_DOCX_FORMULAS = 900;
  const MAX_DOCX_FORMULA_BYTES = 2 * 1024 * 1024;
  const MAX_DOCX_FORMULAS_TOTAL_BYTES = 12 * 1024 * 1024;
  const DOCX_IMAGE_MIME = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
  };
  const DOCX_FORMULA_MIME = {
    wmf: 'image/x-wmf',
    emf: 'image/x-emf',
  };
  const RELATIONSHIP_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'html', 'htm']);
  const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'doc', 'pptx', 'txt', 'md', 'markdown', 'html', 'htm'];
  const ACCEPT_ATTRIBUTE = '.pdf,.docx,.doc,.pptx,.txt,.md,.markdown,.html,.htm';
  const FORMAT_LABELS = {
    pdf: 'PDF',
    docx: 'Word',
    doc: 'Word（旧版）',
    pptx: 'PPT',
    txt: '文本',
    md: 'Markdown',
    markdown: 'Markdown',
    html: 'HTML',
    htm: 'HTML',
  };

  class FileExtractError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = 'FileExtractError';
      this.code = options.code || 'FILE_ERROR';
      this.userMessage = options.userMessage || message;
    }
  }

  // ============================================================
  // 基础工具
  // ============================================================
  function getExtension(fileName) {
    const match = /\.([^.]+)$/.exec(String(fileName || ''));
    return match ? match[1].toLowerCase() : '';
  }

  function stripExtension(fileName) {
    return String(fileName || '').replace(/\.[^.]+$/, '');
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / 1024 / 1024).toFixed(1)} MB`;
  }

  function formatCharCount(count) {
    const value = Number(count) || 0;
    return value >= 10000 ? `${(value / 10000).toFixed(1)} 万字` : `${value.toLocaleString('zh-CN')} 字`;
  }

  function formatFileSummary(result) {
    const parts = [FORMAT_LABELS[result.format] || String(result.format || '文件').toUpperCase()];
    if (result.pageCount) {
      parts.push(
        result.readPages && result.readPages < result.pageCount
          ? `已读 ${result.readPages} / 共 ${result.pageCount} 页`
          : `${result.pageCount} 页`,
      );
    }
    if (result.slideCount) parts.push(`${result.slideCount} 页幻灯片`);
    if (result.paragraphCount) parts.push(`${result.paragraphCount} 段`);
    if (result.charCount) parts.push(`约 ${formatCharCount(result.charCount)}`);
    return parts.join(' · ');
  }

  function cleanExtractedText(text) {
    let value = String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u0000/g, '')
      .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '');
    value = value
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (value.length > MAX_TEXT_CHARS) {
      value = value.slice(0, MAX_TEXT_CHARS).replace(/\s+\S*$/, '');
    }
    return value;
  }

  function hasText(text) {
    return cleanExtractedText(text).length >= 20;
  }

  function decodeTextBuffer(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }

    const utf8 = new TextDecoder('utf-8').decode(bytes);
    const badCount = (utf8.match(/\ufffd/g) || []).length;
    if (badCount > 2 && badCount / Math.max(1, utf8.length) > 0.002) {
      try {
        return new TextDecoder('gb18030').decode(bytes);
      } catch {
        // 某些环境不支持 gb18030，继续使用 UTF-8 结果
      }
    }
    return utf8;
  }

  // ============================================================
  // 采样与压缩：长资料截取覆盖不同位置的片段
  // ============================================================
  function buildUnits(text) {
    const paragraphs = String(text || '')
      .split(/\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const units = [];
    for (const paragraph of paragraphs) {
      if (paragraph.length <= 900) {
        units.push(paragraph);
        continue;
      }
      const pieces = paragraph.split(/(?<=[。！？!?；;])\s*/).filter(Boolean);
      let buffer = '';
      for (const piece of pieces) {
        if (piece.length > 900) {
          if (buffer.trim()) {
            units.push(buffer.trim());
            buffer = '';
          }
          for (let start = 0; start < piece.length; start += 700) {
            units.push(piece.slice(start, start + 700));
          }
          continue;
        }
        if (buffer && buffer.length + piece.length > 700) {
          units.push(buffer.trim());
          buffer = '';
        }
        buffer += piece;
      }
      if (buffer.trim()) units.push(buffer.trim());
    }
    return units;
  }

  function condenseText(text, maxChars) {
    const source = String(text || '');
    const limit = Math.max(1500, Number(maxChars) || AI_MATERIAL_MAX);
    if (source.length <= limit) return source;

    const units = buildUnits(source);
    if (!units.length) return source.slice(0, limit);
    const total = units.reduce((sum, unit) => sum + unit.length + 2, 0);
    if (total <= limit) return source;

    const bucketCount = 6;
    const buckets = Array.from({ length: bucketCount }, () => []);
    let cursor = 0;
    for (const unit of units) {
      const position = (cursor + unit.length / 2) / total;
      const index = Math.min(bucketCount - 1, Math.floor(position * bucketCount));
      buckets[index].push(unit);
      cursor += unit.length + 2;
    }

    const share = Math.floor(limit / bucketCount);
    const selected = [];
    buckets.forEach((bucket, bucketIndex) => {
      if (!bucket.length) return;
      const bucketLength = bucket.reduce((sum, unit) => sum + unit.length + 2, 0);
      if (bucketLength <= share) {
        selected.push(...bucket);
        return;
      }
      const picked = [];
      let used = 0;
      if (bucketIndex === bucketCount - 1) {
        for (let i = bucket.length - 1; i >= 0; i -= 1) {
          const unit = bucket[i];
          if (picked.length && used + unit.length > share) break;
          picked.push(unit);
          used += unit.length + 2;
        }
        picked.reverse();
      } else {
        for (const unit of bucket) {
          if (picked.length && used + unit.length > share) break;
          picked.push(unit);
          used += unit.length + 2;
        }
      }
      selected.push(...picked);
    });

    let result = selected.join('\n\n');
    while (result.length > limit && selected.length > 1) {
      selected.pop();
      result = selected.join('\n\n');
    }
    return result.length > limit ? result.slice(0, limit) : result;
  }

  // ============================================================
  // PDF（PDF.js）
  // ============================================================
  function ensurePdfWorker() {
    if (!globalThis.pdfjsLib) {
      throw new FileExtractError('PDF 解析组件未加载。', {
        code: 'PDF_LIB_MISSING',
        userMessage: 'PDF 解析组件没有加载成功，请刷新页面后重试。',
      });
    }
    const workerUrl = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    if (globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc !== workerUrl) {
      globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    }
  }

  function pdfItemsToText(items) {
    const lines = [];
    let current = '';
    let lastY = null;
    let lastHeight = 10;
    let lastXEnd = null;

    const flush = () => {
      const line = current.replace(/[ \t]+/g, ' ').trim();
      if (line) lines.push(line);
      current = '';
      lastY = null;
      lastHeight = 10;
      lastXEnd = null;
    };

    for (const item of items || []) {
      if (!item || typeof item.str !== 'string') continue;
      const text = item.str;
      if (!text) {
        if (item.hasEOL) flush();
        continue;
      }
      const transform = item.transform || [1, 0, 0, 1, 0, 0];
      const x = Number(transform[4]) || 0;
      const y = Number(transform[5]) || 0;
      const height = Math.abs(Number(transform[3])) || Number(item.height) || 10;
      if (lastY !== null) {
        const threshold = Math.max(2, Math.min(height, lastHeight) * 0.55);
        if (Math.abs(y - lastY) > threshold) flush();
      }
      if (current && lastXEnd !== null) {
        const gap = x - lastXEnd;
        if (gap > Math.max(1.5, height * 0.18) && !/\s$/.test(current) && !/^\s/.test(text)) current += ' ';
      }
      current += text;
      if (item.hasEOL) flush();
      else {
        lastY = y;
        lastHeight = height;
        lastXEnd = x + (Number(item.width) || 0);
      }
    }
    flush();
    return lines.join('\n');
  }

  async function extractPdfFromBytes(bytes) {
    ensurePdfWorker();
    const pdfjs = globalThis.pdfjsLib;
    const loadingTask = pdfjs.getDocument({
      data: bytes,
      cMapUrl: new URL('vendor/cmaps/', document.baseURI).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('vendor/standard_fonts/', document.baseURI).href,
      useSystemFonts: true,
    });

    let pdf;
    try {
      pdf = await loadingTask.promise;
    } catch (error) {
      if (error?.name === 'PasswordException') {
        throw new FileExtractError('PDF 已加密。', {
          code: 'PDF_ENCRYPTED',
          userMessage: '这份 PDF 需要密码才能打开。请先解除密码保护后再上传。',
        });
      }
      throw new FileExtractError(error?.message || 'PDF 解析失败', {
        code: 'PDF_INVALID',
        userMessage: '无法解析这份 PDF，它可能已损坏或不是标准的 PDF 文件。',
      });
    }

    const totalPages = pdf.numPages;
    const pagesToRead = Math.min(totalPages, MAX_PDF_PAGES);
    const pages = [];
    const warnings = [];
    let failedPages = 0;
    let metadata = {};

    try {
      try {
        const pdfMeta = await pdf.getMetadata();
        if (pdfMeta?.info) {
          metadata = {
            title: pdfMeta.info.Title || '',
            subject: pdfMeta.info.Subject || '',
          };
        }
      } catch {
        // 元数据不是必需的
      }

      for (let pageNumber = 1; pageNumber <= pagesToRead; pageNumber += 1) {
        try {
          const page = await pdf.getPage(pageNumber);
          const content = await page.getTextContent({ normalizeWhitespace: true });
          const text = pdfItemsToText(content.items);
          if (text.trim()) pages.push(text.trim());
          if (typeof page.cleanup === 'function') page.cleanup();
        } catch {
          failedPages += 1;
        }
      }
    } finally {
      try {
        await loadingTask.destroy();
      } catch {
        // ignore
      }
    }

    if (totalPages > pagesToRead) {
      warnings.push(`资料较长，只读取了前 ${pagesToRead} 页（共 ${totalPages} 页）。`);
    }
    if (failedPages > 0) warnings.push(`有 ${failedPages} 页文字提取失败，可能包含扫描页或异常页面。`);

    const text = cleanExtractedText(pages.join('\n\n'));
    if (text.length < 20) {
      throw new FileExtractError('PDF 中没有可提取的文字。', {
        code: 'PDF_NO_TEXT',
        userMessage: '这份 PDF 没有提取到文字，可能是扫描件或图片版。请上传文字版 PDF，或先用 OCR 转成文字后再试。',
      });
    }

    return {
      text,
      format: 'pdf',
      formatLabel: FORMAT_LABELS.pdf,
      pageCount: totalPages,
      readPages: pagesToRead,
      metadata,
      warnings,
    };
  }

  // ============================================================
  // DOCX
  // ============================================================
  function decodeXmlBytes(bytes) {
    return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  }

  function parseXmlDocument(xmlText, label) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) {
      throw new FileExtractError(`${label} XML 解析失败`, {
        code: 'XML_INVALID',
        userMessage: `无法解析这份 ${label} 文件，它可能已损坏或格式不受支持。`,
      });
    }
    return doc;
  }

  function hasNestedParagraph(node) {
    let parent = node.parentNode;
    while (parent) {
      if (parent.nodeType === 1 && parent.localName === 'p') return true;
      parent = parent.parentNode;
    }
    return false;
  }

  function findAncestorByLocalName(node, names) {
    let current = node?.parentNode;
    while (current) {
      if (current.nodeType === 1 && names.includes(current.localName)) return current;
      current = current.parentNode;
    }
    return null;
  }

  function cssLengthToPixels(value) {
    const match = String(value || '').trim().match(/^(-?[\d.]+)\s*(pt|px|in|cm|mm)?$/i);
    if (!match) return 0;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const unit = (match[2] || 'px').toLowerCase();
    if (unit === 'pt') return amount * 96 / 72;
    if (unit === 'in') return amount * 96;
    if (unit === 'cm') return amount * 96 / 2.54;
    if (unit === 'mm') return amount * 96 / 25.4;
    return amount;
  }

  function docxImageDisplaySize(node) {
    if (node.localName === 'imagedata') {
      const shape = findAncestorByLocalName(node, ['shape', 'rect', 'roundrect']);
      const style = shape?.getAttribute('style') || '';
      const widthMatch = style.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i);
      const heightMatch = style.match(/(?:^|;)\s*height\s*:\s*([^;]+)/i);
      return {
        width: cssLengthToPixels(widthMatch?.[1]),
        height: cssLengthToPixels(heightMatch?.[1]),
      };
    }
    if (node.localName === 'blip') {
      const container = findAncestorByLocalName(node, ['inline', 'anchor']);
      const extent = container ? Array.from(container.getElementsByTagNameNS('*', 'extent'))[0] : null;
      const width = Number(extent?.getAttribute('cx') || 0) / 9525;
      const height = Number(extent?.getAttribute('cy') || 0) / 9525;
      return {
        width: Number.isFinite(width) && width > 0 ? width : 0,
        height: Number.isFinite(height) && height > 0 ? height : 0,
      };
    }
    return { width: 0, height: 0 };
  }

  function collectTrackedText(node, textTag, options = {}) {
    let result = '';
    const skipTags = new Set(options.skipTags || []);
    const tabText = options.tabText ?? '\t';
    const breakText = options.breakText ?? '\n';
    const imageRegistry = options.imageRegistry || null;
    const seenImageIds = new Set();
    const walk = (current) => {
      if (!current || current.nodeType !== 1) return;
      const localName = current.localName;
      if (options.underlineMarkers && localName === 'r') {
        const properties = Array.from(current.children).find((child) => child.localName === 'rPr');
        const underline = properties
          ? Array.from(properties.children).find((child) => child.localName === 'u')
          : null;
        const enabled =
          Boolean(underline) &&
          underline.getAttributeNS(WORD_NS, 'val') !== 'none' &&
          underline.getAttribute('w:val') !== 'none';
        if (enabled) {
          result += '[[u]]';
          for (let child = current.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 1) walk(child);
          }
          result += '[[/u]]';
          return;
        }
      }
      if (imageRegistry && (localName === 'blip' || localName === 'imagedata')) {
        const relationshipId =
          current.getAttributeNS(RELATIONSHIP_NS, 'embed') ||
          current.getAttributeNS(RELATIONSHIP_NS, 'link') ||
          current.getAttributeNS(RELATIONSHIP_NS, 'id') ||
          current.getAttribute('r:embed') ||
          current.getAttribute('r:id') ||
          current.getAttribute('o:relid');
        const image = relationshipId ? imageRegistry.byId?.get(relationshipId) : null;
        if (!image) return;
        if (image.kind === 'formula') {
          const size = docxImageDisplaySize(current);
          const width = Math.round(size.width * 10) / 10;
          const height = Math.round(size.height * 10) / 10;
          if (!image.width && width > 0) image.width = width;
          if (!image.height && height > 0) image.height = height;
          result += `[[题炼公式:${image.id}|${width}|${height}]]`;
        } else if (!seenImageIds.has(image.id)) {
          seenImageIds.add(image.id);
          result += `[[题炼图片:${image.id}]]`;
        }
        return;
      }
      if (localName === textTag) {
        result += current.textContent || '';
        return;
      }
      if (skipTags.has(localName)) return;
      if (localName === 'tab') {
        result += tabText;
        return;
      }
      if (localName === 'br' || localName === 'cr') {
        result += breakText;
        return;
      }
      for (let child = current.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 1) walk(child);
      }
    };
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) walk(child);
    }
    return result;
  }

  function xmlTextByLocalName(doc, localName) {
    const nodes = doc.getElementsByTagNameNS('*', localName);
    for (const node of Array.from(nodes)) {
      const value = String(node.textContent || '').trim();
      if (value) return value;
    }
    return '';
  }

  function docxImagePath(target) {
    const value = String(target || '').replace(/\\/g, '/').trim();
    if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value)) return '';
    try {
      const url = new URL(value, 'https://docx.invalid/word/document.xml');
      return decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    } catch {
      return value.replace(/^\/+/, '');
    }
  }

  function bytesToBase64(bytes) {
    const chunkSize = 0x8000;
    let binary = '';
    for (let start = 0; start < bytes.length; start += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(start, Math.min(start + chunkSize, bytes.length)));
    }
    return btoa(binary);
  }

  function bytesToLatin1(bytes, start = 0, end = bytes.length) {
    let result = '';
    for (let index = start; index < end; index += 1) result += String.fromCharCode(bytes[index]);
    return result;
  }

  function readUint16LE(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
  }

  function readUint32LE(bytes, offset) {
    return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
  }

  // WMF 里除了矢量轮廓，还会保留 MathType 写入的文字记录。
  // 这些文字可以还原「选择题答案字母」和「公式题号」，但不足以还原复杂公式本身。
  function extractWmfTextParts(bytes) {
    const parts = [];
    if (!bytes || bytes.length < 40) return parts;
    const isPlaceable = bytes[0] === 0xd7 && bytes[1] === 0xcd && bytes[2] === 0xc6 && bytes[3] === 0x9a;
    let offset = isPlaceable ? 40 : 0;
    for (let guard = 0; guard < 5000 && offset + 6 <= bytes.length; guard += 1) {
      const sizeWords = readUint32LE(bytes, offset);
      if (sizeWords < 3) break;
      const recordSize = sizeWords * 2;
      if (offset + recordSize > bytes.length) break;
      const type = readUint16LE(bytes, offset + 4);
      let text = '';
      if (type === 0x0a32 && recordSize >= 14) {
        const count = readUint16LE(bytes, offset + 10);
        const options = readUint16LE(bytes, offset + 12);
        const textOffset = offset + 14 + (options & 0x0006 ? 8 : 0);
        const end = Math.min(offset + recordSize, textOffset + count);
        if (end > textOffset) text = bytesToLatin1(bytes, textOffset, end);
      } else if (type === 0x0521 && recordSize >= 10) {
        const count = readUint16LE(bytes, offset + 6);
        const textOffset = offset + 10 + (count % 2);
        const end = Math.min(offset + recordSize, textOffset + count);
        if (end > textOffset) text = bytesToLatin1(bytes, textOffset, end);
      }
      if (text) {
        const cleaned = text.replace(/[\u0000-\u001f]+/g, '').trim();
        if (cleaned) parts.push(cleaned);
      }
      offset += recordSize;
    }
    return parts;
  }

  function buildDocxImageRegistry(files) {
    const images = [];
    const formulas = [];
    const byId = new Map();
    const byTarget = new Map();
    let skipped = 0;
    let formulaSkipped = 0;
    let totalBytes = 0;
    let formulaTotalBytes = 0;
    const relBytes = files['word/_rels/document.xml.rels'];
    if (!relBytes) return { images, formulas, byId, skipped, formulaSkipped };
    let relDoc;
    try {
      relDoc = parseXmlDocument(decodeXmlBytes(relBytes), 'Word 图片关系');
    } catch {
      return { images, formulas, byId, skipped, formulaSkipped };
    }
    const relationships = Array.from(relDoc.getElementsByTagNameNS('*', 'Relationship'));
    for (const relationship of relationships) {
      const type = String(relationship.getAttribute('Type') || '');
      if (!/\/image$/i.test(type)) continue;
      if (String(relationship.getAttribute('TargetMode') || '').toLowerCase() === 'external') continue;
      const relationshipId = relationship.getAttribute('Id');
      if (!relationshipId) continue;
      const target = docxImagePath(relationship.getAttribute('Target'));
      if (!target) continue;
      if (byTarget.has(target)) {
        byId.set(relationshipId, byTarget.get(target));
        continue;
      }
      const extension = (target.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
      const formulaMime = DOCX_FORMULA_MIME[extension];
      if (formulaMime) {
        const data = files[target];
        if (!data || !data.length) continue;
        if (
          data.length > MAX_DOCX_FORMULA_BYTES ||
          formulaTotalBytes + data.length > MAX_DOCX_FORMULAS_TOTAL_BYTES ||
          formulas.length >= MAX_DOCX_FORMULAS
        ) {
          formulaSkipped += 1;
          continue;
        }
        const formula = {
          id: formulas.length + 1,
          kind: 'formula',
          mime: formulaMime,
          dataUrl: `data:${formulaMime};base64,${bytesToBase64(data)}`,
          name: target.split('/').pop() || `公式 ${formulas.length + 1}`,
          textParts: extension === 'wmf' ? extractWmfTextParts(data) : [],
        };
        formulas.push(formula);
        byTarget.set(target, formula);
        byId.set(relationshipId, formula);
        formulaTotalBytes += data.length;
        continue;
      }
      const data = files[target];
      if (!data || !data.length) continue;
      const mime = DOCX_IMAGE_MIME[extension];
      if (!mime) continue;
      if (
        data.length > MAX_DOCX_IMAGE_BYTES ||
        totalBytes + data.length > MAX_DOCX_IMAGES_TOTAL_BYTES ||
        images.length >= MAX_DOCX_IMAGES
      ) {
        skipped += 1;
        continue;
      }
      const image = {
        id: images.length + 1,
        kind: 'raster',
        mime,
        dataUrl: `data:${mime};base64,${bytesToBase64(data)}`,
        name: target.split('/').pop() || `图片 ${images.length + 1}`,
      };
      images.push(image);
      byTarget.set(target, image);
      byId.set(relationshipId, image);
      totalBytes += data.length;
    }
    return { images, formulas, byId, skipped, formulaSkipped };
  }

  function firstXmlChild(node, localName) {
    if (!node) return null;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1 && child.localName === localName) return child;
    }
    return null;
  }

  function xmlValue(node) {
    if (!node) return null;
    return node.getAttributeNS?.(WORD_NS, 'val') ?? node.getAttribute('w:val') ?? node.getAttribute('val');
  }

  function toRomanNumber(value, upper = true) {
    let number = Math.max(1, Math.floor(Number(value) || 1));
    const table = [
      [1000, 'm'],
      [900, 'cm'],
      [500, 'd'],
      [400, 'cd'],
      [100, 'c'],
      [90, 'xc'],
      [50, 'l'],
      [40, 'xl'],
      [10, 'x'],
      [9, 'ix'],
      [5, 'v'],
      [4, 'iv'],
      [1, 'i'],
    ];
    let result = '';
    for (const [amount, token] of table) {
      while (number >= amount) {
        result += token;
        number -= amount;
      }
    }
    return upper ? result.toUpperCase() : result;
  }

  function toLetterNumber(value, upper = true) {
    let number = Math.max(1, Math.floor(Number(value) || 1));
    let result = '';
    while (number > 0) {
      number -= 1;
      result = String.fromCharCode((upper ? 65 : 97) + (number % 26)) + result;
      number = Math.floor(number / 26);
    }
    return result;
  }

  function toChineseNumber(value) {
    let number = Math.max(0, Math.floor(Number(value) || 0));
    if (number === 0) return '零';
    const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
    const units = ['', '十', '百', '千'];
    if (number >= 10000) return String(number);
    let result = '';
    let zeroPending = false;
    for (let position = 3; position >= 0; position -= 1) {
      const unitValue = 10 ** position;
      const digit = Math.floor(number / unitValue) % 10;
      if (digit === 0) {
        if (result) zeroPending = true;
        continue;
      }
      if (zeroPending) {
        result += '零';
        zeroPending = false;
      }
      if (position === 1 && digit === 1 && !result) result += units[position];
      else result += digits[digit] + units[position];
    }
    return result;
  }

  function formatListNumber(value, format) {
    const number = Math.max(1, Math.floor(Number(value) || 1));
    if (format === 'upperRoman') return toRomanNumber(number, true);
    if (format === 'lowerRoman') return toRomanNumber(number, false);
    if (format === 'upperLetter') return toLetterNumber(number, true);
    if (format === 'lowerLetter') return toLetterNumber(number, false);
    if (format === 'chineseCounting' || format === 'chineseCountingThousand' || format === 'chineseLegalSimplified') {
      return toChineseNumber(number);
    }
    if (format === 'decimalEnclosedCircle' || format === 'decimalEnclosedCircleChinese') {
      return number >= 1 && number <= 20 ? String.fromCharCode(0x245f + number) : String(number);
    }
    if (format === 'none') return '';
    if (format === 'bullet') return '•';
    return String(number);
  }

  function buildDocxNumbering(files) {
    const numberingBytes = files['word/numbering.xml'];
    if (!numberingBytes) return null;
    let numberingDoc;
    try {
      numberingDoc = parseXmlDocument(decodeXmlBytes(numberingBytes), 'Word 编号');
    } catch {
      return null;
    }
    const abstracts = new Map();
    for (const abstract of Array.from(numberingDoc.getElementsByTagNameNS('*', 'abstractNum'))) {
      const abstractId = abstract.getAttribute('w:abstractNumId') ?? abstract.getAttribute('abstractNumId');
      if (!abstractId) continue;
      const levels = new Map();
      for (const levelNode of Array.from(abstract.children).filter((child) => child.localName === 'lvl')) {
        const level = Number(xmlValue(levelNode) ?? levelNode.getAttribute('w:ilvl') ?? levelNode.getAttribute('ilvl') ?? 0);
        levels.set(level, {
          format: xmlValue(firstXmlChild(levelNode, 'numFmt')) || 'decimal',
          text: xmlValue(firstXmlChild(levelNode, 'lvlText')) || `%${level + 1}`,
          start: Math.max(1, Number(xmlValue(firstXmlChild(levelNode, 'start')) || 1)),
          suffix: xmlValue(firstXmlChild(levelNode, 'suff')) || 'tab',
          isLgl: xmlValue(firstXmlChild(levelNode, 'isLgl')) === '1',
        });
      }
      abstracts.set(abstractId, levels);
    }
    const nums = new Map();
    for (const numNode of Array.from(numberingDoc.getElementsByTagNameNS('*', 'num'))) {
      const numId = numNode.getAttribute('w:numId') ?? numNode.getAttribute('numId');
      const abstractId = xmlValue(firstXmlChild(numNode, 'abstractNumId'));
      if (!numId || !abstractId) continue;
      const starts = new Map();
      for (const override of Array.from(numNode.children).filter((child) => child.localName === 'lvlOverride')) {
        const level = Number(override.getAttribute('w:ilvl') ?? override.getAttribute('ilvl') ?? 0);
        const start = Number(xmlValue(firstXmlChild(override, 'startOverride')) || 0);
        if (start > 0) starts.set(level, start);
      }
      nums.set(numId, { abstractId, starts });
    }
    const counters = new Map();
    return {
      nextLabel(paragraph) {
        const properties = firstXmlChild(paragraph, 'pPr');
        const numPr = firstXmlChild(properties, 'numPr');
        if (!numPr) return '';
        const numId = xmlValue(firstXmlChild(numPr, 'numId')) || '';
        if (!numId || numId === '0') return '';
        const level = Math.max(0, Number(xmlValue(firstXmlChild(numPr, 'ilvl')) || 0));
        const definition = nums.get(numId);
        const levels = definition ? abstracts.get(definition.abstractId) : null;
        if (!levels) return '';
        const state = counters.get(numId) || [];
        const levelInfo = levels.get(level) || levels.get(0);
        if (!levelInfo) return '';
        state[level] = (Number.isFinite(state[level]) ? state[level] : levelInfo.start - 1) + 1;
        for (let deeper = level + 1; deeper < 9; deeper += 1) delete state[deeper];
        counters.set(numId, state);
        const label = String(levelInfo.text).replace(/%(\d+)/g, (all, rawIndex) => {
          const targetLevel = Number(rawIndex) - 1;
          const targetInfo = levels.get(targetLevel) || levelInfo;
          const targetValue = Number.isFinite(state[targetLevel]) ? state[targetLevel] : targetInfo.start;
          return formatListNumber(targetValue, targetInfo.isLgl ? 'decimal' : targetInfo.format);
        });
        if (!label) return '';
        if (levelInfo.format === 'bullet' || /[）)、.．:：]\s*$/.test(label)) return `${label} `;
        return `${label} `;
      },
    };
  }

  function paragraphTexts(doc, textTag, options = {}) {
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'));
    const lines = [];
    for (const paragraph of paragraphs) {
      if (hasNestedParagraph(paragraph)) continue;
      const raw = collectTrackedText(paragraph, textTag, options);
      const prefix = options.numbering?.nextLabel(paragraph) || '';
      for (const line of String(`${prefix}${raw}`).split(/\n+/)) {
        const cleaned = line.replace(/[ \t]+/g, ' ').trim();
        if (cleaned) lines.push(cleaned);
      }
    }
    return lines;
  }

  function extractDocxFromBytes(bytes) {
    if (!globalThis.fflate) {
      throw new FileExtractError('DOCX 解析组件未加载。', {
        code: 'ZIP_LIB_MISSING',
        userMessage: '文件解析组件没有加载成功，请刷新页面后重试。',
      });
    }
    let files;
    try {
      files = globalThis.fflate.unzipSync(bytes, {
        filter: (file) => {
          if (file.originalSize > MAX_ZIP_ENTRY_BYTES) return false;
          if (file.name === 'word/_rels/document.xml.rels') return true;
          if (/^word\/media\//i.test(file.name)) {
            const extension = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
            return (
              Boolean(DOCX_IMAGE_MIME[extension] || DOCX_FORMULA_MIME[extension]) &&
              file.originalSize <= MAX_DOCX_IMAGE_UNZIP_BYTES
            );
          }
          return (
            file.name === 'word/document.xml' ||
            file.name === 'docProps/core.xml' ||
            file.name === 'word/numbering.xml' ||
            /^word\/(header|footer)\d*\.xml$/.test(file.name)
          );
        },
      });
    } catch (error) {
      throw new FileExtractError(error?.message || 'DOCX 解压失败', {
        code: 'DOCX_INVALID',
        userMessage: '无法打开这份 DOCX 文件。它可能已加密、损坏，或不是标准的 Word 文档。',
      });
    }

    if (!files['word/document.xml']) {
      throw new FileExtractError('DOCX 缺少正文。', {
        code: 'DOCX_NO_BODY',
        userMessage: '这份 Word 文件中没有找到正文，可能已加密或格式异常。',
      });
    }

    const documentXml = parseXmlDocument(decodeXmlBytes(files['word/document.xml']), 'Word 正文');
    const imageRegistry = buildDocxImageRegistry(files);
    const numbering = buildDocxNumbering(files);
    const formulaObjectCount = documentXml.getElementsByTagNameNS('*', 'object').length;
    const bodyLines = paragraphTexts(documentXml, 't', {
      skipTags: ['pPr', 'rPr', 'instrText', 'delText', 'moveFrom', 'moveTo'],
      imageRegistry,
      numbering,
      underlineMarkers: true,
    });

    let metadata = {};
    let metadataText = '';
    if (files['docProps/core.xml']) {
      try {
        const core = parseXmlDocument(decodeXmlBytes(files['docProps/core.xml']), 'Word 元数据');
        metadata = {
          title: xmlTextByLocalName(core, 'title'),
          subject: xmlTextByLocalName(core, 'subject'),
        };
        metadataText = [metadata.title, metadata.subject].filter(Boolean).join('\n');
      } catch {
        metadata = {};
      }
    }

    const headerFooterLines = [];
    for (const [name, content] of Object.entries(files)) {
      if (!/^word\/(header|footer)\d*\.xml$/.test(name)) continue;
      try {
        const doc = parseXmlDocument(decodeXmlBytes(content), 'Word 页眉页脚');
        headerFooterLines.push(...paragraphTexts(doc, 't', { skipTags: ['pPr', 'rPr'] }).filter((line) => line.length > 1));
      } catch {
        // 页眉页脚失败不影响正文
      }
    }
    if (headerFooterLines.length) {
      metadata.headerText = [...new Set(headerFooterLines)].join('\n');
    }

    const text = cleanExtractedText(bodyLines.join('\n'));
    if (text.length < 20) {
      throw new FileExtractError('DOCX 中没有可提取的文字。', {
        code: 'DOCX_NO_TEXT',
        userMessage: '这份 Word 文件里没有提取到正文文字，可能主要是图片。请上传文字版文档。',
      });
    }

    return {
      text,
      format: 'docx',
      formatLabel: FORMAT_LABELS.docx,
      paragraphCount: bodyLines.length,
      charCount: text.length,
      metadata,
      metadataText,
      warnings: [
        ...(imageRegistry.skipped ? [`文件中有 ${imageRegistry.skipped} 张图片超过大小或数量限制，已省略。`] : []),
        ...(imageRegistry.formulaSkipped
          ? [`文件中有 ${imageRegistry.formulaSkipped} 张公式图片超过大小或数量限制，已省略。`]
          : []),
        ...(imageRegistry.formulas.length || formulaObjectCount
          ? [
              `检测到 ${imageRegistry.formulas.length || formulaObjectCount} 张 WMF / EMF 公式图（含公式嵌入对象）。浏览器不能直接显示；本地完整版会尝试把公式转成图片并保留在题目中，静态网页版暂无法导入这类公式试卷。`,
            ]
          : []),
      ],
      images: imageRegistry.images,
      formulaImages: imageRegistry.formulas,
      formulaCount: imageRegistry.formulas.length,
      formulaSkipped: imageRegistry.formulaSkipped,
      formulaObjectCount,
    };
  }

  // ============================================================
  // PPTX
  // ============================================================
  function extractPptxFromBytes(bytes) {
    if (!globalThis.fflate) {
      throw new FileExtractError('PPTX 解析组件未加载。', {
        code: 'ZIP_LIB_MISSING',
        userMessage: '文件解析组件没有加载成功，请刷新页面后重试。',
      });
    }
    let files;
    try {
      files = globalThis.fflate.unzipSync(bytes, {
        filter: (file) => {
          if (file.originalSize > MAX_ZIP_ENTRY_BYTES) return false;
          return (
            /^ppt\/slides\/slide\d+\.xml$/.test(file.name) ||
            /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(file.name) ||
            file.name === 'docProps/core.xml'
          );
        },
      });
    } catch (error) {
      throw new FileExtractError(error?.message || 'PPTX 解压失败', {
        code: 'PPTX_INVALID',
        userMessage: '无法打开这份 PPTX 文件。它可能已加密、损坏，或不是标准的 PowerPoint 文档。',
      });
    }

    const slideNames = Object.keys(files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => {
        const number = (name) => Number((name.match(/slide(\d+)\.xml$/) || [])[1] || 0);
        return number(a) - number(b);
      });
    if (!slideNames.length) {
      throw new FileExtractError('PPTX 中没有幻灯片。', {
        code: 'PPTX_NO_SLIDES',
        userMessage: '这份 PPT 文件里没有找到幻灯片，可能已加密或格式异常。',
      });
    }

    const notesByNumber = new Map();
    for (const [name, content] of Object.entries(files)) {
      const match = name.match(/notesSlide(\d+)\.xml$/);
      if (!match) continue;
      try {
        const doc = parseXmlDocument(decodeXmlBytes(content), 'PPT 备注');
        const lines = paragraphTexts(doc, 't');
        if (lines.length) notesByNumber.set(Number(match[1]), lines.join('\n'));
      } catch {
        // 备注失败不影响幻灯片正文
      }
    }

    const slideTexts = [];
    const warnings = [];
    let failedSlides = 0;
    for (const name of slideNames) {
      try {
        const doc = parseXmlDocument(decodeXmlBytes(files[name]), 'PPT 幻灯片');
        const lines = paragraphTexts(doc, 't', { tabText: ' ', breakText: '\n' });
        const slideNumber = Number((name.match(/slide(\d+)\.xml$/) || [])[1] || 0);
        const note = notesByNumber.get(slideNumber) || '';
        if (!lines.length && !note) continue;
        let slideText = lines.join('\n');
        if (note && !/^单击此处编辑母版/.test(note)) {
          slideText += `${slideText ? '\n' : ''}备注：${note}`;
        }
        if (slideText.trim()) slideTexts.push(slideText.trim());
      } catch {
        failedSlides += 1;
      }
    }
    if (failedSlides) warnings.push(`有 ${failedSlides} 页幻灯片解析失败。`);

    let metadata = {};
    let metadataText = '';
    if (files['docProps/core.xml']) {
      try {
        const core = parseXmlDocument(decodeXmlBytes(files['docProps/core.xml']), 'PPT 元数据');
        metadata = {
          title: xmlTextByLocalName(core, 'title'),
          subject: xmlTextByLocalName(core, 'subject'),
        };
        metadataText = [metadata.title, metadata.subject].filter(Boolean).join('\n');
      } catch {
        metadata = {};
      }
    }

    const text = cleanExtractedText(slideTexts.join('\n\n'));
    if (text.length < 20) {
      throw new FileExtractError('PPTX 中没有可提取的文字。', {
        code: 'PPTX_NO_TEXT',
        userMessage: '这份 PPT 文件里没有提取到文字内容，可能主要是图片。',
      });
    }

    return {
      text,
      format: 'pptx',
      formatLabel: FORMAT_LABELS.pptx,
      slideCount: slideNames.length,
      charCount: text.length,
      metadata,
      metadataText,
      warnings,
    };
  }

  // ============================================================
  // HTML / 纯文本
  // ============================================================
  function htmlToText(htmlText) {
    const doc = new DOMParser().parseFromString(String(htmlText || ''), 'text/html');
    for (const node of Array.from(doc.querySelectorAll('script, style, noscript, template, svg'))) {
      node.remove();
    }
    const blockTags = new Set([
      'P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
      'LI', 'UL', 'OL', 'TABLE', 'TR', 'BLOCKQUOTE', 'PRE', 'FIGCAPTION', 'FIGURE', 'DL', 'DT', 'DD', 'HR',
    ]);
    const walk = (node, output) => {
      if (!node) return;
      if (node.nodeType === 3) {
        output.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === 'BR') {
        output.push('\n');
        return;
      }
      const isBlock = blockTags.has(tag);
      if (isBlock) output.push('\n');
      for (const child of Array.from(node.childNodes)) walk(child, output);
      if (tag === 'TD' || tag === 'TH') output.push('\t');
      if (isBlock) output.push('\n');
    };
    const parts = [];
    if (doc.body) walk(doc.body, parts);
    return {
      text: parts.join('').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n'),
      title: String(doc.title || '').trim(),
    };
  }

  function extractPlainText(buffer, format) {
    const text = cleanExtractedText(decodeTextBuffer(buffer));
    return {
      text,
      format,
      formatLabel: FORMAT_LABELS[format] || '文本',
      charCount: text.length,
      metadata: {},
      warnings: [],
    };
  }

  // ============================================================
  // 旧版 Word（.doc）及浏览器 DOCX 的兜底：本地服务
  // ============================================================
  async function extractWordWithServer(file, extension) {
    if (typeof location !== 'undefined' && location.protocol === 'file:') {
      throw new FileExtractError('旧版 Word 文件需要本地服务。', {
        code: 'NO_LOCAL_SERVICE',
        userMessage: '旧版 .doc 文件需要本地服务来解析。请通过桌面快捷方式启动题炼后再试，或先把文件另存为 .docx / PDF。',
      });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    let response;
    try {
      response = await fetch(new URL('api/extract-word', document.baseURI), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Extension': extension,
        },
        body: file,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (error?.name === 'AbortError') {
        throw new FileExtractError('Word 解析超时。', {
          code: 'WORD_TIMEOUT',
          userMessage: '读取这份 Word 文件超时了，请稍后再试，或先把文件另存为 .docx。',
        });
      }
      throw new FileExtractError(error?.message || '本地服务不可用', {
        code: 'NO_LOCAL_SERVICE',
        userMessage: '无法连接本地服务。请通过桌面快捷方式启动题炼后再试，或把旧版 .doc 另存为 .docx / PDF。',
      });
    }
    clearTimeout(timer);

    const textBody = await response.text();
    let data = null;
    try {
      data = JSON.parse(textBody);
    } catch {
      data = null;
    }
    if (!response.ok) {
      const noServer = response.status === 404 || response.status === 405;
      throw new FileExtractError(data?.error?.message || `HTTP ${response.status}`, {
        code: data?.error?.code || 'WORD_SERVER_ERROR',
        userMessage:
          data?.error?.message ||
          (noServer
            ? '当前页面没有可用的本地解析服务。GitHub Pages 等静态托管不支持旧版 .doc；请另存为 .docx 或 PDF，或使用题炼本地完整版。'
            : '本地服务无法读取这份 Word 文件。它可能已加密或损坏；可以尝试另存为 .docx 或 PDF。'),
      });
    }

    const text = cleanExtractedText(data?.text || '');
    if (text.length < 20) {
      throw new FileExtractError('Word 文件没有可提取的文字。', {
        code: 'WORD_NO_TEXT',
        userMessage: '这份 Word 文件里没有提取到可读文字，可能主要是图片或加密内容。',
      });
    }
    return {
      text,
      format: extension === 'docx' ? 'docx' : 'doc',
      formatLabel: extension === 'docx' ? FORMAT_LABELS.docx : FORMAT_LABELS.doc,
      charCount: text.length,
      warnings: [],
      metadata: {},
    };
  }

  // ============================================================
  // 文件入口
  // ============================================================
  function validateFile(file) {
    if (!file) {
      throw new FileExtractError('没有选择文件。', { code: 'FILE_MISSING', userMessage: '请选择一个课程文件。' });
    }
    if (file.size === 0) {
      throw new FileExtractError('文件为空。', { code: 'FILE_EMPTY', userMessage: '这个文件是空的，请检查后重新选择。' });
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new FileExtractError('文件超过大小限制。', {
        code: 'FILE_TOO_LARGE',
        userMessage: `文件不能超过 ${formatBytes(MAX_FILE_BYTES)}，这份文件有 ${formatBytes(file.size)}。可以先拆分文件，或只截取需要出题的章节。`,
      });
    }
    const extension = getExtension(file.name);
    if (!SUPPORTED_EXTENSIONS.includes(extension)) {
      throw new FileExtractError(`不支持的文件类型：${extension || '未知'}`, {
        code: 'FILE_UNSUPPORTED',
        userMessage:
          '暂不支持这种文件格式。请上传 PDF、DOCX、DOC、PPTX、TXT、Markdown 或 HTML 文件；旧版 PPT（.ppt）请先另存为 .pptx 或 PDF。',
      });
    }
    return extension;
  }

  async function extractFile(file) {
    const extension = validateFile(file);
    let buffer = null;
    let result = null;

    if (extension === 'doc') {
      result = await extractWordWithServer(file, 'doc');
    } else {
      buffer = new Uint8Array(await file.arrayBuffer());
      const firstBytes = new TextDecoder('latin1').decode(buffer.subarray(0, 8));
      const isPdf = extension === 'pdf' || firstBytes.startsWith('%PDF-');
      const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

      if (isPdf && !isZip) {
        result = await extractPdfFromBytes(buffer);
      } else if (extension === 'docx') {
        if (!isZip) {
          throw new FileExtractError('DOCX 不是 ZIP 格式。', {
            code: 'DOCX_INVALID',
            userMessage: '这份 .docx 文件格式不正确。可以尝试另存为 .docx 或 PDF 后再上传。',
          });
        }
        try {
          result = extractDocxFromBytes(buffer);
        } catch (docxError) {
          try {
            result = await extractWordWithServer(file, 'docx');
          } catch {
            throw docxError;
          }
        }
      } else if (extension === 'pptx') {
        if (!isZip) {
          throw new FileExtractError('PPTX 不是 ZIP 格式。', {
            code: 'PPTX_INVALID',
            userMessage: '这份 .pptx 文件格式不正确。可以尝试另存为 .pptx 或 PDF 后再上传。',
          });
        }
        result = extractPptxFromBytes(buffer);
      } else if (extension === 'html' || extension === 'htm') {
        const raw = decodeTextBuffer(buffer);
        const parsed = htmlToText(raw);
        result = {
          text: cleanExtractedText(parsed.text),
          format: extension,
          formatLabel: FORMAT_LABELS[extension],
          charCount: cleanExtractedText(parsed.text).length,
          metadata: parsed.title ? { title: parsed.title } : {},
          warnings: [],
        };
      } else if (TEXT_EXTENSIONS.has(extension)) {
        result = extractPlainText(buffer, extension);
      } else {
        throw new FileExtractError('未处理的文件类型。', {
          code: 'FILE_UNSUPPORTED',
          userMessage:
            '暂不支持这种文件格式。请上传 PDF、DOCX、DOC、PPTX、TXT、Markdown 或 HTML 文件。',
        });
      }
    }

    const text = cleanExtractedText(result.text);
    if (text.length < 20) {
      throw new FileExtractError('文件中没有足够的文字。', {
        code: 'FILE_NO_TEXT',
        userMessage: '这个文件里没有提取到足够的文字，无法用来出题。请换一份包含文字内容的文件。',
      });
    }

    const warnings = Array.isArray(result.warnings) ? result.warnings.slice() : [];
    if (result.text && result.text.length > MAX_TEXT_CHARS) {
      warnings.push(`文字内容较长，已保留前约 ${MAX_TEXT_CHARS.toLocaleString('zh-CN')} 个字符。`);
    }

    return {
      fileName: file.name,
      fileSize: file.size,
      format: result.format,
      formatLabel: result.formatLabel || FORMAT_LABELS[result.format] || '文件',
      pageCount: result.pageCount || 0,
      readPages: result.readPages || 0,
      slideCount: result.slideCount || 0,
      paragraphCount: result.paragraphCount || 0,
      charCount: text.length,
      text,
      images: Array.isArray(result.images) ? result.images : [],
      formulaImages: Array.isArray(result.formulaImages) ? result.formulaImages : [],
      formulaCount: Number(result.formulaCount) || 0,
      formulaSkipped: Number(result.formulaSkipped) || 0,
      formulaObjectCount: result.formulaObjectCount || 0,
      metadata: result.metadata || {},
      metadataText: result.metadataText || '',
      warnings,
    };
  }

  // ============================================================
  // 课程识别
  // ============================================================
  function rule(course, category, aliases, keywords) {
    return { course, category, aliases, keywords };
  }

  const COURSE_RULES = [
    rule('C 语言程序设计', '计算机', ['C语言', 'C语言程序设计', 'C程序设计', 'C Programming'], ['指针', '结构体', 'scanf', 'printf', 'malloc', '头文件', '预处理', '宏定义', '递归', '位运算', 'gcc', '文件操作', '数组', '函数', '变量', '运算符', 'main函数']),
    rule('C++ 程序设计', '计算机', ['C++', 'C++程序设计', 'C＋＋', 'CPP'], ['类', '对象', '继承', '多态', '虚函数', '模板', 'STL', '命名空间', '构造函数', '析构函数', 'iostream', '引用']),
    rule('Java 程序设计', '计算机', ['Java', 'Java语言', 'Java程序设计'], ['JVM', 'Spring', 'MyBatis', '异常处理', '集合框架', '垃圾回收', '字节码', '接口', 'Maven', '面向对象', '多线程']),
    rule('Python 程序设计', '计算机', ['Python', 'Python语言', 'Python程序设计', 'Python编程'], ['pandas', 'numpy', '列表', '字典', '元组', '装饰器', '生成器', '虚拟环境', 'pip', 'lambda', '缩进']),
    rule('Web 前端开发', '计算机', ['Web前端', 'Web前端开发', '前端开发', 'JavaScript', 'HTML5', 'CSS3'], ['DOM', 'BOM', 'jQuery', 'Vue', 'React', 'ES6', '闭包', '原型链', '事件', '异步', 'Promise', '盒模型', '选择器']),
    rule('数据结构', '计算机', ['数据结构', '数据结构与算法', 'Data Structures'], ['线性表', '顺序表', '链表', '栈', '队列', '二叉树', '哈夫曼', '图的遍历', '最小生成树', '拓扑排序', '哈希表', '排序算法', '循环队列', '时间复杂度', '邻接矩阵', '邻接表', '查找']),
    rule('算法设计与分析', '计算机', ['算法设计与分析', '算法设计', '算法分析', 'Algorithm Design'], ['动态规划', '贪心算法', '分治法', '回溯法', '分支限界', 'NP完全', '渐进时间复杂度', '主定理', '最大子数组', '最短路径']),
    rule('计算机组成原理', '计算机', ['计算机组成原理', '计算机组成', '计算机组成与结构', 'Computer Organization'], ['冯·诺依曼', '指令系统', '机器数', '补码', '反码', 'Cache', '流水线', '总线', '存储器', '控制器', '运算器', '寻址方式', '中断系统', 'DMA']),
    rule('操作系统', '计算机', ['操作系统', 'Operating System'], ['进程', '线程', '死锁', '银行家算法', '虚拟内存', '页表', '段表', '文件系统', '信号量', 'PV操作', '调度算法', '临界区', '页面置换', '内存管理', '管程']),
    rule('计算机网络', '计算机', ['计算机网络', 'Computer Network', '网络原理'], ['TCP', 'UDP', 'HTTP', 'OSI', '路由器', '交换机', 'IP地址', '子网掩码', '三次握手', '四次挥手', '拥塞控制', '数据链路层', '网络层', '传输层', '应用层', 'DNS', 'ARP', 'CSMA/CD', 'TCP/IP']),
    rule('数据库原理', '计算机', ['数据库原理', '数据库系统', '数据库', 'Database', 'DBMS'], ['SQL', '关系代数', '范式', '事务', '索引', '主键', '外键', 'ER图', '视图', '存储过程', 'MySQL', '触发器', '并发控制', '封锁']),
    rule('软件工程', '计算机', ['软件工程', 'Software Engineering'], ['需求分析', '软件测试', 'UML', '敏捷开发', '软件生命周期', '瀑布模型', '用例图', '类图', '黑盒测试', '白盒测试', '软件维护', '项目管理']),
    rule('编译原理', '计算机', ['编译原理', '编译技术', 'Compiler'], ['词法分析', '语法分析', '语义分析', '中间代码', '有限自动机', '上下文无关文法', 'LL(1)', 'LR分析', '符号表', '语法制导翻译', '代码优化']),
    rule('人工智能', '计算机', ['人工智能', '人工智能导论', 'Artificial Intelligence'], ['知识表示', '推理', '搜索算法', '专家系统', '神经网络', '机器学习', '深度学习', '自然语言处理', '计算机视觉', '智能体', '强化学习']),
    rule('机器学习', '计算机', ['机器学习', 'Machine Learning'], ['监督学习', '无监督学习', '分类', '回归', '聚类', '支持向量机', '决策树', '梯度下降', '过拟合', '交叉验证', '集成学习', '特征工程']),
    rule('计算机基础', '计算机', ['计算机基础', '大学计算机', '计算机应用基础'], ['二进制', '操作系统', '办公软件', '计算机网络', '数据库', 'Word', 'Excel', 'PowerPoint', '计算机组成', '信息安全']),
    rule('离散数学', '数学', ['离散数学', 'Discrete Mathematics'], ['命题逻辑', '谓词逻辑', '集合论', '二元关系', '偏序', '图论', '欧拉图', '哈密顿图', '群论', '布尔代数', '等价关系', '传递闭包']),
    rule('高等数学', '数学', ['高等数学', '高数', '微积分', 'Advanced Mathematics', 'Calculus'], ['导数', '微分', '定积分', '不定积分', '极限', '无穷级数', '偏导数', '全微分', '重积分', '曲线积分', '曲面积分', '微分方程', '中值定理', '泰勒公式', '微积分']),
    rule('线性代数', '数学', ['线性代数', 'Linear Algebra'], ['行列式', '矩阵', '向量组', '线性相关', '线性无关', '特征值', '特征向量', '二次型', '线性方程组', '矩阵的秩', '正交矩阵', '相似矩阵']),
    rule('概率论与数理统计', '数学', ['概率论与数理统计', '概率论', '数理统计', '概率统计', 'Probability'], ['随机变量', '分布律', '概率密度', '数学期望', '方差', '大数定律', '中心极限定理', '参数估计', '假设检验', '贝叶斯', '条件概率']),
    rule('大学物理', '物理', ['大学物理', '普通物理', 'College Physics'], ['质点', '牛顿定律', '动量守恒', '能量守恒', '刚体', '简谐振动', '机械波', '静电场', '高斯定理', '电磁感应', '麦克斯韦', '热力学', '波动光学', '狭义相对论', '量子']),
    rule('电路原理', '电气', ['电路原理', '电路分析', '电路基础', '电路'], ['基尔霍夫', '节点电压', '网孔电流', '戴维南', '叠加定理', '正弦稳态', '相量', '三相电路', '暂态分析', '耦合电感', '频率响应']),
    rule('模拟电子技术', '电气', ['模拟电子技术', '模电', '模拟电子', 'Analog Electronics'], ['二极管', '三极管', '场效应管', '共射放大', '运算放大器', '负反馈', '差分放大', '功率放大', '频率响应']),
    rule('数字电子技术', '电气', ['数字电子技术', '数电', '数字电路', '数字逻辑', 'Digital Electronics'], ['逻辑门', '布尔代数', '组合逻辑', '时序逻辑', '触发器', '计数器', '寄存器', '状态机', '卡诺图', '编码器', '译码器']),
    rule('信号与系统', '电气', ['信号与系统', 'Signals and Systems'], ['傅里叶变换', '拉普拉斯变换', 'Z变换', '卷积', '冲激响应', '系统函数', '采样定理', '频谱', '线性时不变', '稳定性']),
    rule('通信原理', '电气', ['通信原理', '通信技术', 'Communication Principles'], ['调制', '解调', '信源编码', '信道编码', '香农公式', '信噪比', '数字基带', '载波传输', '复用', '多址', '误码率']),
    rule('自动控制原理', '电气', ['自动控制原理', '自动控制', '控制工程', 'Automatic Control'], ['传递函数', '结构图', '根轨迹', '频率特性', '奈奎斯特', '伯德图', 'PID', '稳定裕度', '状态空间', '能控性', '能观性']),
    rule('工程力学', '机械', ['工程力学', '理论力学', '材料力学', 'Engineering Mechanics', 'Mechanics of Materials'], ['静力学', '应力', '应变', '弹性模量', '弯矩', '剪力', '轴力', '扭矩', '强度理论', '梁的弯曲', '组合变形', '压杆稳定']),
    rule('机械设计基础', '机械', ['机械设计基础', '机械设计', '机械原理', 'Mechanical Design'], ['机构', '齿轮', '带传动', '链传动', '轴', '轴承', '螺栓', '连杆机构', '凸轮', '自由度', '强度计算']),
    rule('生物化学', '生物', ['生物化学', 'Biochemistry', '生化'], ['蛋白质', '酶', '核酸', '糖代谢', '脂代谢', '三羧酸循环', 'ATP', '氨基酸', 'DNA', 'RNA', '氧化磷酸化', '代谢途径']),
    rule('有机化学', '化学', ['有机化学', 'Organic Chemistry'], ['烃', '烷烃', '烯烃', '炔烃', '芳香烃', '卤代烃', '醇', '酚', '醚', '醛', '酮', '羧酸', '酯', '反应机理', '同分异构', '亲核取代', '亲电加成']),
    rule('无机化学', '化学', ['无机化学', 'Inorganic Chemistry'], ['元素周期律', '化学键', '配合物', '晶体结构', '酸碱平衡', '沉淀溶解平衡', '氧化还原', '杂化轨道', '分子轨道', '镧系', '配位化学']),
    rule('物理化学', '化学', ['物理化学', 'Physical Chemistry', '物化'], ['热力学第一定律', '热力学第二定律', '化学平衡', '电化学', '表面现象', '化学动力学', '焓', '熵', '吉布斯自由能', '相平衡', '胶体']),
    rule('分析化学', '化学', ['分析化学', 'Analytical Chemistry'], ['滴定分析', '酸碱滴定', '配位滴定', '氧化还原滴定', '重量分析', '分光光度法', '色谱', '误差分析', '有效数字', '标准溶液', '指示剂']),
    rule('细胞生物学', '生物', ['细胞生物学', 'Cell Biology'], ['细胞膜', '细胞器', '细胞骨架', '有丝分裂', '减数分裂', '细胞分化', '细胞凋亡', '信号转导', '细胞周期', '内质网', '线粒体', '溶酶体']),
    rule('遗传学', '生物', ['遗传学', 'Genetics'], ['孟德尔', '基因', '染色体', 'DNA复制', '转录', '翻译', '基因突变', '基因重组', '伴性遗传', '连锁互换', '表观遗传', '中心法则']),
    rule('生理学', '医学', ['生理学', '人体生理学', 'Physiology'], ['动作电位', '静息电位', '血液循环', '呼吸', '消化', '泌尿', '神经调节', '内分泌', '反射弧', '内环境', '稳态', '心肌']),
    rule('药理学', '医学', ['药理学', 'Pharmacology'], ['药效学', '药动学', '受体', '激动药', '拮抗药', '半衰期', '生物利用度', '首过效应', '不良反应', '传出神经系统', '心血管药理']),
    rule('病理学', '医学', ['病理学', 'Pathology'], ['细胞适应', '可逆性损伤', '不可逆性损伤', '炎症', '肿瘤', '梗死', '坏死', '增生', '化生', '萎缩', '变性', '癌前病变']),
    rule('管理学', '经管', ['管理学', 'Management', '管理原理'], ['计划', '组织', '领导', '控制', '决策', '激励', '组织结构', '管理职能', '目标管理', '管理理论']),
    rule('微观经济学', '经管', ['微观经济学', 'Microeconomics', '微观经济'], ['供给', '需求', '弹性', '效用', '边际效用', '生产函数', '成本', '完全竞争', '垄断', '市场失灵', '一般均衡']),
    rule('宏观经济学', '经管', ['宏观经济学', 'Macroeconomics', '宏观经济'], ['GDP', '国民收入', '消费函数', 'IS-LM', '通货膨胀', '失业', '财政政策', '货币政策', '经济增长', '总供给', '总需求', '乘数']),
    rule('会计学', '经管', ['会计学', '会计基础', '基础会计', 'Accounting'], ['会计要素', '资产', '负债', '所有者权益', '收入', '费用', '利润', '借贷记账法', '资产负债表', '利润表', '现金流量表', '复式记账']),
    rule('财务管理', '经管', ['财务管理', 'Financial Management', '公司理财'], ['货币时间价值', '资本成本', '资本预算', '现金流', '杠杆', '股利政策', '营运资金', '风险与收益', '净现值']),
    rule('市场营销', '经管', ['市场营销', '市场营销学', 'Marketing'], ['市场细分', '目标市场', '市场定位', '4P', '产品策略', '价格策略', '渠道策略', '促销策略', '品牌', '消费者行为', '营销环境']),
    rule('民法学', '法学', ['民法学', '民法', 'Civil Law'], ['民事主体', '民事法律行为', '物权', '债权', '合同', '侵权责任', '诉讼时效', '人格权', '婚姻家庭', '继承']),
    rule('刑法学', '法学', ['刑法学', '刑法', 'Criminal Law'], ['犯罪构成', '正当防卫', '紧急避险', '犯罪未遂', '共同犯罪', '刑罚', '自首', '立功', '罪刑法定', '刑事责任']),
    rule('大学英语', '外语', ['大学英语', '英语', 'College English', 'CET', 'IELTS', 'TOEFL'], ['词汇', '语法', '阅读理解', '完形填空', '翻译', '写作', '听力', '四级', '六级', '英语作文', '长难句']),
    rule('中国近现代史纲要', '思政', ['中国近现代史纲要', '中国近现代史', '近现代史', 'Modern Chinese History'], ['鸦片战争', '太平天国', '洋务运动', '戊戌变法', '辛亥革命', '五四运动', '抗日战争', '解放战争', '新中国成立', '改革开放']),
    rule('马克思主义基本原理', '思政', ['马克思主义基本原理', '马克思主义', '马原', 'Marxism'], ['唯物论', '辩证法', '认识论', '历史唯物主义', '剩余价值', '资本主义', '社会主义', '商品', '价值规律', '实践']),
    rule('心理学', '教育', ['心理学', '普通心理学', 'Psychology'], ['感觉', '知觉', '记忆', '思维', '情绪', '动机', '人格', '能力', '学习理论', '心理发展', '意识', '注意']),
    rule('教育学', '教育', ['教育学', '教育原理', 'Education'], ['教育目的', '教育制度', '课程', '教学', '德育', '班主任', '教育研究方法', '教育功能', '人的发展']),
    rule('中国古代文学', '人文', ['中国古代文学', '古代文学', 'Chinese Ancient Literature'], ['诗经', '楚辞', '汉赋', '唐诗', '宋词', '元曲', '明清小说', '文学史', '李白', '杜甫', '苏轼', '红楼梦']),
    rule('结构力学', '土木', ['结构力学', 'Structural Mechanics'], ['静定结构', '超静定结构', '位移法', '力法', '弯矩图', '影响线', '虚功原理', '图乘法']),
    rule('混凝土结构', '土木', ['混凝土结构', '钢筋混凝土', 'Concrete Structure'], ['受弯构件', '受压构件', '受拉构件', '钢筋混凝土', '配筋', '承载力极限状态', '正常使用极限状态', '裂缝宽度', '预应力']),
    rule('土木工程材料', '土木', ['土木工程材料', '建筑材料', 'Civil Engineering Materials'], ['水泥', '混凝土', '钢材', '沥青', '砂浆', '强度', '耐久性', '和易性', '水灰比']),
    rule('建筑构造', '建筑', ['建筑构造', '房屋建筑学', 'Building Construction'], ['墙体', '楼板', '屋顶', '楼梯', '门窗', '基础', '变形缝', '建筑防水', '建筑保温']),
  ];

  const ASCII_TERM_RE = /^[a-z0-9+#]+$/;
  const ASCII_WORD_CHAR_RE = /[a-z0-9+#]/;

  function normalizeCourseString(input) {
    return String(input || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，。、,.!?！？；;：:'"“”‘’（）()【】\[\]《》<>·•\-—_/\\|]/g, '');
  }

  function countTerm(haystack, needle) {
    if (!haystack || !needle) return 0;
    const asciiOnly = ASCII_TERM_RE.test(needle);
    let count = 0;
    let position = 0;
    while (position <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, position);
      if (found < 0) break;
      if (!asciiOnly) {
        count += 1;
      } else {
        const before = haystack[found - 1];
        const after = haystack[found + needle.length];
        const beforeOk = !before || !ASCII_WORD_CHAR_RE.test(before);
        const afterOk = !after || !ASCII_WORD_CHAR_RE.test(after);
        if (beforeOk && afterOk) count += 1;
      }
      position = found + Math.max(1, needle.length);
    }
    return count;
  }

  let preparedRules = null;

  function getPreparedRules() {
    if (preparedRules) return preparedRules;
    preparedRules = COURSE_RULES.map((item) => ({
      course: item.course,
      category: item.category,
      aliases: item.aliases,
      keywords: item.keywords,
      aliasKeys: item.aliases.map(normalizeCourseString).filter(Boolean),
      keywordKeys: item.keywords.map(normalizeCourseString).filter(Boolean),
    }));
    return preparedRules;
  }

  function findRuleByCourseName(courseName) {
    const normalized = normalizeCourseString(courseName);
    if (!normalized) return null;
    let best = null;
    let bestLength = 0;
    for (const item of getPreparedRules()) {
      for (const alias of item.aliasKeys) {
        if (alias && normalized.includes(alias) && alias.length > bestLength) {
          best = item;
          bestLength = alias.length;
        }
      }
    }
    return best;
  }

  function cleanCourseCandidate(raw) {
    let value = String(raw || '').trim();
    value = value
      .replace(/[《》「」『』“”"'【】\[\]]/g, '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[，。；;：:、]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    value = value.replace(/(?:试卷|试题|考试卷?|期中|期末)$/g, '').trim();
    if (value.length < 2 || value.length > 30) return '';
    if (/^(课程|科目|考试|试卷|期中|期末|成绩|姓名|学号)$/.test(value)) return '';
    return value;
  }

  function findExplicitCourse(text) {
    const sample = String(text || '').slice(0, 8000);
    const pattern = /(?:课程名称|课程名|考试科目|科目|所属课程|适用课程|课程)\s*[:：]\s*([^\n\r，,。；;]{2,30})/g;
    for (const match of sample.matchAll(pattern)) {
      const candidate = cleanCourseCandidate(match[1]);
      if (candidate) return candidate;
    }
    return '';
  }

  function stripSourceMarkers(rawName) {
    let stem = stripExtension(String(rawName || '').normalize('NFKC'));
    stem = stem
      .replace(/20\d{2}\s*[-—–~至]\s*20\d{2}\s*(?:学年度|学年)?/g, ' ')
      .replace(/^(?:[-—–_\s]+[12](?=\D|$))/g, ' ')
      .replace(/20\d{2}\s*级/g, ' ')
      .replace(/20\d{2}\s*年?/g, ' ')
      .replace(/第?\s*[一二三四1-4]\s*学期/g, ' ')
      .replace(/[（(]\s*\d+\s*[）)]/g, ' ');
    return stem;
  }

  function detectSourceKind(fileName) {
    const name = stripExtension(String(fileName || ''));
    if (/期中/.test(name)) return '期中试卷';
    if (/期末/.test(name)) return '期末试卷';
    if (/真题/.test(name)) return '真题';
    if (/试卷|试题|考试卷?|测验|测试/.test(name)) return '试卷';
    if (/复习|总结/.test(name)) return '复习';
    if (/课件|讲义|PPT|幻灯片/i.test(name)) return '课件';
    if (/笔记/.test(name)) return '笔记';
    if (/习题|作业|练习/.test(name)) return '习题';
    if (/实验|实训/.test(name)) return '实验';
    const chapter = name.match(/第\s*[0-9一二三四五六七八九十百]+\s*章/);
    if (chapter) return chapter[0].replace(/\s+/g, '');
    return '';
  }

  function cleanFileStem(fileName) {
    let stem = stripSourceMarkers(fileName)
      .replace(/期中|期末|阶段|单元|综合|模拟|考试|测验|测试|试题|试卷|真题|习题|作业|练习|答案|解析|题解|参考答案|复习|总结|资料|课件|讲义|笔记|实验|报告|课程设计|大作业/g, ' ')
      .replace(/[（(].*?[）)]/g, ' ')
      .replace(/[\[\]【】《》「」『』]/g, ' ')
      .replace(/[._\-—–]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    stem = stem.replace(/^[\s\d]+|[_\-\s\d]+$/g, '').trim();
    if (stem.length > 28) stem = stem.slice(0, 28).trim();
    return stem;
  }

  function courseSubject(course, category) {
    if (!course) return '综合课程';
    return category && category !== '综合' ? `${category} · ${course}` : course;
  }

  function scoreCourseRule(item, filenameNorm, metaNorm, textNorm) {
    const contributions = new Map();
    let score = 0;
    let filenameAlias = false;
    let filenameAliasTerm = '';
    let metadataAlias = false;

    function add(term, weight) {
      if (!term || !weight) return;
      contributions.set(term, (contributions.get(term) || 0) + weight);
      score += weight;
    }

    // 文件名里的课程名权重最高；只取命中的最长别名，避免别名互相包含时重复加分
    let bestAlias = '';
    for (const alias of item.aliasKeys) {
      if (alias.length > bestAlias.length && countTerm(filenameNorm, alias) > 0) bestAlias = alias;
    }
    if (bestAlias) {
      const display = item.aliases[item.aliasKeys.indexOf(bestAlias)] || bestAlias;
      add(display, 28);
      filenameAlias = true;
      filenameAliasTerm = display;
    }
    for (const keyword of item.keywordKeys) {
      if (countTerm(filenameNorm, keyword) > 0) {
        const display = item.keywords[item.keywordKeys.indexOf(keyword)] || keyword;
        add(display, 3);
      }
    }

    if (metaNorm) {
      let bestMetaAlias = '';
      for (const alias of item.aliasKeys) {
        if (alias.length > bestMetaAlias.length && countTerm(metaNorm, alias) > 0) bestMetaAlias = alias;
      }
      if (bestMetaAlias) {
        add(item.aliases[item.aliasKeys.indexOf(bestMetaAlias)] || bestMetaAlias, 8);
        metadataAlias = true;
      }
      for (const keyword of item.keywordKeys) {
        if (countTerm(metaNorm, keyword) > 0) {
          add(item.keywords[item.keywordKeys.indexOf(keyword)] || keyword, 1);
        }
      }
    }

    for (let i = 0; i < item.aliasKeys.length; i += 1) {
      const count = countTerm(textNorm, item.aliasKeys[i]);
      if (count > 0) add(item.aliases[i] || item.aliasKeys[i], Math.min(count, 5) * 1.2);
    }
    for (let i = 0; i < item.keywordKeys.length; i += 1) {
      const count = countTerm(textNorm, item.keywordKeys[i]);
      if (count > 0) add(item.keywords[i] || item.keywordKeys[i], Math.min(count, 5) * 0.7);
    }

    const terms = [...contributions.entries()]
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, 4)
      .map(([term]) => term);

    return { item, score, terms, filenameAlias, filenameAliasTerm, metadataAlias };
  }

  function makeLabel(course, category, confidence, reason, terms, fileName) {
    const suffix = detectSourceKind(fileName);
    const titleParts = [course];
    if (suffix) titleParts.push(`${suffix}题库`);
    else titleParts.push('课程文件题库');
    const suggestedTitle = titleParts.join(' · ').slice(0, 80);
    return {
      course,
      category,
      subject: courseSubject(course, category),
      confidence,
      confidenceLabel: confidence === 'high' ? '高' : confidence === 'medium' ? '中' : '低',
      reason,
      terms,
      suggestedTitle,
    };
  }

  function recognizeCourse({ fileName = '', text = '', metadata = {}, metadataText = '' }) {
    const explicit = findExplicitCourse(text);
    const rules = getPreparedRules();
    if (explicit) {
      const matchedRule = findRuleByCourseName(explicit);
      const course = matchedRule ? matchedRule.course : explicit;
      const category = matchedRule ? matchedRule.category : '综合';
      return makeLabel(
        course,
        category,
        'high',
        `根据文件中的课程名称字段识别为「${course}」。`,
        [course],
        fileName,
      );
    }

    const filenameNorm = normalizeCourseString(stripSourceMarkers(fileName));
    const metaSource = [metadata?.title, metadata?.subject, metadata?.headerText, metadataText].filter(Boolean).join('\n');
    const metaNorm = normalizeCourseString(metaSource);
    const textSample = condenseText(cleanExtractedText(text), DETECT_MATERIAL_MAX);
    const textNorm = normalizeCourseString(textSample);

    const scored = rules
      .map((item) => scoreCourseRule(item, filenameNorm, metaNorm, textNorm))
      .sort((a, b) => b.score - a.score || b.item.course.length - a.item.course.length);
    const top = scored[0];
    const second = scored[1] || { score: 0 };

    if (top && (top.filenameAlias || top.score >= 3.2) && top.score > second.score + 1.0) {
      const margin = top.score - second.score;
      let confidence = 'low';
      if (top.filenameAlias && margin >= 3) confidence = 'high';
      else if (top.score >= 14 && margin >= 3) confidence = 'high';
      else if (top.score >= 6 && margin >= 2) confidence = 'medium';
      const source = top.filenameAlias ? '文件名' : '内容';
      const termList = top.terms.length ? `「${top.terms.slice(0, 4).join('、')}」` : '';
      const reason =
        confidence === 'low'
          ? `识别置信度较低，可能是「${top.item.course}」。请核对课程名称，必要时手动修改。`
          : `根据${source}中的${termList || '课程关键词'}识别为「${top.item.course}」。`;
      return makeLabel(top.item.course, top.item.category, confidence, reason, top.terms, fileName);
    }

    const fallback = cleanFileStem(fileName) || '综合课程';
    return makeLabel(
      fallback,
      '综合',
      'low',
      '没有匹配到明确的课程关键词，暂用文件名作为课程名。请核对课程名称，必要时手动修改。',
      [],
      fileName,
    );
  }

  // ============================================================
  // 导出
  // ============================================================
  globalThis.TilianExtractor = {
    AI_MATERIAL_MAX,
    LOCAL_MATERIAL_MAX,
    MAX_FILE_BYTES,
    MAX_PDF_PAGES,
    SUPPORTED_EXTENSIONS,
    ACCEPT_ATTRIBUTE,
    FileExtractError,
    FORMAT_LABELS,
    cleanExtractedText,
    cleanFileStem,
    condenseText,
    detectSourceKind,
    extractFile,
    formatBytes,
    formatCharCount,
    formatFileSummary,
    getExtension,
    getSupportedAccept: () => ACCEPT_ATTRIBUTE,
    recognizeCourse,
    validateFile,
  };
})();
