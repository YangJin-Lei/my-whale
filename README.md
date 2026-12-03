<div align="center">
  <img src="./web/src/assets/logo.png" width="116" alt="my-whale logo" />
  <h1>my-whale</h1>
  <p>基于 <code>deepseek-ai/chat-demo</code> 深度演进的本地优先 AI 全端工作台（Web / iOS PWA · Android · Windows / macOS）</p>
  <p>支持官方 DeepSeek API 与 OpenAI / Anthropic 兼容自定义接口，集成对话直出 PPT / Word 文档工坊（Claude 风格右侧分屏）、三端本地缓存与联网检索、双层记忆与全量加密备份、多引擎语音、多桌宠聊天室及 7 款 AI 小游戏。</p>
</div>

---

> **声明 / Notice**：本项目基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT 协议）进行二次开发，属于**第三方开源客户端，并非 DeepSeek 官方应用**。所有 API Key、对话历史、附件原件、人设、记忆与桌宠配置均仅存储在本地设备（Android 端 Key 采用 Keystore 硬件加密），仅在对话、记忆提炼、自建联网检索或小游戏推演时与用户配置的 API 通信。

---

## 在线体验与全端获取

- **在线官网与交互演示**：GitHub Pages 官网首页（`/`）提供多场景自动与交互演示，点击 **`/app/`** 可直接打开 **Web / iOS PWA**（支持 Safari「添加到主屏幕」）。
- **桌面端 & Android 安装包**：前往 [GitHub Releases](https://github.com/YangJin-Lei/my-whale/releases) 下载：
  - Android：`my-whale-v*-android.apk`（固定正式签名，支持直接覆盖升级保留全部数据；内置应用内更新与 6 重校验）
  - Windows：`my-whale-v*-windows-x64-setup.exe` / `.msi`
  - macOS：`my-whale-v*-macos-aarch64.dmg` / `x64.dmg`

---

## 核心特性（v0.2.4）

### 1. 文档工坊（Office Studio）与 Claude 风格右侧分屏
- **对话直出 `.pptx` / `.docx` 文件卡片**：在主对话直接让 AI 制作 PPT 或生成正式 Word 报告，气泡内自动渲染为带有微缩封面、页数与下载按钮的文件卡片。
- **Claude Artifacts 风格右侧分屏**：点击卡片即可在右侧展开分屏面板查看与精修（支持桌面端全屏展开 / 移动端全屏抽屉），左侧对话流可随时继续交流。
- **零依赖原生 OOXML 引擎**：纯 TypeScript 编译符合 ISO/IEC 29500 标准的 `.pptx` 与 `.docx` 文件（兼容 PowerPoint / WPS / LibreOffice / Word），支持 11 种幻灯片版式（含 `custom` 自由坐标区块）、6 套 PPT 配色主题、3 套 Word 排版风格、演讲备注、原生表格、GFM 列表/代码块与 Word `PAGE / NUMPAGES` 页码。
- **AI 自由修改当前页 + 撤销**：在右侧面板底部直接提要求（如“改成两栏对比 / 换深蓝风格 / 补充数据指标”），AI 仅重写当前页并支持单页多步撤销。

### 2. 官方 & 自定义多厂商 API + 余额监控
- **零门槛配 Key 引导**：内置 DeepSeek 开放平台获取步骤指引、一键跳转官网、剪贴板粘贴与格式校验。
- **自定义接口一键切换**：在 `设置 → 数据管理` 可配置并验证任意 **OpenAI 兼容** 或 **Anthropic 兼容** 第三方 API，随时在官方 DeepSeek 与自定义接口之间无缝切换（所有插件、文档工坊、记忆提炼、小游戏与桌宠统一生效）。
- **实时余额与用量直达**：侧边栏展示赠金/充值余额与官网用量快捷链接。

### 3. 三端本地缓存后端、双轨联网检索与分级上下文压缩
- **三端同步缓存代理**：Node（`cache-server/`）、Android Java（`LocalCacheServer.java`）与 Tauri Rust（`local_cache.rs`）共用统一缓存协议与 SSRF 内网过滤，本地优先命中且不可达时静默回退直连，不卡死对话。
- **双轨联网检索**：默认走 DeepSeek 官方联网搜索，可在 `设置 → 通用设置` 开启**内置搜索与页面抓取**；当内置搜索引擎无结果或受限时自动透传并回退给官方检索。
- **论文分级上下文压缩**：支持轻度 / 中度 / 重度压缩档位与手动触发，静态摘要固定写入系统区不破坏 DeepSeek KV 前缀缓存命中，按需 Evidence 仅拼在当轮提问末尾。

### 4. 自定义人设、同会话微调与双层记忆系统
- **自定义人设与试聊**：支持创建/复制人设、上传头像图片、设置开场白与默认思考/搜索开关；试聊不污染左侧历史列表，满意后一键转正保存。
- **同会话微调助手（`my-whale助手`）**：无需新开对话即可在当前会话中途修改助手头像、名称或语气指令并继续聊天。
- **双层记忆与隔离**：维护全局「关于我」+ 全局记忆条目，以及单对话独立 `localMemories`；支持「仅使用本对话局部记忆」隔离模式、「无痕会话」、「记住这条」、以及对话结束后台静默提炼与手动即时提炼。

### 5. 全量加密备份、官方归档互通与硬件安全
- **全量加密备份（`my-whale-backup-YYYY-MM-DD.zip`）**：完整打包全部历史会话（含分支树、人设快照、压缩记录）、**所有图片及 PDF / DOCX / TXT / ZIP 附件原件二进制**、人设、记忆、自定义桌宠与设置；设密码时使用 `PBKDF2-HMAC-SHA256`（310,000 次）+ `AES-256-GCM` 加密保存 API Key；恢复走 IndexedDB 单事务原子替换或合并去重。
- **DeepSeek 官方 ZIP v3 互通**：支持导入与导出 DeepSeek 网页版标准 `deepseek_data-*.zip` 归档，延续原有对话分支与图片上下文。
- **本地存储与 Key 硬件保护**：Android WebView 永久锁定 `https://localhost` 同源存储并禁止清理；API Key 与讯飞密钥通过 Android Keystore（`AES/GCM/NoPadding`）加密保管。

### 6. 多引擎语音（按需轻量）
- 支持浏览器/系统语音输入（麦克风）与多引擎回复朗读：
  - **官方 / 默认语音**
  - **轻量本地语音（Sherpa-ONNX）**：模型不打包进基础安装包，按需在线下载
  - **科大讯飞 TTS**：提前接入三元组（`APPID` / `APIKey` / `APISecret`）填入即可使用，享官网免费每日 500 次额度

### 7. 多桌宠同屏与桌宠聊天室
- **全端悬浮桌宠**：桌面与移动端均可开启多只桌宠同屏显示、自由拖拽与大小调节；内置多套精美精灵与自选库（奶蛙、Chiikawa、奶龙、ikkun、柯南、小新等），并支持本地上传自定义图片或 `pet.json + spritesheet`。
- **桌宠聊天室**：多只桌宠按自然节奏连贯互动群聊，支持 `@宠物名` 插话、各桌宠独立 API 调试，并可一键**保存会话**转入主对话流中继续与多个桌宠群聊。

### 8. 7 款 AI 休闲对弈小游戏
- **独立 2.5D 棋牌桌与大窗对弈**：内置 **五子棋**、**中国象棋**、**斗地主**（真实扑克牌面、连对理牌、炸弹特效、自动要不起）、**麻将**（34 张 SVG 牌面、听牌与绝张提示）、**坦克动荡**（随机迷宫、自动避弹寻路 + 混合 LLM 战术指挥官）、**你画我猜**（成语出题、手绘/HTML 绘图、官方识图）、**狼人杀**（6 人全明星视角隔离局）。
- **防泄密与省流**：斗地主、麻将、狼人杀、你画我猜等暗牌游戏严格屏蔽原始思维链避免底牌泄露；支持对局记录回看/续玩与决策缓存省流。

---

## 界面预览（初始配置演示）

> 下面 3 张为主配置与记忆导入演示图；完整的多场景实时交互效果可直接在 **GitHub Pages 官网** 观看。

| 1. 首次启动引导与数据迁移 | 2. 记忆、「关于我」与自动提炼 | 3. 历史上下文延续与「记住这条」 |
| :---: | :---: | :---: |
| ![首次启动引导](./resources/png/1.png) | ![记忆设置界面](./resources/png/2.png) | ![导入历史后的对话界面](./resources/png/3.png) |

> **测试覆盖说明**：开发者日常使用 Android 与 Windows 设备，未持有 iPhone / iPad / Mac 设备进行真机实测；iOS PWA 与 macOS 安装包基于标准 Web 规范与 GitHub Actions 自动化构建提供，欢迎苹果设备用户反馈使用体验。

---

## 目录结构

```text
my-whale/
├── web/                              # Web 前端与 iOS PWA 核心（React 18 + Zustand + Rspack）
│   ├── public/                       # PWA 清单、图标与离线 Service Worker
│   ├── src/
│   │   ├── app/                      # 根布局、移动端视口与安全区适配
│   │   ├── capabilities/             # PDF / DOCX / XLSX / PPTX / EPUB 等附件解析
│   │   ├── components/
│   │   │   ├── office/               # 文档工坊右侧分屏面板、16:9 画布与单页样式编辑器
│   │   │   ├── markdown/             # GFM / 代码高亮 / Mermaid / 对话内嵌文档产物卡片
│   │   │   └── ...                   # 对话、引导、人设、记忆、全量备份与设置弹窗
│   │   ├── game/                     # 7 款 AI 对弈小游戏与历史对局引擎
│   │   ├── pet/                      # 多桌宠精灵系统与桌宠聊天室
│   │   ├── services/
│   │   │   ├── office/               # 零依赖 .docx / .pptx OOXML 编译器与 AI 生成/改版引擎
│   │   │   ├── chat/                 # 会话树、KV 前缀保护、分级压缩、历史归档互通
│   │   │   ├── speech/               # 多引擎 TTS（官方 / 按需本地 / 科大讯飞）
│   │   │   └── ...                   # API 客户端、全量加密备份、记忆、更新检测、加密存储
│   │   ├── platform/                 # Capacitor / Tauri 原生能力桥接
│   │   └── i18n/                     # 中英文双语文案
│   ├── capacitor.config.ts           # Capacitor Android 工程配置（锁定 https://localhost）
│   └── package.json
├── cache-server/                     # 独立 Node.js 本地缓存与增强检索/抓取代理服务
├── desktop/                          # Tauri v2 桌面端（Rust 内置 local_cache 与安全更新器）
├── android/                          # Capacitor 8 Android 原生工程与 Java 本地服务/插件
├── site/                             # GitHub Pages 多场景交互式官网演示页（/ + /app/）
├── .github/workflows/                # Pages 部署与 v* Tag 多端签名/打包工作流
└── resources/png/                    # 引导与记忆界面截图
```

---

## 快速开始

### 环境要求
- **Node.js >= 20** & **pnpm**
- **Android（可选）**：JDK 21 + Android SDK
- **桌面端（可选）**：Rust 工具链（`rustc` / `cargo`）+ 平台 WebView（Windows WebView2）

### 1. Web 前端开发、测试与构建

```bash
cd web
pnpm install
pnpm dev       # 本地开发服务器
pnpm type      # TypeScript 类型检查
pnpm lint      # Oxlint 代码规范检查
pnpm test      # Vitest 自动化测试（含 OOXML 往返解析、加密、游戏与安全回归测试）
pnpm build     # 生产构建（输出到 web/dist）
```

### 2. 独立本地缓存后端（桌面浏览器调试可选）

```bash
cd cache-server
node server.mjs
```

### 3. 构建 Android APK

```bash
cd web
pnpm build
pnpm exec cap sync android

cd ../android
# Windows PowerShell（需配置好 JAVA_HOME 与 ANDROID_HOME）
.\gradlew.bat assembleDebug --no-daemon
# 输出：android/app/build/outputs/apk/debug/app-debug.apk
```

> 仓库与 GitHub Actions 启用了正式发布签名保护；正式 Release APK 校验固定 SHA-256 指纹，切勿更换或公开正式 keystore。

### 4. 构建与测试 Tauri v2 桌面端

```bash
cd desktop/src-tauri
cargo test     # 运行 Rust 单元测试（本地缓存代理 / SSRF 拦截 / 安装包 SHA-256 与魔数校验）

cd ..
pnpm install
pnpm build     # Windows 产物位于 desktop/src-tauri/target/release/bundle/
```

### 5. 更新与数据保护提示
- **直接覆盖安装**：Android（同正式签名）、Tauri 桌面端与 PWA 直接覆盖升级时，对话、附件、人设与 API Key 会完整保留；**切勿先卸载再安装**。
- **全量加密迁移**：更换设备或卸载测试版前，请先在 `设置 → 数据管理 → 全量加密备份` 导出 `.zip`（设密码可加密携带 API Key）。
- **应用内自更新**：客户端内置多源更新检测（GitHub Releases + GitHub Pages `version.json` + jsDelivr）及可配置加速镜像，并严格校验 APK 签名指纹与桌面安装包 SHA-256 / 文件头。

---

## 开源协议与致谢

本项目基于 **MIT License** 开源，衍生自 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT License）。桌宠精灵图素材致谢开源项目 `codex-pet-naiwa`（MIT License）与 `pet_chiikawa`。
