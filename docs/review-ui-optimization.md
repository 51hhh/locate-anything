# Review UI Optimization Plan

## 目标
优化 Review 页面的交互体验，实现高效的手动标注数据集审核流程。

## 当前功能状态 ✅
- ✅ 支持多格式导入（COCO、YOLO、VOC、X-Any、JSONL）
- ✅ 自动文件名匹配（基于 image_id、路径、basename）
- ✅ 按标准分类（TP/FP/FN/Conflict）
- ✅ IoU 阈值调整和质量策略
- ✅ 基础键盘快捷键（1-4: 决策，n/p: 切换图片）
- ✅ Category mapping 和重命名
- ✅ 决策历史和撤销

## 待优化功能 🎯

### 1. 键盘导航增强
**当前**：
- `1-4`: 选择决策类型
- `n`/`p`: 下一张/上一张图片

**优化为**：
- `↑/↓`: 切换图片（在图片列表中上下导航）
- `←/→`: 快速选择左边（手动标注）或右边（模型标注）
- `Enter`: 确认当前选择
- `Esc`: 取消选择
- `Space`: 快速预览切换
- `1-4`: 保留原有决策快捷键

### 2. 左右分屏对比显示
**当前**：Compare 模式在单图上叠加显示

**优化为**：
```
┌─────────────────────┬─────────────────────┐
│  手动标注 (Ground)  │   模型标注 (Pred)   │
│                     │                     │
│   绿色边框          │    橙色边框         │
│   显示标签          │    显示标签         │
│   显示 IoU          │    显示置信度       │
└─────────────────────┴─────────────────────┘
         ↓ 冲突高亮 ↓
    [ 左边 ] [ 右边 ] [ 两者 ] [ 忽略 ]
```

### 3. 导入体验优化
**增强反馈**：
- 导入进度条
- 实时匹配统计
- 格式自动检测
- 拖拽上传支持
- 批量导入预览

**匹配可视化**：
```
导入摘要
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✓ 成功匹配: 245 / 250 (98%)
⚠ 未匹配: 5 files
  - image_001.jpg (未找到对应推理结果)
  - image_043.jpg (多个候选匹配)
⚠ 格式警告: 12 issues
  - yolo_labels/img1.txt: unknown class id 99
```

### 4. 冲突标注高亮
- FP/FN: 红色虚线边框
- Conflict: 黄色加粗边框 + 感叹号标记
- High IoU TP: 绿色边框
- Low IoU TP: 橙色边框
- 已审核: 半透明 + 勾选标记

### 5. 批量操作增强
- 选择当前图片所有 FP → 批量拒绝
- 选择当前图片所有高 IoU TP → 批量接受
- 按类别批量操作
- 按 IoU 范围批量操作

## 实现优先级

### Phase 1: 键盘导航 (P0)
1. 实现 ↑↓ 切换图片
2. 实现 ←→ 快速选择左右标注
3. 添加快捷键提示面板

### Phase 2: 左右分屏 (P0)
1. 修改 ReviewPreview 布局为双列
2. 独立显示 manual 和 model 标注
3. 高亮显示冲突区域

### Phase 3: UI 优化 (P1)
1. 改进颜色系统（参考 Kumo UI）
2. 优化间距和布局
3. 增强视觉反馈

### Phase 4: 导入优化 (P2)
1. 添加拖拽上传
2. 实时匹配预览
3. 格式自动检测

## 技术方案

### 键盘事件处理
```typescript
// 扩展现有的 handleKeyDown
const handleReviewKeyDown = (event: KeyboardEvent) => {
  if (isTypingTarget(event.target)) return;
  
  switch (event.key) {
    case "ArrowUp":
      selectImageByOffset(-1);
      break;
    case "ArrowDown":
      selectImageByOffset(1);
      break;
    case "ArrowLeft":
      if (selectedMatch?.gt) {
        onDecision(selectedMatch, "keep_manual");
      }
      break;
    case "ArrowRight":
      if (selectedMatch?.pred) {
        onDecision(selectedMatch, "accept_model");
      }
      break;
  }
};
```

### 左右分屏布局
```tsx
<div className="review-split-view">
  <div className="review-pane manual">
    <h3>手动标注 Ground Truth</h3>
    <img src={url} />
    <svg className="overlay manual-overlay">
      {/* 只显示 GT boxes */}
    </svg>
  </div>
  
  <div className="review-pane model">
    <h3>模型预测 Prediction</h3>
    <img src={url} />
    <svg className="overlay model-overlay">
      {/* 只显示 Pred boxes */}
    </svg>
  </div>
</div>
```

### 样式设计
```css
.review-split-view {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.review-pane.manual .overlay rect {
  stroke: #10b981; /* 绿色 */
}

.review-pane.model .overlay rect {
  stroke: #f59e0b; /* 橙色 */
}

.review-box.conflict {
  stroke: #ef4444;
  stroke-width: 6;
  stroke-dasharray: 8 4;
}
```

## 测试计划
1. 键盘导航流畅性测试
2. 大数据集（1000+ 图片）性能测试
3. 不同屏幕尺寸适配测试
4. 多格式导入兼容性测试
