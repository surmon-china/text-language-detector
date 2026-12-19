# text-language-detector

[English](./README.md) · **简体中文** · [AI 参考文档 (`llms.txt`)](./llms.txt) · [更新日志](./CHANGELOG.md)

基于 **fastText WASM (`lid.176.ftz`)** 的零网络文本语言识别引擎——既可作为通用 npm 包运行在 Node.js / Bun / Deno / Vercel / 浏览器，也可零配置部署为 **Cloudflare Worker 私有 RPC** 服务。

- **覆盖 176 个上游模型标签**：内置量化模型 `lid.176.ftz`（约 916 KiB）
- **全端 WebAssembly 原生运行**：零运行时网络请求，原生兼容 Node.js、Bun、Deno、浏览器 / Web Worker 与 Cloudflare Workers（`workerd`）
- **亚毫秒级热推理**：Node.js 实测热均值约 `0.019 ms`（`pnpm bench`）；Cloudflare Service Binding 私有 RPC 热均值 `1.70 ms` / p95 `3 ms`
- **克制拒识，绝不硬猜**：保守单语脚本快路径（`ja`、`ko`、`th`、`km`、`lo`、`si`）+ 动态置信度下限 + Top-2 分差守卫
- **零 WASM 侵入的契约入口**：调用方 Worker 仅导入 `@surmon/text-language-detector/contract`，0 字节引擎与模型进入业务产物
- **极简单一接口**：唯一核心方法 `detect(text, options?) => Promise<DetectedLanguage | null>`

---

## 快速开始

```bash
pnpm add @surmon/text-language-detector
```

> **运行时说明**：本包为纯 ESM（`"type": "module"`，要求 Node.js `>=22`；CommonJS 项目可通过动态 `await import('@surmon/text-language-detector/node')` 加载）。已在 Node.js 22/24/25、Bun 与 Deno 中实测通过（Deno 使用本地 `node_modules` 安装布局时需授予 `--allow-read` 文件读取权限）。

### 1. Node.js / Bun / Deno / Vercel

```ts
import { detect } from '@surmon/text-language-detector/node';

await detect('How does WebAssembly run inside Cloudflare Workers?'); // 'en'
await detect('这篇文章介绍了如何在边缘节点上运行语言识别模型。'); // 'zh'
await detect('今日はとても良い天気ですね。'); // 'ja'
await detect('https://github.com/surmon-china/text-language-detector'); // null
```

在 **Vercel Node.js Functions**、AWS Lambda 等任意 Node 兼容 Serverless 平台中用法完全一致，直接在接口处理函数中引入 `@surmon/text-language-detector/node` 即可。

通过 `scriptHint.ignoreTerms` 可在计算脚本占比与置信度长度分桶时排除特定领域外来词（不会修改送入 fastText 的完整原文）：

```ts
await detect('Kubernetes Ingress สอนอะไร', {
  scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
});
// 'th'（直接命中脚本快路径，零 WASM 触发）
```

### 2. 浏览器 / Web Worker（Vite 等前端工程）

纯前端 100% 本地离线运行（总计约 950 KiB gzip，零后端接口依赖）：

```ts
import { createDetector, createFastText, createLazyPredictor } from '@surmon/text-language-detector';
import wasmUrl from '@surmon/text-language-detector/assets/fasttext.wasm?url';
import modelUrl from '@surmon/text-language-detector/assets/lid.176.ftz?url';

const detect = createDetector(
  createLazyPredictor(async () => {
    const [wasm, model] = await Promise.all([
      WebAssembly.compileStreaming(fetch(wasmUrl)),
      fetch(modelUrl).then((r) => r.arrayBuffer()),
    ]);
    return createFastText(wasm, model);
  }),
);
```

### 3. Cloudflare Worker（私有 RPC 服务）

本仓库在根目录独立维护了 Cloudflare Worker 部署入口（`worker/index.ts` 与 `wrangler.jsonc`，默认 `name: "text-language-detector"`、`workers_dev: false`、`preview_urls: false`、`fetch()` 返回 `404`）。

1. 在 **Cloudflare Workers Builds** 中直接关联本仓库并配置部署命令 `pnpm deploy`（或在本地执行 `pnpm deploy`）。
2. 在**同账号**调用方 Worker 的 `wrangler.jsonc` 中配置 Service Binding：

```jsonc
// caller-worker/wrangler.jsonc
{
  "services": [
    {
      "binding": "LANGUAGE_DETECTOR",
      "service": "text-language-detector",
      "entrypoint": "LanguageDetector"
    }
  ]
}
```

