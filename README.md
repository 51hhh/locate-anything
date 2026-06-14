# LocateAnything

> AI-powered visual grounding and object detection client with intelligent annotation review

<div align="center">

![LocateAnything Banner](assets/banner.png)

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Version](https://img.shields.io/badge/version-0.1.0-green.svg)
![React](https://img.shields.io/badge/react-19.2.0-61dafb.svg)
![TypeScript](https://img.shields.io/badge/typescript-5.9.3-blue.svg)

English | [简体中文](README_zh.md)

[Features](#features) • [Quick Start](#quick-start) • [Documentation](#documentation) • [Screenshots](#screenshots)

</div>

---

## 🎯 What is LocateAnything?

LocateAnything is a professional web client for AI-powered visual grounding, object detection, and OCR tasks. It provides an intuitive interface for running inference, managing batch processing, and reviewing predictions with an intelligent annotation workflow.

### Key Highlights

- 🎨 **Modern UI** - Clean, responsive interface built with React 19 and Cloudflare Kumo
- 🌍 **Bilingual Support** - Complete Chinese/English localization (98% coverage)
- 🔍 **Visual Grounding** - Detect objects from natural language descriptions
- 📊 **Smart Review** - AI-assisted annotation review with conflict resolution
- ⚡ **Batch Processing** - Process hundreds of images with queue management
- 🎯 **Multi-Task** - Detection, Grounding, OCR, GUI, and Pointing tasks
- 📁 **Project Management** - Save/load projects with full state preservation
- 🖼️ **Fullscreen Compare** - Synchronized dual-pane viewer with zoom and pan

---

## ✨ Features

### 🔥 Core Capabilities

#### Visual Grounding & Detection
- **Natural Language Queries** - "Find all red cars in the parking lot"
- **Multiple Task Types** - Detection, Grounding, OCR, GUI element detection, Point localization
- **Flexible Output** - Bounding boxes or point coordinates
- **Real-time Inference** - Connect to GPU-accelerated backend

#### Intelligent Annotation Review
- **Side-by-Side Comparison** - Manual annotations vs model predictions
- **Conflict Resolution** - Smart matching with IoU thresholds
- **Batch Decisions** - Accept/reject predictions in bulk
- **Quality Metrics** - Precision, recall, F1, confusion matrix
- **Decision History** - Full undo/redo with audit trail

#### Batch Processing
- **Queue Management** - Process hundreds of images efficiently
- **Two-Stage Inference** - Fast preview then high-quality retry
- **Progress Tracking** - Real-time status for each image
- **Export Options** - JSONL, COCO JSON, category summaries

#### Project Management
- **State Persistence** - Save/load complete project state
- **Image Binding** - Link images via File System Access API
- **Import/Export** - COCO JSON, YOLO, Pascal VOC formats
- **Evaluation Reports** - Comprehensive accuracy metrics

### 🎨 User Experience

#### Fullscreen Comparison
- **Synchronized Viewers** - Zoom and pan linked across both panes
- **Overlay Rendering** - Semi-transparent boxes over original images
- **Keyboard Shortcuts** - `±/0` for zoom, arrow keys for pan, `ESC` to exit
- **Performance Optimized** - Smooth 60fps interactions

#### Bilingual Interface
- **Complete Translation** - All UI elements in English and Chinese
- **Smart Detection** - Auto-detect browser language
- **Instant Switching** - Toggle language without reload
- **Persistent Preference** - Remember user choice

#### Accessibility
- **Keyboard Navigation** - Full keyboard support for all actions
- **Screen Reader** - ARIA labels and live regions
- **High Contrast** - Clear visual hierarchy
- **Responsive Design** - Works on desktop and tablet

---

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ and npm/yarn/pnpm
- Python 3.10+ (for inference server)
- CUDA-capable GPU (for model inference)

### Installation

#### 1. Clone the Repository

```bash
git clone https://github.com/yourusername/locate-anything.git
cd locate-anything
```

#### 2. Set Up Client

```bash
cd client
npm install
npm run dev
```

The client will start at `http://localhost:5173`

#### 3. Set Up Inference Server

```bash
cd locate-anything-inference
pip install -r requirements.txt
python server/api_server.py --port 8000
```

The server will start at `http://localhost:8000`

#### 4. Connect

1. Open the client in your browser
2. Enter server URL: `http://localhost:8000`
3. Click **Connect**
4. Wait for "Connected" status

### First Inference

1. Click **Select image** and choose an image
2. Select task type (e.g., **Detection**)
3. Enter categories: `person, car, dog`
4. Click **Run**
5. View results with bounding boxes

---

## 📖 Documentation

### User Guides

- [Quick Start Guide](docs/review-quick-start.md) - Get started in 5 minutes
- [Keyboard Shortcuts](docs/keyboard-shortcuts-card.txt) - All keyboard shortcuts
- [Fullscreen Viewer](docs/fullscreen-sync-viewer.md) - Compare annotations
- [i18n Guide](docs/i18n-internationalization.md) - Language switching

### Developer Guides

- [API Specification](docs/api-spec.md) - Backend API reference
- [Code Review](docs/code-review-synced-viewer.md) - Implementation details
- [Image Persistence](docs/image-persistence-guide.md) - File System Access API

### Architecture

- [Review UI Implementation](docs/review-ui-implementation.md) - Component design
- [Review Optimization](docs/review-optimization-report.md) - Performance tuning

---

## 🏗️ Architecture

### System Overview

```
┌─────────────────┐         ┌──────────────────┐
│   Web Client    │ ◄─────► │ Inference Server │
│   (React 19)    │  HTTP   │   (Python 3.10)  │
└─────────────────┘         └──────────────────┘
        │                            │
        │                            │
        ▼                            ▼
┌─────────────────┐         ┌──────────────────┐
│  Local Storage  │         │   GPU/CUDA       │
│  (Projects)     │         │   (Model)        │
└─────────────────┘         └──────────────────┘
```

### Client Architecture

```
client/
├── src/
│   ├── App.tsx                 # Main application
│   ├── ReviewPage.tsx          # Annotation review
│   ├── SyncedImageViewer.tsx   # Fullscreen compare
│   ├── i18n.tsx                # Internationalization
│   ├── LanguageSwitcher.tsx    # Language toggle
│   ├── api.ts                  # Backend client
│   ├── batch.ts                # Queue management
│   ├── types.ts                # TypeScript types
│   ├── locales/
│   │   ├── en.json             # English translations
│   │   └── zh.json             # Chinese translations
│   └── styles.css              # Global styles
└── docs/                       # Documentation
```

### Tech Stack

**Frontend**
- React 19.2 - UI framework
- TypeScript 5.9 - Type safety
- Vite 7.2 - Build tool
- Cloudflare Kumo 2.5 - Design system
- Lucide React - Icons

**Backend**
- Python 3.10+
- FastAPI - Web framework
- PyTorch - Model inference
- CUDA - GPU acceleration

**State Management**
- React Context API - Global state
- localStorage - Persistence
- File System Access API - Image binding

---

## 🎨 Screenshots

### Review & Evaluation Workflow
![Review Page](assets/screenshots/review-page.png)
*Intelligent annotation review with metrics, IoU matching, and side-by-side comparison*

### Inference & Detection
![Inference Page](assets/screenshots/inference-page.png)
*Real-time object detection with natural language queries and visual grounding*

---

## 🌍 Internationalization

LocateAnything supports complete bilingual operation:

- **98% Translation Coverage** - All user-facing UI elements
- **280+ Translation Keys** - Comprehensive language support
- **Smart Detection** - Auto-detect browser language
- **Instant Switching** - Toggle between English and Chinese
- **Persistent Preference** - Remember user choice in localStorage

Supported languages:
- 🇺🇸 English
- 🇨🇳 简体中文 (Simplified Chinese)

---

## ⌨️ Keyboard Shortcuts

### Global
- `Ctrl+S` / `Cmd+S` - Save project
- `Ctrl+O` / `Cmd+O` - Load project
- `Ctrl+E` / `Cmd+E` - Export final

### Inference
- `Ctrl+Enter` - Run inference
- `Ctrl+L` - Select image

### Queue
- `Space` - Start/pause batch
- `Escape` - Stop batch
- `↑/↓` - Navigate items

### Review
- `←/→` - Previous/next item
- `A` - Accept model prediction
- `R` - Reject prediction
- `K` - Keep manual annotation
- `F` - Toggle fullscreen compare
- `Ctrl+Z` - Undo decision

### Fullscreen Viewer
- `+/-` - Zoom in/out
- `0` - Reset zoom
- `↑↓←→` - Pan image
- `Escape` - Exit fullscreen

---

## 🔧 Configuration

### Client Configuration

Edit `client/.env`:

```env
VITE_API_BASE_URL=http://localhost:8000
VITE_DEFAULT_SERVER=http://localhost:8000
```

### Server Configuration

Edit `locate-anything-inference/config.yaml`:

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

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

### Development Setup

```bash
# Install dependencies
cd client && npm install

# Start dev server
npm run dev

# Run type checking
npm run typecheck

# Build for production
npm run build
```

### Code Style

- Use TypeScript for all new code
- Follow existing naming conventions
- Add JSDoc comments for public APIs
- Ensure i18n coverage for new UI strings

---

## 📄 License

MIT License - see [LICENSE](LICENSE) for details

---

## 🙏 Acknowledgments

- **Model Backend** - Based on GroundingDINO and related vision-language models
- **Design System** - [Cloudflare Kumo](https://github.com/cloudflare/kumo)
- **Icons** - [Lucide React](https://lucide.dev/)
- **i18n Implementation** - Built with React Context API

---

## 📬 Contact

- **Issues** - [GitHub Issues](https://github.com/yourusername/locate-anything/issues)
- **Discussions** - [GitHub Discussions](https://github.com/yourusername/locate-anything/discussions)

---

<div align="center">

**[⬆ Back to Top](#locateanything)**

Made with ❤️ by the LocateAnything Team

</div>
