<p align="center">
  <img src="extension/icons/icon128.png" width="92" height="92" alt="Chat &amp; Intelligent UI Exporter Logo">
</p>

<h1 align="center">Chat &amp; Intelligent UI Exporter for ChatGPT</h1>

<p align="center">
  将 ChatGPT 对话与可交互的 <b>Intelligent UI（智能 UI 卡片）</b> 完整保存到本地：<br>
  支持 <b>Obsidian 实时增量同步</b>、<b>多级目录树与拖拽迁移</b>、<b>零 iframe 轻量交互卡片</b>，以及 Markdown / ZIP / HTML / PDF 导出。
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbokezzz%2Fchat-intelligent-ui-exporter%2Fmain%2Fextension%2Fmanifest.json&query=%24.version&label=version&color=6f8f7f">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome%20%2F%20Edge-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white">
  <img alt="10 languages" src="https://img.shields.io/badge/UI-10%20languages-8a7f72">
  <img alt="Local First" src="https://img.shields.io/badge/data-100%25%20local-3f8f5f">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="#核心特性">核心特性</a> ·
  <a href="#快速安装">快速安装</a> ·
  <a href="#obsidian-实时同步与伴生插件">Obsidian 同步与伴生插件</a> ·
  <a href="#本地归档数据结构">本地归档数据结构</a> ·
  <a href="#导出格式">导出格式</a> ·
  <a href="#隐私与权限">隐私与权限</a> ·
  <a href="#开发与测试">开发与测试</a>
</p>

---

## 项目简介

