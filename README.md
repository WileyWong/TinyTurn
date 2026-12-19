# TinyTurnTools

面向海外英文用户的轻量浏览器端在线工具站。全部处理在用户浏览器本地完成，文件不上传服务器；纯静态站点，无构建步骤，部署到 Cloudflare Pages。

**目录分离**：网站代码全部在 `site/` 目录（Cloudflare Pages 的 Output directory 填 `site`）；仓库根目录下的 `docs/`、`poc/` 仅用于文档与 POC/自动化测试，**不参与部署**。

- 需求文档：[`docs/requirements/在线工具站-需求文档.md`](docs/requirements/在线工具站-需求文档.md)（v1.3）
- PC 阶段 POC 报告：[`docs/poc/POC报告-PC阶段.md`](docs/poc/POC报告-PC阶段.md)

## 已实现功能（10 个工具 + 站点框架）

| 工具 | 路径 | 说明 |
|---|---|---|
| Image to SVG | `/tools/image-to-svg/` | 黑白用 Potrace（GPLv2），彩色用 VTracer（MIT，`convertPixels` 路径）；预设、实时预览、400% 缩放、导出 PNG 1x/2x/4x（受 4096px / 16MP 限制） |
| File ↔ Base64 | `/tools/file-base64/` | 任意文件 ↔ Base64/Data URL；桌面 30 MB / 移动 15 MB；Worker 分块、进度与取消、截断预览、安全下载 |
| Image Compressor | `/tools/image-compressor/` | 批量 PNG/JPG/WebP 压缩与格式转换、尺寸限制、JPEG 背景色、WebP 编码能力探测、ZIP 打包下载（JSZip 按需加载） |
| Image Color Picker | `/tools/image-color-picker/` | 悬停/拖动取色、8 倍放大镜、HEX/RGB/HSL/Alpha、色板复制、自动提取 6 色、导出 JSON/CSS/Tailwind、移动端固定放大镜 |
| SVG Optimizer | `/tools/svg-optimizer/` | SVGO 4.1.0 在 Worker 中优化，精度 0–4、高级选项、前后对比预览 |
| Text Codec | `/tools/text-codec/` | UTF-8 安全 Base64、URL（encodeURI/encodeURIComponent）、HTML 实体 |
| JSON Formatter | `/tools/json-formatter/` | 自研严格 RFC 8259 解析/序列化：保留大整数原始写法与重复键；行列错误定位 + 编辑器高亮；格式化/压缩/校验/键排序/转义；输出语法高亮、对象/数组折叠展开、Expand/Collapse all、全屏 Maximize |
| Timestamp Converter | `/tools/timestamp/` | 10/13 位自动识别、秒/毫秒 ↔ 日期、任意时区、UTC/ISO 8601/RFC 2822、DST 提示 |
| Regex Tester | `/tools/regex-tester/` | Worker 匹配 + 1 秒超时终止、零宽守卫、1000 匹配上限、捕获组/命名组、flags、速查表 |
| QR Code Generator | `/tools/qr-code/` | 纯前端生成，PNG（256–2048）与纯矢量 SVG，可选 Logo（强制 H 纠错、≤20% 面积、留白）、对比度/反色警告 |

共享功能：静态导航/页脚（`site/assets/js/nav.js`）、拖拽上传（整页可投放+提示）、复制降级（PC 5 MB / 移动 256 KB，D13 桌面按 POC 实测上调，移动待真机校准）、下载、Toast、输出截断（>200 KB 只显示首 50 KB 预览）、可访问性标签与键盘操作。

其他文件（均在 `site/` 内）：`about.html`、`privacy.html`、`terms.html`、`contact.html`、`404.html`、`robots.txt`、`sitemap.xml`、`_headers`；仓库根目录保留 `LICENSE`（GPLv2）、`THIRD_PARTY_LICENSES.md`。按 D7 v1.2，不再使用 `functions/_middleware.js`，当前 `*.pages.dev` 允许被搜索引擎索引。

## 本地预览

```bash
# 方式一：进入 site 目录启动
cd site
python -m http.server 8080
# 打开 http://localhost:8080/

# 方式二：在仓库根目录指定 site 目录
npx http-server site -p 8080 -c-1
```

（任意静态服务器均可；目录 URL 需要返回对应 `index.html`。）

## 自动化验证（PC）

`poc/` 下保留了 POC 与站点自动化测试（使用 Playwright Chromium + 控制器）：

```bash
cd poc
npm install          # 如首次使用（依赖已写入 package.json）
node test_all.mjs    # 63 项：页面加载、10 个工具核心流程、CSP 下无报错（应用了 _headers 同款 CSP）
node test_edges.mjs  # 34 项：JSON / Base64 / 时间戳 DST / 正则 / QR 等边界用例
node test_quality.mjs # SEO 元素唯一性、≥300 词正文、JSON-LD 合法性、内部链接、移动端无横向溢出、截图
```

