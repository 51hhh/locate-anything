# LocateAnything

> AI 驱动的视觉定位和目标检测客户端，配备智能标注审核功能

<div align="center">

![LocateAnything Banner](assets/banner.png)

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Version](https://img.shields.io/badge/version-0.1.0-green.svg)
![React](https://img.shields.io/badge/react-19.2.0-61dafb.svg)
![TypeScript](https://img.shields.io/badge/typescript-5.9.3-blue.svg)

[English](README.md) | 简体中文

[功能特性](#功能特性) • [快速开始](#快速开始) • [文档](#文档) • [截图展示](#截图展示)

</div>

---

## 🎯 什么是 LocateAnything？

LocateAnything 是一个专业的 AI 视觉定位、目标检测和 OCR 任务 Web 客户端。它提供直观的界面用于运行推理、管理批量处理，以及通过智能标注工作流审核预测结果。

### 核心亮点

- 🎨 **现代化 UI** - 基于 React 19 和 Cloudflare Kumo 构建的清晰响应式界面
- 🌍 **双语支持** - 完整的中英文本地化（98% 覆盖率）
- 🔍 **视觉定位** - 通过自然语言描述检测目标对象
- 📊 **智能审核** - AI 辅助的标注审核与冲突解决
- ⚡ **批量处理** - 队列管理处理数百张图片
- 🎯 **多任务支持** - 检测、定位、OCR、GUI 和指向任务
- 📁 **项目管理** - 保存/加载完整项目状态
- 🖼️ **全屏对比** - 同步的双窗格查看器，支持缩放和平移

---

## ✨ 功能特性

### 🔥 核心能力

#### 视觉定位与检测
- **自然语言查询** - "找到停车场里的所有红色汽车"
- **多种任务类型** - 检测、定位、OCR、GUI 元素检测、点定位
- **灵活输出** - 边界框或点坐标
- **实时推理** - 连接到 GPU 加速的后端

#### 智能标注审核
- **并排对比** - 手动标注与模型预测对比
- **冲突解决** - 基于 IoU 阈值的智能匹配
- **批量决策** - 批量接受/拒绝预测
- **质量指标** - 精确率、召回率、F1、混淆矩阵
- **决策历史** - 完整的撤销/重做与审计跟踪

#### 批量处理
- **队列管理** - 高效处理数百张图片
- **两阶段推理** - 快速预览后高质量重试
- **进度跟踪** - 每张图片的实时状态
- **导出选项** - JSONL、COCO JSON、类别摘要

#### 项目管理
- **状态持久化** - 保存/加载完整项目状态
- **图片绑定** - 通过 File System Access API 链接图片
- **导入/导出** - 支持 COCO JSON、YOLO、Pascal VOC 格式
- **评估报告** - 全面的准确率指标

### 🎨 用户体验

#### 全屏对比
- **同步查看器** - 缩放和平移在两个窗格间同步
- **叠加渲染** - 在原始图片上显示半透明边界框
- **键盘快捷键** - `±/0` 缩放，方向键平移，`ESC` 退出
- **性能优化** - 流畅的 60fps 交互

#### 双语界面
- **完整翻译** - 所有 UI 元素的中英文版本
- **智能检测** - 自动检测浏览器语言
- **即时切换** - 无需重新加载即可切换语言
- **持久化偏好** - 记住用户选择

#### 无障碍访问
- **键盘导航** - 所有操作的完整键盘支持
- **屏幕阅读器** - ARIA 标签和实时区域
- **高对比度** - 清晰的视觉层次
- **响应式设计** - 适配桌面和平板

---

## 🚀 快速开始

### 前置要求

- Node.js 18+ 和 npm/yarn/pnpm
- Python 3.10+（用于推理服务器）
- 支持 CUDA 的 GPU（用于模型推理）

### 安装

#### 1. 克隆仓库

```bash
git clone https://github.com/yourusername/locate-anything.git
cd locate-anything
```

#### 2. 设置客户端

```bash
cd client
npm install
npm run dev
```

客户端将在 `http://localhost:5173` 启动

#### 3. 设置推理服务器

```bash
cd locate-anything-inference
pip install -r requirements.txt
python server/api_server.py --port 8000
```

服务器将在 `http://localhost:8000` 启动

#### 4. 连接

1. 在浏览器中打开客户端
2. 输入服务器 URL：`http://localhost:8000`
3. 点击 **连接**
4. 等待 "已连接" 状态

### 第一次推理

1. 点击 **选择图片** 并选择一张图片
2. 选择任务类型（例如 **检测**）
3. 输入类别：`人, 车, 狗`
4. 点击 **运行**
5. 查看带有边界框的结果

---

## 📖 文档

### 用户指南

- [快速开始指南](docs/review-quick-start.md) - 5 分钟上手
- [键盘快捷键](docs/keyboard-shortcuts-card.txt) - 所有快捷键
- [全屏查看器](docs/fullscreen-sync-viewer.md) - 对比标注
- [国际化指南](docs/i18n-internationalization.md) - 语言切换

### 开发者指南

- [API 规范](docs/api-spec.md) - 后端 API 参考
- [代码审查](docs/code-review-synced-viewer.md) - 实现细节
- [图片持久化](docs/image-persistence-guide.md) - File System Access API

### 架构

- [Review UI 实现](docs/review-ui-implementation.md) - 组件设计
- [Review 优化](docs/review-optimization-report.md) - 性能调优

---

## 🏗️ 架构

### 系统概览

```
┌─────────────────┐         ┌──────────────────┐
│   Web 客户端    │ ◄─────► │   推理服务器     │
│   (React 19)    │  HTTP   │   (Python 3.10)  │
└─────────────────┘         └──────────────────┘
        │                            │
        │                            │
        ▼                            ▼
┌─────────────────┐         ┌──────────────────┐
│  本地存储       │         │   GPU/CUDA       │
│  (项目)         │         │   (模型)         │
└─────────────────┘         └──────────────────┘
```

### 客户端架构

```
client/
├── src/
│   ├── App.tsx                 # 主应用
│   ├── ReviewPage.tsx          # 标注审核
│   ├── SyncedImageViewer.tsx   # 全屏对比
│   ├── i18n.tsx                # 国际化
│   ├── LanguageSwitcher.tsx    # 语言切换
│   ├── api.ts                  # 后端客户端
│   ├── batch.ts                # 队列管理
│   ├── types.ts                # TypeScript 类型
│   ├── locales/
│   │   ├── en.json             # 英文翻译
│   │   └── zh.json             # 中文翻译
│   └── styles.css              # 全局样式
└── docs/                       # 文档
```

### 技术栈

**前端**
- React 19.2 - UI 框架
- TypeScript 5.9 - 类型安全
- Vite 7.2 - 构建工具
- Cloudflare Kumo 2.5 - 设计系统
- Lucide React - 图标

**后端**
- Python 3.10+
- FastAPI - Web 框架
- PyTorch - 模型推理
- CUDA - GPU 加速

**状态管理**
- React Context API - 全局状态
- localStorage - 持久化
- File System Access API - 图片绑定

---

## 🎨 截图展示

### 审核与评估工作流
![Review 页面](assets/screenshots/review-page.png)
*智能标注审核，包含指标、IoU 匹配和并排对比*

### 推理与检测
![Inference 页面](assets/screenshots/inference-page.png)
*实时目标检测，支持自然语言查询和视觉定位*

---

## 🌍 国际化

LocateAnything 支持完整的双语操作：

- **98% 翻译覆盖率** - 所有用户界面元素
- **280+ 翻译键** - 全面的语言支持
- **智能检测** - 自动检测浏览器语言
- **即时切换** - 在中英文之间切换
- **持久化偏好** - 在 localStorage 中记住用户选择

支持的语言：
- 🇺🇸 English（英文）
- 🇨🇳 简体中文

---

## ⌨️ 键盘快捷键

### 全局
- `Ctrl+S` / `Cmd+S` - 保存项目
- `Ctrl+O` / `Cmd+O` - 加载项目
- `Ctrl+E` / `Cmd+E` - 导出最终结果

### 推理
- `Ctrl+Enter` - 运行推理
- `Ctrl+L` - 选择图片

### 队列
- `空格` - 开始/暂停批次
- `Escape` - 停止批次
- `↑/↓` - 导航项目

### 审核
- `←/→` - 上一个/下一个项目
- `A` - 接受模型预测
- `R` - 拒绝预测
- `K` - 保留手动标注
- `F` - 切换全屏对比
- `Ctrl+Z` - 撤销决策

### 全屏查看器
- `+/-` - 放大/缩小
- `0` - 重置缩放
- `↑↓←→` - 平移图片
- `Escape` - 退出全屏

---

## 🔧 配置

### 客户端配置

编辑 `client/.env`：

```env
VITE_API_BASE_URL=http://localhost:8000
VITE_DEFAULT_SERVER=http://localhost:8000
```

### 服务器配置

编辑 `locate-anything-inference/config.yaml`：

```yaml
model:
  name: "GroundingDINO"
  checkpoint: "path/to/model.pth"
  device: "cuda"

server:
  host: "0.0.0.0"
  port: 8000
  max_queue_size: 100

inference:
  max_pixels: 1024000
  max_side: 1024
  batch_size: 1
```

---

## 🤝 贡献

欢迎贡献！请随时提交 Pull Request。

### 开发设置

```bash
# 安装依赖
cd client && npm install

# 启动开发服务器
npm run dev

# 运行类型检查
npm run typecheck

# 生产构建
npm run build
```

### 代码风格

- 所有新代码使用 TypeScript
- 遵循现有的命名约定
- 为公共 API 添加 JSDoc 注释
- 确保新 UI 字符串的 i18n 覆盖

更多详情请参阅 [贡献指南](CONTRIBUTING.md)。

---

## 📄 许可证

MIT License - 详见 [LICENSE](LICENSE)

---

## 🙏 致谢

- **模型后端** - 基于 GroundingDINO 和相关视觉语言模型
- **设计系统** - [Cloudflare Kumo](https://github.com/cloudflare/kumo)
- **图标** - [Lucide React](https://lucide.dev/)
- **i18n 实现** - 使用 React Context API 构建

---

## 📬 联系方式

- **问题反馈** - [GitHub Issues](https://github.com/yourusername/locate-anything/issues)
- **讨论交流** - [GitHub Discussions](https://github.com/yourusername/locate-anything/discussions)

---

<div align="center">

**[⬆ 回到顶部](#locateanything)**

用 ❤️ 制作 by LocateAnything 团队

</div>
