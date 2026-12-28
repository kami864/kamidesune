# 随项目分发的解析库

这些文件让题炼在 **不执行 `npm install`、不需要联网** 的情况下解析课程文件。

| 组件 | 用途 | 版本 | 许可 |
| --- | --- | --- | --- |
| [PDF.js](https://mozilla.github.io/pdf.js/) | 浏览器内读取文字版 PDF | 3.11.174 | Apache-2.0 |
| [fflate](https://github.com/101arrowz/fflate) | 浏览器内解压 DOCX / PPTX（ZIP） | 0.8.4 | MIT |
| [word-extractor](https://github.com/morungos/node-word-extractor) | 本机服务解析旧版 `.doc`，并可兜底解析 DOCX | 1.0.4 | MIT |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | 浏览器内生成局域网手机同步二维码 | 1.4.4 | MIT |
| [saxes](https://github.com/lddubeau/saxes)、[xmlchars](https://github.com/lddubeau/xmlchars)、[yauzl](https://github.com/thejoshwolfe/yauzl)、[fd-slicer](https://github.com/andrewrk/node-fd-slicer)、[pend](https://github.com/andrewrk/node-pend)、[buffer-crc32](https://github.com/brianloveswords/buffer-crc32) | word-extractor 的运行时依赖 | — | ISC / MIT |

- `pdf.min.js` 与 `pdf.worker.min.js` 来自 `pdfjs-dist/build/`。
- `qrcode.js` 来自 `qrcode-generator/js/qrcode.js`，许可原文见 `licenses/LICENSE-qrcode.txt`。
- `cmaps/` 用于中文 PDF 的字符映射，`standard_fonts/` 用于 PDF 标准字体回退。
- `node_modules/` 只由本地 Node 服务加载，静态服务已经禁止浏览器直接访问其中的文件。
- 各组件的许可原文位于 `licenses/`；PDF.js 字体和 CMap 另见其自身许可文件。
