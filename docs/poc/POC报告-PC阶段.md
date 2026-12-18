# POC 报告（PC 阶段）

- 日期：2026-12-18
- 范围：PC 端（Windows）可行性验证与 T01 引擎选型
- 对应需求文档：`docs/requirements/在线工具站-需求文档.md` v1.0，8.4 POC 清单
- 说明：**移动端真机验证延后**——等全部功能完成、找到手机后再统一验证（iOS / Android 真机性能、内存、触控、Safari 特有行为、二维码扫描等）。本报告只覆盖 PC 可验证项。

## 1. 测试环境与产物

| 项 | 值 |
|---|---|
| 机器 | Windows（本地开发机），Node v24.11.1，npm 11.6.2，Python 3.12 + Pillow 12.1 |
| 浏览器 | Playwright 1.57 自带 Chromium 143（headless）；另跑 Playwright WebKit 26.0 仅作兼容性冒烟（非真实 Safari） |
| 样本 | 8 张合成样本，见 `poc/samples/`（Logo、线稿、印章、签名、扫描件、扁平插画、照片、12MP 大图） |
| 代码 | `poc/bench.html`、`poc/run_poc.mjs`、`poc/run_webkit.mjs`、`poc/screenshot_compare.mjs`、`poc/make_samples.py` |
| 结果 | `poc/results/poc_results.json`、`poc/results/poc_results_webkit.json`、`poc/results/svg/*`、`poc/results/compare_bw.png`、`poc/results/compare_color.png` |
| 复现 | `cd poc && python make_samples.py && node run_poc.mjs && node screenshot_compare.mjs && node run_webkit.mjs`（首次需 `npm install`） |

> 样本为程序合成（无版权问题），覆盖典型场景但不等同于海量真实素材；耗时受机器/浏览器版本影响，本报告数字用于横向对比与量级判断。

## 2. T01 位图转 SVG — 引擎对比

实现条件：样本长边均 ≤ 1500 px 不缩放；黑白引擎统一预二值化阈值 128（VTracer 用内置 `binaryThreshold: 128`）；彩色统一 16 色、精度 3 位小数；计时不含图片解码；`MAE` 为渲染结果与参考图（黑白为二值化原图 / 彩色为原图）在 480px 下的平均像素误差，`bad` 为单通道差 >48 的像素占比。**两轮复跑耗时波动较大（首次约 0.9–1.0 s，复跑约 0.3–0.4 s），下表为复跑结果。**

### 2.1 黑白模式（线稿 / 印章 / 签名 / 扫描件）

| 样本 | 引擎 | 耗时 | SVG 体积 | 路径数 | MAE | bad |
|---|---|---|---|---|---|---|
| lineart_1000 | **Potrace** | **28.3 ms** | **5,572 B** | 18 | 0.88 | 0.85% |
| lineart_1000 | vtracer-bw | 102.2 ms | 13,115 B | 18 | 1.14 | 1.05% |
| lineart_1000 | imagetracer-bw | 235.1 ms | 12,303 B | 26 | 1.89 | 1.54% |
| seal_800 | **Potrace** | **6.9 ms** | **2,968 B** | 4 | 1.29 | 1.29% |
| seal_800 | vtracer-bw | 108.5 ms | 16,045 B | 4 | 1.25 | 1.24% |
| seal_800 | imagetracer-bw | 76.1 ms | 5,465 B | 9 | 2.44 | 2.04% |
| signature_900x600 | **Potrace** | **5.8 ms** | **2,172 B** | 3 | 0.53 | 0.48% |
| signature_900x600 | vtracer-bw | 31.9 ms | 4,292 B | 3 | 0.85 | 0.71% |
| signature_900x600 | imagetracer-bw | 61.2 ms | 5,288 B | 4 | 0.97 | 0.73% |
| scan_1000x1300 | **Potrace** | **19.8 ms** | **45,251 B** | 227 | 2.34 | 2.01% |
| scan_1000x1300 | vtracer-bw | 92.6 ms | 81,871 B | 207 | 2.56 | 2.30% |
| scan_1000x1300 | imagetracer-bw | 148.6 ms | 109,417 B | 311 | 3.68 | 2.67% |

视觉对比（`poc/results/compare_bw.png`）：
- **Potrace**：线条最干净顺滑、文字最清晰、输出最小、速度快 3–15 倍；
- **VTracer binary**：结果可用、速度也远低于 3s 目标，但体积约为 Potrace 的 2–5 倍，细节略毛糙；
- **ImageTracer.js**：印章文字/线稿出现更多碎路径与轻微锯齿，扫描件文字发虚，体积最大。

**结论：黑白模式选 Potrace（`esm-potrace-wasm` 0.5.1，GPLv2）。** 用户已确认接受 GPL 开源；需按 8.5 第 5 条执行：仓库公开、根目录 `LICENSE` 与第三方许可清单、About/README 提供源码链接、避免 GPLv2 不兼容依赖（Apache-2.0）。备选 VTracer binary（MIT）可在未来需要避免 GPL 时替换。

