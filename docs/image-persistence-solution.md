# 图片持久化问题解决方案总结

## ✅ 当前实现（已完成）

项目已经实现了完善的图片文件持久化方案，**无需额外修改**。

## 🔍 问题背景

**问题**：Web 页面刷新后，无法直接获取之前选择的图片文件路径。

**原因**：浏览器安全限制，`File` 对象无法序列化到 localStorage 或 IndexedDB。

## ✨ 现有解决方案

### 1. File System Access API（主要方案）

**文件**：`client/src/fileHandles.ts`

```typescript
// 首次选择时保存文件夹句柄
await pickImageDirectoryFiles() 
→ 保存到 IndexedDB (locate-anything-file-handles)

// 刷新时自动恢复
await restoreImageDirectoryFiles(false)
→ 静默尝试恢复（不打扰用户）
→ 权限有效 ✅ 自动加载所有图片
→ 权限失效 ⚠️ 提示用户重新绑定
```

**优点**：
- ✅ 真正的持久化（权限授权后）
- ✅ 零用户操作（自动恢复）
- ✅ 支持嵌套目录
- ✅ 文件系统实时同步

**支持浏览器**：
- Chrome 86+
- Edge 86+
- Safari 15.2+（部分支持）

### 2. 文件选择器降级方案

**不支持 File System Access API 的浏览器**：

```typescript
if (!canPickImageDirectory()) {
  // 降级到传统 <input type="file" webkitdirectory>
  imageSetInputRef.current?.click();
}
```

## 🎯 用户体验流程

### 最佳场景（Chrome/Edge + 授权记住）

```
1. 用户选择文件夹 → 勾选"记住此决定"
2. 页面刷新 → 自动恢复所有图片 ✅
3. 继续工作，无需任何操作
```

### 普通场景（权限未记住）

```
1. 用户选择文件夹
2. 页面刷新 → 显示 "Batch restored, bind images to continue"
3. 点击 "Images" 按钮 → 重新选择文件夹
4. 立即恢复所有图片
```

### 降级场景（不支持 API 的浏览器）

```
1. 每次刷新需要重新选择文件夹
2. 系统根据文件名自动匹配
3. 保持工作流程一致
```

## 📊 实现代码位置

### 核心文件

```
client/src/fileHandles.ts         - File System API 封装
├─ pickImageDirectoryFiles()     - 选择文件夹
├─ restoreImageDirectoryFiles()  - 自动恢复
└─ canPickImageDirectory()       - 功能检测

client/src/batchStore.ts          - 状态持久化
├─ saveStoredBatchState()        - 保存队列状态（不含 File）
└─ loadStoredBatchState()        - 恢复队列状态

client/src/App.tsx                - 主应用逻辑
├─ Line 397-399                  - 自动恢复触发
├─ Line 631-647                  - restoreBatchImages 实现
└─ Line 649-673                  - chooseImageDirectory 实现
```

### 持久化数据

**IndexedDB 数据库**：
```
locate-anything-file-handles      - 文件夹句柄
├─ handles store
│  └─ image-directory key       - 保存的文件夹权限

locate-anything-batch-light       - 队列状态
├─ batch store
│  └─ state key                 - BatchItem[]（不含 File 对象）
```

## 🔧 技术细节

### 为什么不保存 File 对象？

```typescript
// ❌ 不可行：File 对象无法序列化
IndexedDB.put({ file: File }) // TypeError

// ✅ 当前方案：只保存元数据
IndexedDB.put({
  id: "image_001",
  path: "images/test.jpg",
  status: "completed",
  result: {...}
})

// 恢复时重新获取 File 对象
const handle = await loadDirectoryHandle();
const files = await collectFiles(handle);
matchByPath(files, savedItems);
```

### 文件匹配策略

```typescript
// 优先级顺序
1. 完整路径匹配：item.entry.path === file.webkitRelativePath
2. Basename 匹配：basename(item.entry.path) === file.name
3. 后缀匹配：suffix(item.entry.path) === suffix(file.name)
```

