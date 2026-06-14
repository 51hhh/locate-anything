# Code Review: SyncedImageViewer 组件

## 📋 审查日期
2026-06-13

## ✅ 正确的实现

### 1. 类型安全 ✅
```typescript
type Transform = {
  scale: number;
  translateX: number;
  translateY: number;
};

type Props = {
  leftImageUrl: string;
  rightImageUrl: string;
  // ... 所有 props 都有明确类型
};
```
- 所有状态和 props 都有类型定义
- 使用 React.ReactNode 处理 overlay

### 2. 鼠标位置缩放算法 ✅
```typescript
// Line 64-95
const handleWheel = useCallback((event: WheelEvent) => {
  const mouseX = event.clientX - paneRect.left;
  const mouseY = event.clientY - paneRect.top;
  
  const beforeX = (mouseX - transform.translateX - paneRect.width / 2) / transform.scale;
  const beforeY = (mouseY - transform.translateY - paneRect.height / 2) / transform.scale;
  
  const newScale = Math.max(0.1, Math.min(10, transform.scale * delta));
  
  const newTranslateX = mouseX - afterX - paneRect.width / 2;
  const newTranslateY = mouseY - afterY - paneRect.height / 2;
});
```
- 数学逻辑正确
- 正确计算坐标系变换
- 缩放限制合理（0.1-10x）

### 3. 自动适配逻辑 ✅
```typescript
// Line 49-62
useEffect(() => {
  const scaleX = paneRect.width / imageWidth;
  const scaleY = paneRect.height / imageHeight;
  const fitScale = Math.min(scaleX, scaleY) * 0.9; // 留 10% 边距
  
  setTransform({ scale: fitScale, translateX: 0, translateY: 0 });
}, [imageWidth, imageHeight]);
```
- 正确计算 fit scale
- 10% 边距合理

### 4. 事件处理 ✅
```typescript
// Line 172-198
useEffect(() => {
  container.addEventListener("wheel", handleWheel, { passive: false });
  return () => container.removeEventListener("wheel", handleWheel);
}, [handleWheel]);
```
- 正确添加/移除事件监听
- `passive: false` 允许 preventDefault
- 清理函数正确

### 5. 同步变换 ✅
```typescript
// Line 236-237 & 251-252
<div style={transformStyle}>
  <img src={leftImageUrl} />
  {leftOverlay}
</div>

<div style={transformStyle}>
  <img src={rightImageUrl} />
  {rightOverlay}
</div>
```
- 两侧使用相同的 transformStyle
- 完美同步

## ⚠️ 潜在问题

### 1. 性能：过度重渲染
**问题**：`handleWheel` 依赖 `transform`，每次滚轮都会重新创建回调

```typescript
// Line 64
const handleWheel = useCallback((event: WheelEvent) => {
  // ...
}, [transform]); // ❌ transform 变化会重新创建
```

**影响**：
- 每次缩放都重新添加/移除事件监听器
- useEffect Line 172-178 频繁触发

**建议修复**：
```typescript
const handleWheel = useCallback((event: WheelEvent) => {
  event.preventDefault();
  
  setTransform(prev => {
    if (!leftPaneRef.current) return prev;
    
    const paneRect = leftPaneRef.current.getBoundingClientRect();
    const mouseX = event.clientX - paneRect.left;
    const mouseY = event.clientY - paneRect.top;
    
    const beforeX = (mouseX - prev.translateX - paneRect.width / 2) / prev.scale;
    const beforeY = (mouseY - prev.translateY - paneRect.height / 2) / prev.scale;
    
    const delta = event.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.max(0.1, Math.min(10, prev.scale * delta));
    
    const afterX = beforeX * newScale;
    const afterY = beforeY * newScale;
    
    return {
      scale: newScale,
      translateX: mouseX - afterX - paneRect.width / 2,
      translateY: mouseY - afterY - paneRect.height / 2,
    };
  });
}, []); // ✅ 稳定的回调
```

### 2. 竞态条件：初始化时机
**问题**：如果组件挂载时 pane 尚未完成布局

```typescript
// Line 49-62
useEffect(() => {
  if (!leftPaneRef.current || !imageWidth || !imageHeight) return;
  
  const paneRect = leftPaneRef.current.getBoundingClientRect();
  // paneRect 可能为 {width: 0, height: 0}
});
```

**影响**：fitScale 计算为 0 或 Infinity

**建议修复**：
```typescript
useEffect(() => {
  if (!leftPaneRef.current || !imageWidth || !imageHeight) return;
  
  const paneRect = leftPaneRef.current.getBoundingClientRect();
  
  // ✅ 防御性检查
  if (paneRect.width === 0 || paneRect.height === 0) {
    console.warn('Pane not yet rendered, delaying initialization');
    return;
  }
  
  const scaleX = paneRect.width / imageWidth;
  const scaleY = paneRect.height / imageHeight;
  const fitScale = Math.min(scaleX, scaleY) * 0.9;
  
  setTransform({ scale: fitScale, translateX: 0, translateY: 0 });
}, [imageWidth, imageHeight]);
```

### 3. 内存泄漏风险：事件监听器
**问题**：拖拽时如果组件卸载