### 2.2 彩色模式（Logo / 扁平插画）

| 样本 | 引擎 | 耗时 | SVG 体积 | 路径数 | MAE | bad |
|---|---|---|---|---|---|---|
| logo_1000 | **vtracer-color** | **320.5 ms** | **14,068 B** | **14** | **1.05** | 0.39% |
| logo_1000 | imagetracer-color | 486.7 ms | 63,253 B | 143 | 1.68 | 0.99% |
| illustration_1200x900 | **vtracer-color** | **424.1 ms** | **54,522 B** | **33** | 3.17 | 0.49% |
| illustration_1200x900 | imagetracer-color | 546.2 ms | 151,166 B | 831 | 2.3 | 0.48% |

视觉对比（`poc/results/compare_color.png`）：
- **VTracer**：Logo 文字与圆角平滑、颜色干净，路径数只有 ImageTracer 的 1/10，输出体积约为其 1/4–1/3；插画同样路径数极少（33 vs 831），可编辑性好得多；
- **ImageTracer**：Logo 路径碎裂、文字边缘出现细碎多边形；插画虽 MAE 略低，但产生大量碎路径，SVG 体积大。

**结论：彩色模式选 VTracer（`vtracer-browser` 0.0.3，MIT；wasm 232 KB / gzip 102 KB，JS 共 26 KB / gzip 8 KB）。** 1000×1000 与 1200×900 均 ≤ 0.5 s（冷启动首轮约 0.9–1.0 s），远低于 ≤ 5 s 目标。

### 2.3 大图与解码/缩放（PC）

`big_4000x3000.jpg`（12 MP）实测：

| 项目 | 结果 |
|---|---|
| 完整解码 `createImageBitmap` | 45.8 ms（4000×3000） |
| 解码同时缩放到 1500×1125（`resizeWidth/resizeHeight`） | 103.1 ms |
| 缩放后 1500×1125 Potrace 黑白 | 34.8 ms / 2,502 B |
| 缩放后 1500×1125 VTracer binary | 196.6 ms / 9,570 B |
| 缩放后 1500×1125 VTracer 彩色 poster | 562.1 ms / 35,084 B |

结论：PC 端大图缩放与追踪耗时远低于预期；注意 Chromium 中 `createImageBitmap` 带 resize 选项比完整解码略慢（但显著省内存），iOS 真机内存/耗时表现待手机阶段复测。

### 2.4 WebKit / Safari 相关发现（重要）

Playwright WebKit 26.0（Windows 构建）冒烟结果：

- 该构建 **没有 `OffscreenCanvas`**，`vtracer.convert(blob)` 直接报错并给出明确提示；`convertPixels` 正常：Logo 1000×1000 耗时 822 ms、输出 14,068 B；
- Potrace 在该环境正常：线稿 58 ms、5,572 B；
- 该构建的 `canvas.toBlob('image/webp')` 返回 `image/webp`（与真实 Safari 已知的「不支持 WebP 编码、回退 PNG」不一致），说明 **Playwright WebKit 不能替代真实 Safari 行为验证**。

**实现建议（已考虑 D2 决策）**：T01 彩色实现优先走 `convertPixels`（主线程/Worker 解码 `createImageBitmap` 后取 `ImageData` 传入像素）而不是 `convert(file)`：
- 不依赖 `OffscreenCanvas`，规避 WebKit 差异；
- 官方 README 也说明 `convertPixels` 更快（省去 worker 内解码与 canvas 往返）；
- 最低 iOS 版本仍按 D2 保持 16.4+，不因此下调承诺；
- 真实 Safari 的 WebP 编码检测、文件下载、剪贴板与 `OffscreenCanvas` 行为仍按计划在手机阶段验证（代码使用运行时探测，不依赖 UA 假定）。

## 3. PC 端平台能力探针

### 3.1 WebP 编码探测（T03）

| 环境 | `toBlob('image/jpeg')` | `toBlob('image/webp')` | `toBlob('image/png')` |
|---|---|---|---|
| Chromium 143 | image/jpeg | **image/webp** | image/png |
| Playwright WebKit 26 | image/jpeg | image/webp（不代表真实 Safari） | image/png |

结论：Chromium 支持编码 WebP；运行时探测逻辑仍按 D12 实现（4×4 canvas + 比较 `blob.type`），真实 Safari 行为在手机阶段验证。

### 3.2 剪贴板（D13 校准的 PC 部分）

headless Chromium 143 授权剪贴板后：

| 长度 | 写入 + 回读 | 耗时 |
|---|---|---|
| 256 KB | 成功，回读一致 | 5.1 ms |
| 512 KB | 成功，回读一致 | 10.4 ms |
| 1 MB | 成功，回读一致 | 19.0 ms |
| 5 MB | 成功，回读一致 | 90.5 ms |