3. 在调用方 Worker 中**仅导入**零 WASM 契约入口：

```ts
import { isDetectedLanguage, type LanguageDetectorService } from '@surmon/text-language-detector/contract';

export interface Env {
  LANGUAGE_DETECTOR: Service & LanguageDetectorService;
}

const detected = await env.LANGUAGE_DETECTOR.detect(userText);
const language = isDetectedLanguage(detected) ? detected : null;
```

> **在自有 Worker 中直接集成**：从 `@surmon/text-language-detector` 引入 `createDetector`、`createFastText`、`createLazyPredictor`，静态导入 `@surmon/text-language-detector/assets/fasttext.wasm` 与 `@surmon/text-language-detector/assets/lid.176.ftz`，并在 `wrangler.jsonc` 中配置 `"rules": [{ "type": "Data", "globs": ["**/*.ftz"], "fallthrough": true }]` 即可。本地双 Worker 联调可直接传入双配置：`wrangler dev -c caller/wrangler.jsonc -c detector/wrangler.jsonc`。

---

## 导出入口

| 子路径                                                | 用途                                                                                                                                | 是否含 WASM / 模型 |
| :---------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :----------------: |
| `@surmon/text-language-detector`                      | 通用核心（`createDetector`、`createLazyPredictor`、`createFastText`、`languageOf`、`isDetectedLanguage`、`DEFAULT_DETECT_OPTIONS`） |         否         |
| `@surmon/text-language-detector/contract`             | 零依赖 RPC 类型、深度冻结的 `DEFAULT_DETECT_OPTIONS` 与 `isDetectedLanguage` 守卫（面向调用方 Worker）                              |         否         |
| `@surmon/text-language-detector/node`                 | Node.js / Bun / Deno / Vercel 开箱即用入口（`detect()` / `createNodeDetector()`）                                                   |  从本地磁盘懒加载  |
| `@surmon/text-language-detector/assets/fasttext.wasm` | 原始校验版 WASM 二进制（供浏览器、Cloudflare Worker 与自定义加载器使用）                                                            |         是         |
| `@surmon/text-language-detector/assets/lid.176.ftz`   | 原始校验版量化模型（供浏览器、Cloudflare Worker 与自定义加载器使用）                                                                |         是         |

---

## 配置项

`DetectOptions` 所有字段均可选且为纯 JSON 可序列化结构（天然兼容 Cloudflare Worker RPC），默认值均经对照实验验证（同时以深度冻结的 `DEFAULT_DETECT_OPTIONS` 从主入口与 `/contract` 导出）：

| 参数                     | 类型                           | 默认值      | 说明                                                                                                                |
| :----------------------- | :----------------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------ |
| `minLetters`             | `number`                       | `2`         | 进入识别流程所需的最少 Unicode 字母数（`\p{L}`）。                                                                  |
| `maxLength`              | `number`                       | `2048`      | 规范化后送入检测器的最大 UTF-16 字符数（钳制在 `[1, 65536]`）。                                                     |
| `minMargin`              | `number`                       | `0.15`      | fastText Top-1 与 Top-2 分数的最小差值，低于该值则拒识。                                                            |
| `confidenceFloor.short`  | `number`                       | `0.70`      | 有效 Unicode 字母数 `<= 5` 时的最低 Top-1 分数。                                                                    |
| `confidenceFloor.medium` | `number`                       | `0.50`      | 有效 Unicode 字母数 `6–15` 时的最低 Top-1 分数。                                                                    |
| `confidenceFloor.long`   | `number`                       | `0.35`      | 有效 Unicode 字母数 `> 15` 时的最低 Top-1 分数。                                                                    |
| `scriptHint`             | `boolean \| ScriptHintOptions` | `true`      | 开关或微调保守单语脚本快路径（`ja`、`ko`、`th`、`km`、`lo`、`si`）；设为 `false` 则始终交由 fastText。              |
| `scriptHint.minChars`    | `number`                       | `3`         | 触发脚本快路径所需的最少有效字符数与主脚本字符数。                                                                  |
| `scriptHint.minRatio`    | `number`                       | `0.58`      | 主脚本字符占全文本有效字符的最低比例（`[0, 1]`）。                                                                  |
| `scriptHint.minCjkChars` | `number`                       | `2`         | 将汉字并入日/韩快路径所需的假名或谚文最少独立字符数。                                                               |
| `scriptHint.minCjkRatio` | `number`                       | `0.15`      | 假名占 `假名+汉字`（或谚文占 `谚文+汉字`）的最低比例。                                                              |
| `scriptHint.ignoreTerms` | `readonly string[]`            | `undefined` | 在计算脚本占比与置信度长度分桶时剔除的领域术语（按 Unicode 字母边界大小写不敏感匹配，不改变送入 fastText 的文本）。 |
| `ignoreUrls`             | `boolean`                      | `true`      | 是否直接拒识独立 URL（`http(s)://...`、`www....`）并返回 `null`。                                                   |