本项目基于开源扩展 [`letheli710/chat-intelligent-ui-exporter`](https://github.com/letheli710/chat-intelligent-ui-exporter) 二次开发。在完整保留原有 Markdown、ZIP、交互式 HTML 与 PDF 导出的基础上，重点围绕 **Obsidian 知识库工作流** 进行了深度改造：

- **自动归档，不用手动导出**：对话结束、重新生成或追问更新后，后台静默增量同步到 Obsidian 的 `ChatGPT-Raw/` 目录，同一对话原地更新、不产生重复文件。
- **智能 UI 在 Obsidian 中原生可交互**：内置轻量伴生插件 [`pure-capsule-companion`](obsidian-plugin/README.md)，通过共享 Shadow DOM 引擎渲染紧凑的 `chatgpt-card` JSON 块，彻底告别内嵌大体积运行时与 `iframe` 滚动白屏。
- **可视化目录管理**：在 ChatGPT 页面内直接打开设置浮窗，按多级目录树查看全部已同步对话，支持**拖拽迁移目录**、搜索、一键扫描与二次确认删除。
- **面向 AI Agent 友好**：每条归档自带标准化 `metadata.json`（含 `conversation_id`、`sync_version`、`content_hash`、`category` 等字段），外部 Agent 可直接增量读取并整理为正式学习笔记。
- **纯本地运行**：没有后端服务器、不上传数据、不保存 ChatGPT 凭据，所有操作均在本地浏览器与本地文件系统之间完成。

```mermaid
flowchart LR
    A["ChatGPT 页面<br/>对话 / 追问 / 智能 UI"] -->|"实时监听 + 哈希去重"| B["浏览器扩展<br/>(Chrome / Edge MV3)"]
    B -->|"静默增量写入 / 拖拽迁移"| C[("Obsidian Vault<br/>ChatGPT-Raw/&lt;分类&gt;/&lt;对话&gt;/")]
    C --> D["伴生插件 pure-capsule-companion<br/>零 iframe 秒开交互卡片"]
    C --> E["外部 AI Agent<br/>按 metadata.json 增量整理笔记"]
```

---

## 核心特性

### 1. Obsidian 实时增量同步
- **三种同步模式**：支持 `关`、`按对话`（仅同步勾选开启的对话）与 `全部`（自动同步所有打开的对话）。
- **增量去重与原地更新**：通过 64 位 FNV-1a 内容哈希比对，内容未变直接跳过；继续追问或重新生成回答后原地覆盖更新 `conversation.md` 与附件，`sync_version` 自动递增。
- **右下角悬浮同步条**：输入框旁常驻圆角按钮组，集成 **「立即同步」**、**状态指示灯**（点击一键开关当前对话自动同步）与 **快捷目录切换菜单**。
- **异常容错**：内置单对话串行合并队列、指数退避重试，以及文件权限失效后的持久化待同步队列。

### 2. 多级分类目录树与拖拽迁移
- **「对话目录」集中管理页**：点击扩展图标或侧边栏齿轮打开居中双栏设置浮窗，切到 **「对话目录」** 即可按多级目录树浏览全部已归档对话。
- **拖拽更换目录**：按住对话卡片左侧手柄直接拖到任意分类目录上（悬停在折叠目录上会自动展开），松手后后台静默把 Obsidian 磁盘上的整个对话文件夹与附件迁移到位，同时保留右侧下拉框切换方式。
- **双向同步磁盘目录**：新建分类立即在 Obsidian 磁盘创建真实文件夹；点 **「扫描目录」** 仅扫描 `ChatGPT-Raw` 下的多级子目录并自动清理已删除的旧记录。
- **安全删除**：每条对话与分类目录均支持内联二次点击确认删除（先变红提示「确认删除」，再点一次才执行，防误触且不依赖原生弹窗）。

### 3. 零 `iframe` 轻量智能 UI 卡片与伴生插件
- **紧凑 `chatgpt-card` 模式（默认）**：不再向每张卡片内嵌 ~230 KB 运行时代码，而是输出 ~3 KB 的紧凑 JSON 块，由伴生插件在内存中只加载一次 `dil-render.js` 并在 `< 2 ms` 内直出 Shadow DOM 交互界面，深浅色主题自动同步、滚动零闪白。
- **兼容 Prism `viz raw` 模式**：可在设置页自由切换卡片输出格式，同时支持一键安装伴生插件到 Obsidian Vault。
- **伴生插件附加能力**：详见 [obsidian-plugin/README.md](obsidian-plugin/README.md)，包含 ChatGPT 气泡阅读视图、课本配图并排缩放灯箱、大纲提问导航与可选的文件树引导线。

### 4. 多格式手动导出与 10 种界面语言
- 完整保留 **纯 Markdown**、**Markdown 资产包 (`.zip`)**、**可交互独立 HTML**、**PDF 打印** 与 **手动保存到 Obsidian**，支持按消息勾选部分导出，兼容普通对话（`/c/...`）与分享链接（`/share/...`）。
- 内置简体中文、繁體中文、English、日本語、한국어、Español、Português、Français、Deutsch、Русский 共 10 种语言，设置页自带完整「使用指南」。

---

## 快速安装

> 适用于 Chrome、Edge、Brave 等支持 Manifest V3 的 Chromium 浏览器。

1. 下载本仓库代码：点击 [**Code → Download ZIP**](https://github.com/bokezzz/chat-intelligent-ui-exporter/archive/refs/heads/main.zip) 并解压，或执行：
   ```bash
   git clone https://github.com/bokezzz/chat-intelligent-ui-exporter.git
   ```
2. 打开浏览器扩展管理页：`chrome://extensions/`（Edge 为 `edge://extensions/`），开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择仓库内的 **`extension`** 文件夹。
4. 打开 [chatgpt.com](https://chatgpt.com) 任意对话，输入框右侧即出现悬浮按钮组，点击扩展图标可直接呼出居中设置浮窗。

---

## Obsidian 实时同步与伴生插件

1. **选择 Vault 文件夹**：在扩展设置 → **Obsidian** → **笔记文件夹** 中点击 **更改…**，选择你的 Obsidian Vault 根目录并授予读写权限（建议在浏览器提示中选择「每次访问时都允许」）。
2. **配置同步子目录**：默认写入 `ChatGPT-Raw`（可自定义），可在下方「分类子目录管理」中新建多级子目录（如 `课程笔记`、`项目资料/架构`）或点击 **扫描目录** 导入已有子目录。
3. **一键安装伴生插件（推荐）**：在设置 → **Obsidian** 中点击 **安装到 Vault…**，扩展会自动将 `pure-capsule-companion` 插件写入 `.obsidian/plugins/pure-capsule-companion/` 并注册到 `community-plugins.json`，重启或重载 Obsidian 即可生效。
4. **开启同步**：将「自动同步模式」设为 **按对话** 或 **全部**；之后在 ChatGPT 中聊天即可自动同步，也可随时点击右下角 **立即同步** 手动触发。

---

## 本地归档数据结构

同步到 Obsidian Vault 后的目录结构规范统一，既适合直接阅读，也方便外部脚本或 AI Agent 增量处理：

```text
<Obsidian Vault>/
└── ChatGPT-Raw/
    ├── <一级分类>/[<二级分类>/...]
    │   └── <对话标题> - <日期> (<conversation_id前8位>)/
    │       ├── conversation.md     # 完整 Markdown 正文与 chatgpt-card 交互块
    │       ├── metadata.json       # 标准化元数据（去重、增量版本与溯源）
    │       ├── assets/             # 原图、卡片截图、地图与缩略图
    │       ├── ui/                 # 智能 UI 原始数据（开启时保存）
    │       └── files/              # 代码解释器生成文件与用户上传附件
    └── <未分类对话文件夹>/
```

`metadata.json` 核心字段示例：

```json
{
  "schema_version": 1,
  "conversation_id": "12345678-abcd-4ef0-9012-34567890abcd",
  "title": "示例对话标题",
  "source_url": "https://chatgpt.com/c/12345678-abcd-4ef0-9012-34567890abcd",
  "category": "示例分类/子目录",
  "relative_path": "ChatGPT-Raw/示例分类/子目录/示例对话标题 - 2026-01-01 (12345678)/conversation.md",
  "created_at": "2026-01-01T08:00:00.000Z",
  "updated_at": "2026-01-01T08:30:00.000Z",
  "synced_at": "2026-01-01T08:30:05.000Z",
  "sync_version": 2,
  "content_hash": "a1b2c3d4e5f60708",
  "message_count": 6,
  "assets_count": 2,
  "exporter_version": "1.3.6",
  "folder_name": "示例对话标题 - 2026-01-01 (12345678)"
}
```

---

## 导出格式

| 格式 | 产物 | 适用场景 |
| --- | --- | --- |
| **Obsidian 实时同步 / 保存** | Vault 内的目录与 `.md` | 长期知识库归档、原位交互卡片渲染、AI Agent 二次整理 |
| **Markdown 纯文本** | `.md` | 快速复制与轻量笔记，保留表格、公式、代码块与来源链接 |
| **Markdown 完整包** | `.zip` | 打包保存正文、原始图片、卡片截图与代码解释器附件 |
| **HTML 网页** | `.html` 或 `.html.zip` | 离线阅读与分享，还原 ChatGPT 排版且交互卡片可直接操作 |
| **PDF（打印）** | 浏览器打印导出 | 纸质打印或作业提交，A4 排版且正文文字可选中检索 |

更多格式细节见 [docs/export-formats.md](docs/export-formats.md) 与 [docs/html-filter.md](docs/html-filter.md)。

---

## 隐私与权限

本扩展**不会**将任何对话内容发送到第三方服务器，完整声明见 [PRIVACY.md](PRIVACY.md)。

| 权限 | 用途 |
| --- | --- |
| `chatgpt.com` / `chat.openai.com` | 在对话页展示悬浮按钮与设置面板，并使用当前已登录会话读取对话数据 |
| `images.openai.com` | 跨域下载搜索结果中的图片（不附带 Cookie） |
| `scripting` | 扩展安装或更新后向已打开的 ChatGPT 标签页注入脚本 |
| `downloads` | 保存手动导出的 `.md` / `.zip` / `.html` 文件 |
| `storage` | 仅在本地保存设置项、分类目录与同步状态索引 |

---

## 开发与测试

```bash
# 安装测试依赖
npm install

# 运行核心自动化回归测试（自动同步、版本号一致性、10语言完整度、Obsidian 传输与设置面板）
node --test --test-force-exit tests/auto-sync.test.cjs tests/version.test.cjs tests/i18n.test.cjs tests/obsidian-send.test.cjs tests/panel-redesign.test.cjs
```

- 开发指南与打包脚本见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。
- 伴生 Obsidian 插件源码与主题见 [obsidian-plugin/](obsidian-plugin/README.md)。

---

## 致谢与协议

- 上游原项目：[`letheli710/chat-intelligent-ui-exporter`](https://github.com/letheli710/chat-intelligent-ui-exporter)
- 第三方开源组件：[marked](https://github.com/markedjs/marked)、[JSZip](https://stuk.github.io/jszip/)、[Lucide](https://lucide.dev)，详见 [extension/THIRD_PARTY_NOTICES.md](extension/THIRD_PARTY_NOTICES.md) 与 [extension/licenses/](extension/licenses)。
- 开源协议：[MIT License](LICENSE)。本项目与 OpenAI 无关，未获 OpenAI 官方认可或赞助。
