# emf-converter（浏览器轻量版）

- 上游：https://github.com/ChristopherVR/emf-converter
- npm：`emf-converter@5.1.3`
- 许可证：Apache-2.0（见同目录 `LICENSE`）
- 随题炼分发的是 `dist/lite.mjs`，未修改；仅用于在浏览器里把 Word 中的 WMF / EMF 公式图重放成 PNG。

题炼只调用其中的 `convertMetafileToDataUrl` 和 `getMetafileInfo`。轻量版不包含 TrueType 精确排版引擎和内置图片解码器，公式文字会交给浏览器画布字体引擎；如需完整版可替换为上游的 `dist/browser.mjs` 及 `browser-chunks/`。