截图输出在 `poc/results/screens/`。

## 部署到 Cloudflare（已上线）

**当前部署地址：https://tinyturn.wwlbz.workers.dev**（Cloudflare 关联 GitHub 仓库，输出目录 `site`）。

1. 推送仓库到 GitHub（已关联 `https://github.com/WileyWong/TinyTurn.git`）。
2. Cloudflare 关联仓库：Build command 留空，**输出目录填 `site`**（这样只会部署 `site/`，`docs/` 与 `poc/` 不会上传）。
3. 部署后验证（上线前必做）：
   - `/tools/xxx/` 返回 200；`_headers` 生效；`.wasm` MIME 为 `application/wasm`；
   - 确认响应头**没有**全局 `X-Robots-Tag: noindex`；若后续换自定义域名，同步更新 `site/robots.txt`、`site/sitemap.xml` 与各页绝对 `canonical`；
   - CSP 下 10 个工具均可正常运行（本地测试已用同款 CSP 通过）；
   - 用真实 iPhone / Android 手机走一遍验收（见下）。
4. Google 收录：
   - 在 Google Search Console 选择 HTML 文件验证（把 `googleXXXXXXXX.html` 放到 `site/` 根目录）或 meta 标签验证（把 Google 给出的 `<meta name="google-site-verification" ...>` 发给我加到 `site/index.html`）；
   - 部署后在 GSC 提交 `https://tinyturn.wwlbz.workers.dev/sitemap.xml` 并对首页发起「请求编入索引」；
   - `robots.txt` 已指向 `https://tinyturn.wwlbz.workers.dev/sitemap.xml`，各页面 canonical 已改为绝对地址。

### 上线前需要你填写的配置

`site/assets/js/config.js`：

```js
export const SOURCE_URL = '';      // 公开源码仓库地址（GPLv2 合规要求，填后页脚/About/Contact 显示）
export const CONTACT_EMAIL = '';   // 公开联系邮箱（contact.html 使用；不填也可继续提供仓库 Issue 链接）
```

其余可选：Cloudflare Web Analytics 已接入（token 写入各页面埋点脚本，`site/_headers` CSP 已放行 `static.cloudflareinsights.com` 与 `cloudflareinsights.com`）。

### 资源更新与缓存约定（D4）

- 无构建：自写 JS/CSS 通过页面中的 `?v=N` 引用（当前为 `?v=1`），修改后请递增版本号；
- 第三方库放在带版本号的目录（`vendor/<name>-<version>/`）；升级时新建目录并更新引用，避免旧缓存混用；
- `_headers` 中 HTML 为 `no-cache`，静态资源为长缓存 immutable。

### 许可合规（GPLv2）

因黑白追踪使用 Potrace（GPLv2），本项目以 **GPLv2** 发布（根目录 `LICENSE`）。上线前请设置 `SOURCE_URL` 指向公开源码仓库，并在仓库根保留 `THIRD_PARTY_LICENSES.md` 与 `site/tools/*/vendor/*/LICENSE*` 文件；避免引入 Apache-2.0 等与 GPLv2 不兼容的依赖。

## 延后验证项（非阻塞）

- **移动端真机验证**：现有较新款 iPhone / Android + 真机实测 T01/T02 耗时与内存、T04 触摸取色与固定放大镜、T03 Safari WebP 隐藏与下载行为、D13 剪贴板阈值校准、T10 二维码实际扫码；Xcode Simulator 补充不同 iOS 16.4+ 版本。
- **Cloudflare Pages 部署后验证**：目录路由、`_headers`、WASM MIME、无全局 noindex、sitemap/robots 域名与实际上线地址一致。
- **变现**：MVP 不接广告（D6），待使用观察后再评估 CMP / 广告位 / 含广告性能指标。

## 目录结构

```text
/                        # 仓库根目录（只有 site/ 参与部署）
├─ site/                 # ★ Cloudflare Pages 输出目录
│  ├─ index.html / about.html / contact.html / privacy.html / terms.html / 404.html
│  ├─ robots.txt / sitemap.xml / _headers
│  ├─ assets/{css,js,img,vendor/qrcode-2.0.4}/
│  └─ tools/<tool>/{index.html,tool.css,tool.js,(worker),vendor/<lib-version>/}
├─ docs/{requirements,poc}/   # 需求文档、POC 报告（不部署）
├─ poc/                  # POC 与自动化测试（不部署；node_modules 已 gitignore）
├─ LICENSE / THIRD_PARTY_LICENSES.md / README.md / .gitignore
```
