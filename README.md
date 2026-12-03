<div align="center">
  <img src="./web/src/assets/logo.png" width="116" alt="my-whale logo" />
  <h1>my-whale</h1>
  <p>本地优先的多端 AI 工作台（Web / iOS PWA · Android · Windows / macOS）</p>
  <p>支持 DeepSeek 官方与 OpenAI / Anthropic 兼容接口，集成对话直出 PPT / Word 右侧分屏工坊、三端缓存、双层记忆、全量加密备份、多引擎语音、桌宠聊天室及 7 款 AI 小游戏。</p>
</div>

---

## 全端获取

- **Web / iOS PWA**：GitHub Pages 官网（`/`）交互演示，`/app/` 在线使用（支持 Safari 添加到主屏幕）。
- **安装包下载**：[GitHub Releases](https://github.com/YangJin-Lei/my-whale/releases)
  - Android：`my-whale-v*-android.apk`
  - Windows：`my-whale-v*-windows-x64-setup.exe` / `.msi`
  - macOS：`my-whale-v*-macos-aarch64.dmg` / `x64.dmg`

---

## 核心特性

### 1. 文档工坊与右侧分屏
- **对话直出 `.pptx` / `.docx` 卡片**：对话直接输出可下载的 PPT 与 Word 文件卡片。
- **右侧分屏工作台**：点击卡片在右侧分屏预览与编辑（支持桌面全屏展开），左侧对话继续。
- **原生 OOXML 引擎**：本地生成标准 `.pptx` / `.docx`，支持 11 种版式（含 `custom` 自由区块）、6 套 PPT 主题、3 套 Word 排版风格、演讲备注、原生表格与页码。
- **AI 改当前页 + 撤销**：右侧底部直接向 AI 提要求重改当前页并支持多步撤销。

### 2. 多模型接口与余额监控
- **配 Key 引导与余额监控**：内置 DeepSeek Key 获取引导、剪贴板粘贴校验与余额/用量直达。
- **自定义接口切换**：支持配置并验证 OpenAI / Anthropic 兼容接口，一键切换全端通用。

### 3. 三端本地缓存、双轨搜索与上下文压缩
- **三端缓存代理**：Node（`cache-server/`）、Android Java 与 Tauri Rust 三端一致代理与 SSRF 过滤，本地不可达自动回退直连。
- **双轨联网检索**：默认官方联网搜索，可开启内置搜索与网页抓取（失败自动回退官方）。
- **分级上下文压缩**：支持轻 / 中 / 重压缩档位与手动触发，静态摘要固定写入系统区以维持 KV 前缀缓存。

### 4. 自定义人设、同会话微调与双层记忆
- **自定义人设与试聊**：创建、编辑、上传头像与开场白，试聊一键保存到对话列表。
- **同会话微调（`my-whale助手`）**：对话中途修改头像、名称与语气并无缝延续上下文。
- **双层记忆与隔离**：全局记忆 + 单会话局部记忆，支持「仅用局部记忆」隔离、无痕会话、「记住这条」与后台自动提炼。

### 5. 全量加密备份与归档互通
- **全量加密备份（`my-whale-backup-YYYY-MM-DD.zip`）**：打包全部会话树、图片与 PDF / DOCX / TXT / ZIP 附件原件、人设、记忆、自定义桌宠及设置；支持 `PBKDF2-HMAC-SHA256`（310,000 次）+ `AES-256-GCM` 加密 API Key，支持原子覆盖或合并恢复。
- **DeepSeek 归档互通**：支持导入与导出 `deepseek_data-*.zip`（ZIP v3）。
- **本地存储与 Keystore**：Android WebView 锁定 `https://localhost`，API Key 经系统硬件 Keystore 加密存储。

### 6. 多引擎语音
- 支持麦克风语音输入与三路回复朗读：
  - 官方 / 默认语音
  - 轻量本地语音（Sherpa-ONNX 按需下载）
  - 科大讯飞 TTS（填入 `APPID` / `APIKey` / `APISecret`，免费日 500 次额度）

### 7. 多桌宠与桌宠聊天室
- **多桌宠同屏**：多只悬浮桌宠并存、自由拖拽与大小调节，支持自定义精灵包上传。
- **桌宠聊天室**：多宠自然互动群聊、支持 `@宠物名` 与独立 API 调试，可一键保存为持久会话继续群聊。

### 8. 7 款 AI 休闲对弈小游戏
- **独立棋牌与街机**：五子棋、中国象棋、斗地主、麻将（SVG 牌面 + 听牌提示）、坦克动荡（随机迷宫 + 避弹寻路 + LLM 指挥）、你画我猜、狼人杀（6 人局）。
- **隔离与省流**：暗牌游戏隔离原始思维链，游戏上下文独立于主对话，支持缓存省流与对局回看。

---

## 界面预览

| 1. 首次启动引导与数据导入 | 2. 全局记忆与提炼设置 | 3. 历史上下文与「记住这条」 |
| :---: | :---: | :---: |
| ![首次启动引导](./resources/png/1.png) | ![记忆设置界面](./resources/png/2.png) | ![导入历史后的对话界面](./resources/png/3.png) |

---

## 目录结构

```text
my-whale/
├── web/                              # Web 前端与 iOS PWA（React 18 + Zustand + Rspack）
│   ├── public/                       # PWA 清单、图标与 Service Worker
│   ├── src/
│   │   ├── app/                      # 根布局与移动端视口适配
│   │   ├── capabilities/             # PDF / DOCX / XLSX / PPTX / EPUB 解析
│   │   ├── components/
│   │   │   ├── office/               # 文档工坊分屏面板与 16:9 画布
│   │   │   ├── markdown/             # Markdown / 公式 / 图表 / 文档产物卡片
│   │   │   └── ...                   # 对话、引导、人设、记忆、备份、设置
│   │   ├── game/                     # 7 款 AI 小游戏与对局引擎
│   │   ├── pet/                      # 多桌宠与桌宠聊天室
│   │   ├── services/
│   │   │   ├── office/               # .docx / .pptx OOXML 编译器与 AI 生成引擎
│   │   │   ├── chat/                 # 会话树、分级压缩与历史归档
│   │   │   ├── speech/               # 多引擎 TTS
│   │   │   └── ...                   # API、全量加密备份、记忆、更新与加密存储
│   │   ├── platform/                 # Capacitor / Tauri 原生桥接
│   │   └── i18n/                     # 中英文文案
│   ├── capacitor.config.ts
│   └── package.json
├── cache-server/                     # Node.js 本地缓存与检索代理
├── desktop/                          # Tauri v2 桌面端与 Rust 本地服务
├── android/                          # Capacitor 8 Android 原生工程
├── site/                             # GitHub Pages 演示官网（/ + /app/）
├── .github/workflows/                # Pages 与多端自动发版工作流
└── resources/png/                    # 界面截图
```

---

## 快速开始

### 环境要求
- Node.js >= 20、pnpm
- Android（可选）：JDK 21 + Android SDK
- 桌面端（可选）：Rust（`rustc` / `cargo`）

### Web 开发、测试与构建

```bash
cd web
pnpm install
pnpm dev
pnpm type
pnpm lint
pnpm test
pnpm build
```

### 本地缓存代理（可选）

```bash
cd cache-server
node server.mjs
```

### 构建 Android APK

```bash
cd web
pnpm build
pnpm exec cap sync android

cd ../android
.\gradlew.bat assembleDebug --no-daemon
```

### 构建与测试 Tauri 桌面端

```bash
cd desktop/src-tauri
cargo test

cd ..
pnpm install
pnpm build
```

---

## 开源协议

MIT License · 衍生自 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT），桌宠素材致谢 `codex-pet-naiwa`（MIT）与 `pet_chiikawa`。
