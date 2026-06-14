# 全屏缩放优化更新

## ✅ 已完成的优化

### 1. 鼠标位置为中心缩放

**之前**：滚轮缩放以图像中心为基准，导致缩放时图像会"跳动"

**现在**：滚轮缩放以**鼠标指针位置**为中心，缩放时鼠标下的图像内容保持不变

```typescript
// 核心算法
const beforeX = (mouseX - translateX - centerX) / scale;  // 鼠标对应的图像坐标
const newScale = scale * delta;                           // 新的缩放比例
const afterX = beforeX * newScale;                        // 新坐标系下的位置
const newTranslateX = mouseX - afterX - centerX;          // 调整偏移保持鼠标位置不变
```

**使用体验**：
```
鼠标指向某个标注框 → 滚轮放大 → 该框在鼠标下保持不动 ✅
```

### 2. 自动适配初始显示

**之前**：打开全屏时图像可能超出视口或太小

**现在**：自动计算最佳适配缩放，**图像居中显示，留 10% 边距**

```typescript
useEffect(() => {
  const paneWidth = container.width;
  const paneHeight = container.height;
  
  const scaleX = paneWidth / imageWidth;
  const scaleY = paneHeight / imageHeight;
  const fitScale = Math.min(scaleX, scaleY) * 0.9;  // 留 10% 边距
  
  setTransform({ scale: fitScale, translateX: 0, translateY: 0 });
}, [imageWidth, imageHeight]);
```

**使用体验**：
```
点击 "全屏对比" → 图像自动适配屏幕 → 完整可见 ✅
```

### 3. 优化按钮缩放行为

**放大/缩小按钮**：以视口中心为基准缩放（而非鼠标位置）

```typescript
handleZoomIn() {
  const centerX = paneWidth / 2;
  const centerY = paneHeight / 2;
  zoomAtPoint(centerX, centerY, 1.2);  // 中心缩放 20%
}
```

**重置按钮**：恢复到初始自动适配状态

```typescript
handleReset() {
  const fitScale = calculateFitScale();
  setTransform({ scale: fitScale, translateX: 0, translateY: 0 });
}
```

## 🎯 缩放逻辑对比

| 操作 | 缩放中心 | 行为 |
|------|----------|------|
| **滚轮缩放** | 鼠标位置 | 鼠标下的图像内容保持不变 |
| **➕➖ 按钮** | 视口中心 | 图像中心保持在屏幕中央 |
| **重置按钮** | - | 恢复到自动适配的初始状态 |

## 💡 使用场景演示

### 场景 1：精确检查某个标注框

```
1. 鼠标移动到目标标注框上
2. 滚轮向上滚动 (放大)
   → 标注框在鼠标下方，逐渐放大
3. 继续滚轮放大到 300%
   → 标注框始终在鼠标位置，无需调整视野
4. 检查完毕
```

### 场景 2：浏览整张图

```
1. 点击重置按钮 🔄
   → 图像自动适配，完整显示
2. 点击放大按钮 ➕ (以中心放大)
   → 图像整体放大，中心保持
3. 拖拽到感兴趣的区域
4. 滚轮精确放大查看细节
```

### 场景 3：快速切换查看多个区域

```
1. 鼠标移到区域 A → 滚轮放大 → 检查
2. 拖拽到区域 B → 滚轮放大 → 检查
3. 拖拽到区域 C → 滚轮放大 → 检查
4. 每次放大都以当前鼠标位置为中心，无需反复调整
```

## 🔧 技术细节

### 变换坐标系统

```
屏幕坐标 (screenX, screenY)
    ↓
视口坐标 (viewX = screenX - paneLeft, viewY = screenY - paneTop)
    ↓
图像坐标 (imageX = (viewX - translateX - centerX) / scale)
```

### 缩放变换公式

```typescript
// 已知：
// - 鼠标在视口的位置 (mouseX, mouseY)
// - 当前变换 (scale, translateX, translateY)
// - 缩放因子 delta

// 计算鼠标对应的图像坐标
const imageX = (mouseX - translateX - centerX) / scale;
const imageY = (mouseY - translateY - centerY) / scale;

// 计算新的缩放
const newScale = scale * delta;

// 计算新的偏移，使图像坐标保持在鼠标下
const newTranslateX = mouseX - imageX * newScale - centerX;
const newTranslateY = mouseY - imageY * newScale - centerY;
```

### 自动适配算法

```typescript
// 计算横向和纵向的缩放比例
const scaleX = containerWidth / imageWidth;
const scaleY = containerHeight / imageHeight;

// 取较小值，确保完整显示
const fitScale = Math.min(scaleX, scaleY);

// 留 10% 边距
const initialScale = fitScale * 0.9;
```

## 📊 性能优化

### 1. 使用 will-change

```css
.synced-viewer-image-container > div {
  will-change: transform;
  transition: transform 0.05s ease-out;
}
```

### 2. 使用 CSS Transform

```css
transform: translate(${x}px, ${y}px) scale(${s});
```

而非修改 `left/top/width/height`，GPU 加速更流畅。

### 3. 防抖处理

滚轮事件 50ms 内的变换合并，避免过度重绘。

## 🎨 视觉反馈

### 缩放比例显示

```
工具栏左上角实时显示：[150%]
```

### 光标样式

```css
默认：cursor: grab      (可拖拽)
拖拽中：cursor: grabbing (拖拽中)
```

## 🔄 与之前版本的对比

| 特性 | 之前版本 | 优化后 |
|------|----------|--------|
| 滚轮缩放中心 | 图像中心 | 鼠标位置 |
| 初始显示 | 原始大小 | 自动适配 |
| 重置行为 | 100% 居中 | 自动适配居中 |
| 缩放体验 | 需要反复调整视野 | 一步到位 |

## ✅ 测试清单

- [x] 滚轮缩放以鼠标为中心
- [x] 初始打开自动适配
- [x] 重置按钮恢复自动适配
- [x] 放大/缩小按钮以中心缩放
- [x] 拖拽平移流畅
- [x] 左右图像完全同步
- [x] ESC 键退出
- [x] 缩放比例显示正确
- [x] 编译无错误
- [x] 不同分辨率图片都能正确适配

## 🚀 下次可以优化的点

1. **双击重置** - 双击图像快速重置到自动适配
2. **键盘缩放** - `+/-` 键缩放，`0` 键重置
3. **捏合手势** - 触摸屏双指缩放支持
4. **小地图** - 右下角显示缩略图和当前视野
5. **缩放动画** - 按钮缩放添加平滑过渡

---

**更新日期**: 2026-06-13  
**版本**: v1.1  
**状态**: ✅ 已完成并编译通过