---

## `text-language-detector` 为何而生？

在 JavaScript 边缘运行时中实现高准确率的语言识别，长期面临三难困境：

1. **纯 JS n-gram 方案**（`franc`、`tinyld` 等）在短文本、混合文字与近亲语种上误判率高；扩大语种候选集后，竞争性误判反而进一步加剧。
2. **上游 `fasttext.wasm.js`** 无法直接在 Cloudflare Workers（`workerd`）中运行：Emscripten 默认环境检测会将 `workerd` 误判为不支持的 shell 并直接抛错；实例化失败时会回退至异步 `fetch()`；模型加载后仍在 MEMFS 残留约 916 KiB 副本；原始标签还夹杂 `als`、`sh`、`eml` 等 Wikipedia 历史遗留码。
3. **外部 HTTP / LLM 接口**会引入额外网络往返、用户文本出境、密钥管理与按次计费成本。

`text-language-detector` 以不到 200 行零依赖 TypeScript 逐一化解上述问题：

- **确定性 `workerd` 胶水适配**：仅在资产同步阶段改写 Emscripten 胶水中 3 处环境分支（`scripts/vendor.mjs`），全部二进制与胶水均以 Git blob SHA-1 离线校验（`pnpm vendor:check`）。
- **快速失败与严格内存回收**：基于已编译的 `WebAssembly.Module` 异步接管 `WebAssembly.instantiate`（原生兼容浏览器主线程与 `workerd`，同时彻底阻断异步 `fetch` 回退）；`loadModel()` 载入 C++ 堆后立即 `FS.unlink` 释放约 916 KiB MEMFS 副本；每次预测均在 `finally` 中显式释放 C++ vector。
- **Isolate 级懒初始化复用**：并发请求共享同一初始化 Promise；初始化失败绝不缓存 rejected Promise，后续请求可自然恢复。
- **历史标签修正与标准归一**：在交由 `Intl.Locale` 规范化之前，先行修正 `als` → `gsw`、保留 `sh`、拒识废弃码 `eml`。
- **保守脚本快路径与明确拒识**：单一明确文字直接返回，无需触发 WASM 初始化；支持剥离成对引号与领域外来词（`scriptHint.ignoreTerms`）以校准脚本占比与有效长度分桶；证据不足时坦诚返回 `null`。

---

## 识别链路

```mermaid
flowchart LR
    I["输入文本 + options"] --> N["限长截断与 NFC 规范化"]
    N --> G{"空文本 / <minLetters<br/>或纯 URL?"}
    G -->|是| NULL1["null (拒识)"]
    G -->|否| E["构造脚本证据<br/>(剥离引号与 ignoreTerms)"]
    E --> S{"命中保守脚本快路径?<br/>(ja / ko / th / km / lo / si)"}
    S -->|命中| OUT1["BCP-47 主标签<br/>(跳过 WASM)"]
    S -->|未命中| M["懒加载 fastText WASM<br/>(lid.176.ftz · Top-2)"]
    M --> C{"score >= floor(len(E))<br/>且 margin >= minMargin?"}
    C -->|满足| OUT2["规范化 BCP-47"]
    C -->|不满足| NULL2["null (拒识)"]
```

---

## 模型覆盖与已知边界

- **上游标签与封装输出**：内置 `lid.176.ftz` 模型包含 176 个上游标签；`languageOf()` 会将 `als` 映射为 `gsw`、保留 `sh`、拒识已废弃的 `eml`（返回 `null`），其余标签统一经 `Intl.Locale` 规范化为 2–3 位小写 BCP-47 主标签。
- **未覆盖语种与文字转写**：模型未收录的语种（例如巴利语 `pi`）不会输出独立语言码；使用泰文或僧伽罗文转写的巴利语文本会被归类为该文字对应的常见语种（`th` / `si`）。
- **近亲语种与极短句**：剩余边际误差主要集中在近亲语种对（`id`/`ms`、`ne`/`hi`、`mr`/`hi`、`uk`/`ru`、`hr`/`sr`、`yue`/`zh`）与单词级短文本，因此引擎在分差或置信度不足时宁可返回 `null` 也不盲猜。

---

## 技术选型与方案对比