结论：PC 端 5 MB 以内写入正常；后续按 D13 校准结果将**桌面端阈值上调为 5 MB**，移动端维持 256 KB，待 iPhone / Android 真机实测后再决定是否调整。

### 3.3 文件 Base64（T02，PC 部分）

- 30 MB 数据分块转 Base64：**225.9 ms**，输出 41,943,040 字符（长度比 1.333）；
- 页面 JS 堆占用：`usedJSHeapSize ≈ 104 MB`、`totalJSHeapSize ≈ 159 MB`（Chromium `performance.memory`，约值，不含 Worker/DOM 峰值）；
- 结论：PC 端 30 MB 上限可行；移动端 15 MB 上限与真实内存峰值待手机阶段验证。

### 3.4 正则 Worker 超时（T09）

- 灾难性回溯表达式 `(a+)+$` 对 `"a".repeat(30) + "!"`：Worker 在 1000 ms 超时后被 `terminate()`，实测 1006.6 ms 返回、主线程未阻塞；
- 零宽匹配守卫（`m[0].length === 0` 时 `lastIndex++`）：`a*` 对 `"bbb"` 正常结束（4 个匹配），无死循环。
- 结论：Worker + 超时方案可行。

### 3.5 SVG 优化（T05）

SVGO **4.1.0** `svgo.browser.js` 在 module Worker 中执行（`multipass: true`）：

| 输入 | 优化前 | 优化后 | 耗时 | 像素差异 | 安全检查 |
|---|---|---|---|---|---|
| VTracer Logo SVG | 14,068 B | 8,853 B（-37%） | 29.5 ms | MAE 0.01 / bad 0% | 无 `<script>` / 无 `<image>` |
| Potrace 线稿 SVG | 5,572 B | 4,749 B（-15%） | 23.7 ms | MAE 0 / bad 0% | 无 `<script>` / 无 `<image>` |

包体：`svgo.browser.js` 786.1 KB raw / **190.8 KB gzip** → 体积偏大，必须仅在 T05 页面按需加载（不影响首页 ≤150KB 预算）。

### 3.6 依赖体积实测（gzip）

| 文件 | raw | gzip |
|---|---|---|
| vtracer `index.js` | 8.6 KB | 2.8 KB |
| vtracer `worker.js` | 16.8 KB | 5.3 KB |
| vtracer `vtracer_bg.wasm` | 232 KB | 101.8 KB |
| potrace `index.js`（含 wasm） | 74.2 KB | 30.0 KB |
| imagetracer `imagetracer_v1.2.6.js` | 46 KB | 11.7 KB |
| svgo `svgo.browser.js` | 786.1 KB | 190.8 KB |

## 4. 待验证项（延后到手机阶段 / 部署阶段）

| 项 | 原因 / 计划 |
|---|---|
| iPhone / Android 真机 T01 耗时与内存（大图、彩色追踪） | 手机到位后统一验证；必要时按实测调整参数/上限 |
| T02 移动端 15 MB 上限与内存峰值 | 同上 |
| T04 触摸取色、放大镜遮挡、滚动/长按冲突 | 同上 |
| D13 真机剪贴板阈值（256 KB–1 MB 移动端） | 同上；PC 5 MB 已通过，桌面阈值已上调为 5 MB |
| 真实 Safari WebP 编码、下载、文件选择、`OffscreenCanvas` | Playwright WebKit 不可靠，需真机 Safari |
| T10 二维码扫码（PNG/SVG 可被 iOS/Android 扫描） | 需手机相机/扫码工具 |
| T01 40 MP 像素上限拒绝逻辑 | 实现时补测；PC 可先用合成大图验证 |
| Cloudflare Pages 路由、`_headers`、WASM MIME、CSP | 需实际部署后验证（M0/M8）；注：D7 已调整（v1.2），中间件已移除、pages.dev 允许索引 |
| 广告 / CMP / 含广告性能 | D6 已暂缓，不在 MVP |

## 5. POC 结论与后续建议

1. **T01 引擎选型定稿建议**：黑白 = **Potrace（GPLv2）**，彩色 = **VTracer（MIT）**；两者 PC 端实测性能与画质均满足需求目标。因选 Potrace，按 D1 与 8.5 第 5 条执行 GPLv2 合规（整站/相关代码 GPLv2 开源、LICENSE、源码链接、第三方许可清单）。
2. **T01 彩色实现走 `convertPixels`**：规避 OffscreenCanvas 依赖（Playwright WebKit 已暴露问题），且速度更快。
3. **T03 / T05 / T09 / T02 / D13 的 PC 侧可行性均已确认**；SVGO 包体 190.8 KB gzip 仅 T05 按需加载。
4. **所有移动端/部署项已列明**，不阻塞 M0/M1 开发；待全部功能完成后统一用现有 iPhone / Android 真机验证。
5. 下一步建议：确认引擎选型后，按里程碑开始 M0 站点骨架与共享模块，再进入 T01 实现。
