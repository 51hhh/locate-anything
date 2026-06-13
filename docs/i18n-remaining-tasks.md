# i18n 剩余翻译任务清单

## 🎯 当前状态

### ✅ 已完成 (Phase 1)
- [x] 顶部导航栏（标题、按钮）
- [x] 侧边栏导航
- [x] 全屏查看器
- [x] Review 页面主要UI
- [x] Queue 页面按钮
- [x] Queue 页面进度条
- [x] Queue 页面标签

### ⚠️ 待完成 (Phase 2)

#### 1. **状态消息翻译** (高优先级)

需要在 App 组件中将所有 `setStatus`、`setBatchStatus`、`setSidecarStatus` 的硬编码字符串替换为翻译键。

**位置**: App.tsx 中的状态更新

**示例**:
```typescript
// 需要翻译
setStatus("Idle");                    → setStatus(t("status.idle"));
setStatus("Checking service");        → setStatus(t("status.checking"));
setBatchStatus("No batch loaded");    → setBatchStatus(t("status.noBatchLoaded"));
```

**所有需要翻译的状态消息**:
```typescript
// App 组件状态消息
- "Idle"
- "Checking service"
- "Connected"  
- "Connection failed"
- "Running inference"
- "Inference complete"
- "Inference failed"
- "Select an image first."

// 批次状态消息
- "No batch loaded"
- "Batch running"
- "Batch stopped"
- "Batch complete"
- "Stopping"
- "Queue cleared"
- "Exporting"
- "Export complete"
- "Export failed"
- "Bind images to continue"
- "No pending image"
- "Stop batch before loading a new manifest"
- "Manifest parse failed"
- "No image files selected"
- "Image folder permission was not granted"
- "Batch restored, bind images to continue"
- "Image folder restore failed"
- "Image folder selection canceled"
- "Image folder load failed"
- "Selected item is already running"
- "Bind images to rerun selected item"
- "Batch save failed"

// Sidecar 状态消息
- "Not connected"
- "Checking sidecar"

// Review 状态消息
- "Review project load failed"
- "Review project save failed"
```

#### 2. **Inference 页面** (中优先级)

**位置**: Inference 页面部分

需要翻译:
- [ ] Task 下拉选项 ("Detection", "Grounding", "OCR", "GUI", "Pointing")
- [ ] Category 输入框
- [ ] Model 选项
- [ ] Mode 选项
- [ ] Quality 选项
- [ ] "Infer" 按钮
- [ ] 结果显示（"X detections", "timing", etc.）

#### 3. **Projects 页面** (中优先级)

**位置**: Projects 页面部分

需要翻译:
- [ ] "Load project" 按钮
- [ ] "Save project" 按钮
- [ ] "Bind images" 按钮
- [ ] "Export Final" 按钮
- [ ] "Export Evaluation" 按钮
- [ ] "Import annotations" 按钮
- [ ] Sidecar 连接状态

#### 4. **Queue 页面导出按钮** (低优先级)

**位置**: Queue 页面底部

需要翻译:
- [ ] "JSONL" 按钮
- [ ] "Categories" 按钮
- [ ] "X-Any" 按钮

#### 5. **表格列标题** (低优先级)

**位置**: Queue 页面表格

需要翻译:
- [ ] "Images" 列标题
- [ ] "Status" 列标题  
- [ ] "Result" 列标题

#### 6. **Review 页面详细内容** (低优先级)

**位置**: ReviewPage.tsx

需要翻译:
- [ ] 过滤器选项
- [ ] 排序选项
- [ ] 状态标签
- [ ] 决策历史

#### 7. **错误提示和警告消息** (低优先级)

**位置**: 各种错误处理

需要翻译:
- [ ] API 错误消息
- [ ] 验证错误消息
- [ ] 权限错误消息

## 📋 实施方案

### 方案 A: 渐进式翻译 (推荐)

逐步翻译，优先高频使用的部分：

1. **Phase 2a**: 状态消息翻译
   - 创建状态翻译辅助函数
   - 替换所有 `setStatus`、`setBatchStatus` 调用
   - 测试所有状态流转