在最终选定 `fastText lid.176.ftz` WASM 与保守规则组合之前，我们对主流 JS 库与模型方案进行了受控 V8/Chromium 与隔离 Cloudflare Workers 验证：

| 候选方案 / 库                                                                      | 覆盖与体积                                                 | 实测发现的主要问题                                                                                                                                                                                                                                                        | 结论     |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------- |
| **`franc-min` / `franc` / `franc-all`**（[仓库](https://github.com/wooorm/franc)） | 约 82 / 187 / 414 语种；纯 JS                              | `franc-min` 缺少希伯来语（`he`）、高棉语（`km`）、藏语（`bo`）、老挝语（`lo`）；在 168 条短句/多语对照样本中 `franc 6.2.0` 默认仅 **67.3%**（调优后 **76.8%**），典型误判频发（如 `What is sati?` → 艾马拉语、6/6 印尼语全错），且单次耗时比 fastText WASM **慢约 20 倍** | 弃用     |
| **`whatlang` / `CLD3` / `ELD`**                                                    | 轻量；覆盖不一                                             | 存在关键小语种缺口（例如 `whatlang` 缺 `bo`/`lo`、`CLD3` 缺 `bo`），语种总数并不能直接等同于短文本准确率                                                                                                                                                                  | 弃用     |
| **`fastText lid.176.bin`**                                                         | 176 语种；约 126 MB                                        | 体积过大，无法装入 Worker 产物或轻量边缘函数                                                                                                                                                                                                                              | 弃用     |
| **`NLLB lid218e.bin`**                                                             | 218 语种；约 1.2 GB                                        | 体积过大，且附带非商业许可约束                                                                                                                                                                                                                                            | 弃用     |
| **双引擎（`fastText` + `franc`）**                                                 | 176+ 语种                                                  | 混合文字专项测试耗时增加约 3.4 倍（`0.071 ms` vs `0.021 ms`），准确率反而下降（`65/78` vs `70/78`）                                                                                                                                                                       | 弃用     |
| **LLM / 外部 HTTP API**                                                            | 覆盖广                                                     | 带来额外网络延迟、按 token 计费、密钥管理与用户文本出境风险                                                                                                                                                                                                               | 弃用     |
| **`text-language-detector`（`lid.176.ftz` WASM）**                                 | **176 上游标签；模型约 916 KiB（Worker gzip 约 953 KiB）** | **仓库 41 条基线 41/41（100%）；227 条多语/领域/拒识评测默认配置 211/227（93.0%）、叠加调用侧领域规则 215/227（94.7%）；Node 热均值约 0.019 ms；Cloudflare Worker 私有 RPC 热均值 1.70 ms；零网络请求**                                                                   | **采用** |

### 热推理耗时对比（同一 V8 / Chromium 环境）

```mermaid
xychart-beta
    title "V8 / Chromium 热推理单次均值耗时 (ms，越低越好)"
    x-axis ["franc (原始)", "franc + 规则", "fastText (原始)", "fastText + 脚本快路径"]
    y-axis "平均耗时 (ms)" 0 --> 0.55
    bar [0.491, 0.451, 0.031, 0.022]
```

---

## 基准测试

### 1. 本地 Node.js 可复现基线（`pnpm bench`）

执行 `pnpm bench` 可直接复现仓库内置的 41 条多语 + 拒识回归基线（覆盖 27+ 语种、短句/引号与 5 条非语言噪声，热循环 2,000 次；出现未命中自动以非零状态码退出）。Node.js `v25.9.0` 实测结果：

| 指标                                     |             实测结果 |
| :--------------------------------------- | -------------------: |
| 语料总准确率                             | **41 / 41 (100.0%)** |
| 非语言正确拒识                           |   **5 / 5 (100.0%)** |
| 冷启动 WASM + 模型初始化（首次模型调用） |         **26.69 ms** |
| 热调用均值耗时                           |        **0.0191 ms** |
| 热调用 p50 耗时                          |        **0.0193 ms** |
| 热调用 p95 耗时                          |        **0.0384 ms** |

### 2. 历史 227 条多语 / 领域 / 拒识评测（Cloudflare Workers 私有 RPC）

在外部 227 条评测集（100 条佛学领域问答、104 条多语挑战、23 条拒识样本）上，分别使用通用包默认值与叠加调用侧领域规则实测（Node 与本地 Worker Service Binding RPC 结果完全一致）：

| 配置                                  | 领域语料 (100) | 多语挑战 (104) | 拒识 (23) |          合计 (227) |
| :------------------------------------ | -------------: | -------------: | --------: | ------------------: |
| **独立包默认配置**（Node 与 Worker）  |         98/100 |         95/104 |     18/23 | **211/227 (93.0%)** |
| **叠加调用侧领域规则**（Tipitaka.ai） |         98/100 |         96/104 |     21/23 | **215/227 (94.7%)** |

隔离 Cloudflare Workers Service Binding POC 中的 227 次热 RPC 延迟分布：

| 执行路径                      |    次数 | 平均 RPC 耗时 | p95 RPC 耗时 |
| :---------------------------- | ------: | ------------: | -----------: |
| 前置守卫拒识（未触发 WASM）   |      16 |       1.50 ms |         2 ms |
| 保守脚本快路径（未触发 WASM） |      57 |       1.54 ms |         2 ms |
| fastText WASM 模型路径        |     154 |       1.79 ms |         3 ms |
| **全部热识别**                | **227** |   **1.70 ms** |     **3 ms** |

- **零 WASM 命中率**：73 / 227（32.2%）在前置守卫与脚本层直接返回，不触达模型推理。
- **冷启动开销**：历史 Workers POC 实测冷启动约 67 ms RPC 端到端耗时 / 约 45 ms CPU（每个 isolate 仅发生一次）。鉴于 Cloudflare Workers 免费档官方标称 CPU 限额为 10 ms，建议在目标套餐实测冷启动，生产环境推荐使用 **Workers Paid (Standard)** 套餐。
- **Worker 产物体积**：总上传 `1517.24 KiB` / gzip `953.11 KiB`（其中 `lid.176.ftz` 938,013 B、`fasttext.wasm` 432,293 B、`fasttext.worker.js` 122,070 B）。WASM 线性内存约 `16.125 MiB`，完全隔离在语言识别 Worker 内部，不占用主业务内存。
- **增量成本估算**：按 [Cloudflare Workers Standard 计费](https://developers.cloudflare.com/workers/platform/pricing/)，Service Binding 不额外收取请求费；按保守估计每次热调用 1 ms CPU + 1% 冷调用 45 ms CPU，每 100 万次识别约消耗 144 万 CPU ms（超出每月 3,000 万免费 CPU ms 后增量约 $0.0288）。

---

## 谁在使用

- **[Tipitaka.ai](https://tipitaka.ai)** — 以 Cloudflare Worker 私有 RPC 方式部署，为全球 176 种语言的实时用户问答提供低延迟语言识别与统计分析，在调用侧结合巴利语前置过滤与 `scriptHint.ignoreTerms`。

> 如果你的产品或开源项目也在使用 `text-language-detector`，欢迎提交 PR 加入此清单。

---

## 资产校验与可复现构建

所有第三方二进制资产均以原字节随仓提交，日常构建完全离线，并对照固定上游（`yunsii/fasttext.wasm.js` commit `72c72a1462074ea465351596571a4cd87a5f2434`）的 Git blob SHA-1 严格校验：

| 文件                           | 上游 Git Blob SHA-1                        |
| :----------------------------- | :----------------------------------------- |
| `fastText.common.js`（适配前） | `c9021cda3f660203bde01811952649b1728e3b04` |
| `fastText.common.wasm`         | `f3896d4eccb317c74798a1fb1a4026f3eb4d245b` |
| `lid.176.ftz`                  | `1fb85b357b22f67f019567f0e7003f4d49bda7a0` |

```bash
pnpm vendor:check   # 离线校验二进制与胶水哈希
pnpm test           # 运行 Node.js 与真实 Cloudflare Workers (workerd) 测试套件
pnpm test:pack      # 打包真实 npm tarball 并在隔离目录验证所有导出入口与资产
pnpm bench          # 复现本地 Node.js 准确率与延迟回归基线（有未命中则失败退出）
pnpm build          # 构建 ESM 与 .d.ts npm 产物
pnpm build:worker   # Cloudflare Worker 打包预检
```

---

## 许可与致谢

本包以复合许可 **`(MIT AND CC-BY-SA-3.0)`** 发布：

- **本项目源码与封装**：[MIT License](./LICENSE) © Surmon
- **fastText C++ 库**：MIT License © Facebook, Inc.（[facebookresearch/fastText](https://github.com/facebookresearch/fastText)）
- **fasttext.wasm.js**：MIT License © Yuns（[yunsii/fasttext.wasm.js](https://github.com/yunsii/fasttext.wasm.js)）
- **预训练模型 `lid.176.ftz`**：[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) © Facebook AI Research（[官方模型说明](https://fasttext.cc/docs/en/language-identification.html)）。文件级许可范围详见 [`vendor/NOTICE.md`](./vendor/NOTICE.md)。