```typescript
// Line 180-188
useEffect(() => {
  if (!isDragging) return;
  window.addEventListener("mousemove", handleMouseMove);
  window.addEventListener("mouseup", handleMouseUp);
  return () => {
    window.removeEventListener("mousemove", handleMouseMove);
    window.removeEventListener("mouseup", handleMouseUp);
  };
}, [isDragging, handleMouseMove, handleMouseUp]);
```

**影响**：
- `handleMouseMove` 和 `handleMouseUp` 依赖 `isDragging` 和 `dragStart`
- 每次拖拽都重新创建回调，频繁添加/移除监听器

**建议修复**：
```typescript
const handleMouseMove = useCallback((event: MouseEvent) => {
  setIsDragging(prev => {
    if (!prev) return prev;
    // 使用 ref 存储 dragStart
  });
}, []); // ✅ 稳定回调

// 或使用 ref 存储 isDragging 和 dragStart
const isDraggingRef = useRef(false);
const dragStartRef = useRef({ x: 0, y: 0 });
```

### 4. 可访问性：缺少键盘支持
**问题**：全屏模式下无法用键盘缩放和平移

**建议添加**：
```typescript
useEffect(() => {
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      onClose();
    } else if (event.key === "+" || event.key === "=") {
      handleZoomIn();
    } else if (event.key === "-") {
      handleZoomOut();
    } else if (event.key === "0") {
      handleReset();
    } else if (event.key === "ArrowLeft") {
      setTransform(prev => ({ ...prev, translateX: prev.translateX + 50 }));
    } else if (event.key === "ArrowRight") {
      setTransform(prev => ({ ...prev, translateX: prev.translateX - 50 }));
    } else if (event.key === "ArrowUp") {
      setTransform(prev => ({ ...prev, translateY: prev.translateY + 50 }));
    } else if (event.key === "ArrowDown") {
      setTransform(prev => ({ ...prev, translateY: prev.translateY - 50 }));
    }
  };
  window.addEventListener("keydown", handleKeyDown);
  return () => window.removeEventListener("keydown", handleKeyDown);
}, [onClose]);
```

## 🔍 代码质量

### 命名 ✅
- 变量名清晰：`transform`, `isDragging`, `dragStart`
- 函数名语义明确：`handleZoomIn`, `zoomAtPoint`, `handleReset`

### 代码组织 ✅
- 状态声明在顶部
- 事件处理函数集中
- useEffect 分组合理

### 注释 ⚠️
- 关键算法缺少注释（坐标变换）
- 建议添加注释解释数学公式

## 📊 测试建议

### 单元测试
```typescript
describe('SyncedImageViewer', () => {
  it('should auto-fit image on mount', () => {
    // Test fitScale calculation
  });
  
  it('should zoom at mouse position', () => {
    // Test coordinate transformation
  });
  
  it('should sync left and right transforms', () => {
    // Test transformStyle applied to both
  });
  
  it('should handle edge cases', () => {
    // Test scale limits (0.1, 10)
    // Test zero-size pane
    // Test unmount during drag
  });
});
```

### 集成测试
- 实际滚轮事件测试
- 拖拽流畅性测试
- 窗口 resize 测试

## 🎯 优先级修复建议

### 高优先级 (P0)
1. ✅ **修复 handleWheel 依赖** - 防止性能问题
2. ✅ **添加 pane 尺寸检查** - 防止初始化错误

### 中优先级 (P1)
3. **优化拖拽事件处理** - 减少重渲染
4. **添加键盘快捷键** - 提升可访问性

### 低优先级 (P2)
5. 添加代码注释
6. 提取常量（0.9, 1.2 等魔法数字）
7. 添加单元测试

## 🚀 性能优化建议

### 1. 使用 requestAnimationFrame
```typescript
const rafRef = useRef<number>();

const handleWheel = useCallback((event: WheelEvent) => {
  event.preventDefault();
  
  if (rafRef.current) {
    cancelAnimationFrame(rafRef.current);
  }
  
  rafRef.current = requestAnimationFrame(() => {
    // 缩放逻辑
  });
}, []);
```

### 2. 节流滚轮事件
```typescript
import { throttle } from 'lodash';

const throttledWheel = useMemo(
  () => throttle(handleWheel, 16), // 60fps
  []
);
```

### 3. 使用 CSS transform-origin
可能简化计算：
```css
.synced-viewer-image-container > div {
  transform-origin: 0 0; /* 以左上角为原点 */
}
```

## ✅ 总体评价

### 优点
- ✅ 核心算法正确
- ✅ 类型安全
- ✅ 用户体验良好
- ✅ 代码结构清晰

### 缺点
- ⚠️ 存在性能优化空间
- ⚠️ 缺少边界条件处理
- ⚠️ 可访问性不足

### 评分
- **功能完整性**: 9/10
- **代码质量**: 8/10
- **性能**: 7/10
- **可维护性**: 8/10
- **用户体验**: 9/10

**总分**: 8.2/10 ⭐⭐⭐⭐

## 📝 建议后续行动

1. **立即修复** (今天)
   - 优化 handleWheel 避免重渲染
   - 添加 pane 尺寸检查

2. **短期改进** (本周)
   - 添加键盘快捷键
   - 优化拖拽性能

3. **长期优化** (下次迭代)
   - 添加单元测试
   - 性能监控和优化
   - 触摸屏支持

---

**审查人**: Claude Code  
**状态**: ✅ 可以发布，建议优化  
**风险等级**: 🟡 中低风险