2. **Phase 2b**: Inference 页面
   - 翻译下拉选项
   - 翻译按钮和标签
   - 翻译结果显示

3. **Phase 2c**: Projects 和 Queue 完善
   - 补充遗漏的按钮
   - 翻译表格标题
   - 翻译导出选项

4. **Phase 2d**: Review 详细内容
   - 翻译过滤器
   - 翻译状态标签
   - 翻译历史记录

### 方案 B: 智能翻译包装器

创建一个智能的翻译包装器，自动处理未翻译的文本：

```typescript
// 自动翻译状态消息
function useTranslatedStatus(rawStatus: string) {
  const { t } = useI18n();
  
  // 尝试从映射表查找
  const key = STATUS_KEY_MAP[rawStatus];
  if (key) return t(key);
  
  // 未找到，返回原文
  return rawStatus;
}

// 使用
<h2>{useTranslatedStatus(batchStatus)}</h2>
```

### 方案 C: 全局状态翻译

在 i18n Context 中添加全局翻译函数：

```typescript
// 在 I18nContext 中
const translateStatus = (status: string) => {
  const key = STATUS_MESSAGES[status];
  return key ? t(key) : status;
};

// 使用
<h2>{translateStatus(batchStatus)}</h2>
```

## 🎯 优先级建议

### 立即完成 (P0)
1. ✅ Queue 页面按钮 - 已完成
2. ✅ Queue 页面进度条 - 已完成
3. ⏳ 状态消息翻译 - **下一步**

### 短期完成 (P1)
4. Inference 页面主要 UI
5. Projects 页面按钮

### 长期完成 (P2)
6. 表格列标题
7. Review 详细内容
8. 错误消息

## 📊 覆盖率估算

```
当前已翻译: ~60%
Phase 2a 完成后: ~80%
Phase 2b 完成后: ~90%
Phase 2c 完成后: ~95%
Phase 2d 完成后: ~100%
```

## 🔧 实施建议

### 建议 1: 先完成状态消息

状态消息是用户最常看到的文本，优先级最高。

**实施步骤**:
1. 在 App 组件顶部使用 `useI18n()`
2. 将所有 `setStatus("...")` 替换为 `setStatus(t("status...."))`
3. 测试所有状态转换

### 建议 2: 创建翻译辅助工具

为了减少重复代码，创建辅助函数：

```typescript
// i18n.tsx
export function useStatusTranslation() {
  const { t } = useI18n();
  return {
    tStatus: (key: string) => t(`status.${key}`),
    tButton: (key: string) => t(`buttons.${key}`),
    tProgress: (key: string) => t(`progress.${key}`),
  };
}
```

### 建议 3: 批量替换工具

使用正则表达式批量替换：

```bash
# 查找所有 setStatus 调用
grep -rn 'setStatus("' client/src/App.tsx

# 批量替换（小心使用）
sed -i 's/setStatus("\([^"]*\)")/setStatus(t("status.\1"))/g' client/src/App.tsx
```

## ⚠️ 注意事项

1. **动态文本**: 包含变量的文本需要特殊处理
   ```typescript
   // 错误
   setBatchStatus(`${count} items`);
   
   // 正确
   setBatchStatus(`${count} ${t("status.items")}`);
   ```

2. **条件文本**: 需要保留逻辑
   ```typescript
   // 错误
   setBatchStatus(hasImages ? "Ready" : "No images");
   
   // 正确
   setBatchStatus(hasImages ? t("status.ready") : t("status.noImages"));
   ```

3. **格式化文本**: 需要保留格式
   ```typescript
   // 正确
   setBatchStatus(`${count} ${t("status.queueItems")}`);
   ```

## 📝 下一步行动

**建议优先完成**: 状态消息翻译 (Phase 2a)

**预计工作量**: 2-3 小时

**影响**: 高（用户最常看到的文本）

---

**文档创建日期**: 2026-06-13  
**状态**: 进行中  
**当前覆盖率**: ~60%  
**目标覆盖率**: 100%