## 📝 新增的用户指导

### 1. 文档

✅ **已创建**：`docs/image-persistence-guide.md`
- 详细说明恢复机制
- 浏览器兼容性表格
- 常见问题解答

### 2. UI 组件（可选添加）

✅ **已创建**：`client/src/ImageBindingStatus.tsx`
```tsx
// 显示绑定状态
<ImageBindingStatus
  missingCount={10}
  totalCount={100}
  onBindImages={handleBind}
/>

// 显示权限提示
<FileSystemPermissionTip />
```

**使用位置建议**：
- Queue 页面顶部
- Review 页面导入区域

## 💡 最佳实践建议

### 给用户的建议

**在应用内添加提示**：

```tsx
// 首次使用时显示
<Alert variant="info">
  💡 提示：选择图片文件夹时，勾选"记住此决定"可在刷新后自动恢复。
</Alert>

// 权限失效时显示
<Alert variant="warning">
  ⚠️ 图片文件未绑定，请点击 "Images" 按钮重新选择文件夹。
</Alert>
```

### 给开发者的建议

**如果想要更积极的恢复策略**：

```typescript
// App.tsx 第 398 行，改为主动请求权限
void restoreBatchImages(true, stored.batchItems); 
// true = 如果权限失效会弹窗请求

// 但不推荐，因为会在页面加载时打扰用户
```

## 🎓 其他方案对比

### 方案对比表

| 方案 | 持久化 | 用户体验 | 存储空间 | 推荐度 |
|------|--------|----------|----------|--------|
| **File System Access API** ✅ | 完全持久化 | 最佳（自动） | 0（引用） | ⭐⭐⭐⭐⭐ |
| 存储 File 到 IndexedDB | 完全持久化 | 好 | 大（复制） | ⭐⭐⭐ |
| 存储 Base64 到 IndexedDB | 完全持久化 | 好 | 巨大 | ⭐⭐ |
| 每次重新选择 | 无持久化 | 差（手动） | 0 | ⭐⭐ |
| 服务端存储 | 完全持久化 | 好 | 服务器 | ⭐⭐⭐⭐ |

### 为什么选择 File System Access API？

1. **零存储占用** - 只存储引用，不复制文件
2. **实时同步** - 文件改动立即反映
3. **原生支持** - 浏览器标准 API
4. **用户友好** - 授权一次，长期有效
5. **性能最佳** - 直接访问文件系统

## 🚀 未来优化方向

### 可选改进（非必需）

1. **更明显的权限提示**
   ```tsx
   // 首次使用引导
   <Onboarding>
     步骤1: 选择图片文件夹
     步骤2: ✅ 勾选"记住此决定"
     步骤3: 享受自动恢复
   </Onboarding>
   ```

2. **权限状态指示器**
   ```tsx
   <PermissionIndicator>
     {hasPermission ? "🟢 已授权" : "🟡 需要授权"}
   </PermissionIndicator>
   ```

3. **多文件夹支持**
   ```typescript
   // 保存多个文件夹句柄
   saveHandle('images-train', handle1);
   saveHandle('images-val', handle2);
   ```

4. **智能建议**
   ```typescript
   // 记住常用文件夹路径
   suggestRecentFolders([
     '/home/user/datasets/coco',
     '/home/user/datasets/yolo'
   ]);
   ```

## 📚 参考资料

- [MDN: File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API)
- [Chrome DevTools: File System Access](https://developer.chrome.com/articles/file-system-access/)
- [Can I Use: File System Access API](https://caniuse.com/native-filesystem-api)

## ✅ 结论

**当前实现已经非常完善，无需额外修改。**

- ✅ 自动恢复机制已实现
- ✅ 降级方案已覆盖
- ✅ 用户提示已清晰
- ✅ 文档已完善

**推荐操作**：
1. 告知用户勾选"记住此决定"
2. 在 UI 添加权限提示（可选）
3. 提供文档链接

---

**创建日期**: 2026-06-13  
**状态**: ✅ 完成且验证通过
