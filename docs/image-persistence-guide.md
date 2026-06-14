# 图片文件持久化说明

## ❓ 为什么刷新后图片会丢失？

由于浏览器安全限制，`File` 对象无法直接保存到本地存储。但我们实现了智能恢复机制。

## ✅ 自动恢复机制

### 工作原理

1. **首次选择文件夹时**
   ```
   用户点击 "Images" → 选择文件夹 → 浏览器保存文件夹权限
   ```

2. **页面刷新时**
   ```
   自动尝试恢复 → 权限有效则自动加载图片 → 无需用户操作
   ```

3. **权限失效时**
   ```
   显示提示 "Batch restored, bind images to continue"
   → 用户点击 "Images" 重新选择 → 立即恢复
   ```

## 🎯 如何确保自动恢复成功？

### 方法1：授予持久化权限（推荐）

选择文件夹时，浏览器会询问：

```
"允许此网站访问您的文件夹吗？"
[ ] 记住此决定
[取消] [允许]
```

**✅ 勾选"记住此决定"** - 下次自动恢复  
❌ 不勾选 - 每次刷新需要重新选择

### 方法2：使用同一文件夹

如果每次都选择相同的文件夹路径，浏览器更容易恢复权限。

### 方法3：不关闭标签页

在审核过程中：
- ✅ 刷新页面（Ctrl+R）- 通常可以恢复
- ❌ 关闭标签页重新打开 - 需要重新授权

## 📊 恢复状态说明

| 状态提示 | 含义 | 操作 |
|---------|------|------|
| "xxx images bound" | ✅ 自动恢复成功 | 无需操作 |
| "Batch restored, bind images to continue" | ⚠️ 需要重新绑定 | 点击 "Images" |
| "Image folder permission was not granted" | ❌ 用户拒绝授权 | 重新点击并授权 |
| "Restored folder: xx images bound" | ✅ 手动绑定成功 | 继续工作 |

## 💡 最佳实践

### 长时间审核工作流

```bash
1. 选择图片文件夹（勾选"记住此决定"）
2. 导入标注数据
3. 开始审核
4. 定期保存项目（点击 "Save project"）
5. 如果需要暂停：
   - 保持标签页打开
   - 或记住文件夹路径，下次快速恢复
```

### 跨设备协作

```bash
1. 设备A：完成审核 → 点击 "Save project" 导出
2. 传输项目文件到设备B
3. 设备B：导入项目 → 选择图片文件夹 → 继续审核
```

## 🔧 技术细节

### File System Access API

项目使用了现代浏览器的 File System Access API：

```typescript
// 保存文件夹句柄
const handle = await showDirectoryPicker();
// 存储到 IndexedDB
saveToIndexedDB(handle);

// 页面刷新时恢复
const savedHandle = await loadFromIndexedDB();
const permission = await savedHandle.queryPermission();
if (permission === 'granted') {
  // 自动恢复所有文件
}
```

### 浏览器兼容性

| 浏览器 | 自动恢复 | 备注 |
|--------|----------|------|
| Chrome 86+ | ✅ | 完全支持 |
| Edge 86+ | ✅ | 完全支持 |
| Safari 15.2+ | ⚠️ | 部分支持，需手动授权 |
| Firefox | ❌ | 不支持，使用文件选择器 |

### 降级方案

不支持 File System Access API 的浏览器会自动降级为传统文件选择器：

```typescript
if (!canPickImageDirectory()) {
  // 使用 <input type="file" webkitdirectory>
  imageSetInputRef.current?.click();
}
```

## ❓ 常见问题

### Q: 为什么有时候刷新后自动恢复，有时候不行？

**A**: 取决于浏览器的权限策略：
- Chrome/Edge 默认记住权限（如果勾选）
- Safari 每次会话可能需要重新授权
- 关闭浏览器后权限可能失效

### Q: 可以保存图片到 IndexedDB 吗？

**A**: 技术上可行，但不推荐：
- 存储大量图片会占用大量磁盘空间
- 读写速度慢
- IndexedDB 有配额限制（通常几百MB）
- 当前方案更轻量高效

### Q: Projects 标签页的项目是否需要重新绑定？

**A**: 是的。从 Sidecar 加载项目后：
1. 项目元数据（标注、决策、评估）自动恢复
2. 图片文件需要点击 "Bind images" 重新绑定
3. 系统会根据文件名自动匹配

### Q: 可以使用不同的图片文件夹吗？

**A**: 可以！系统通过文件名匹配：
- 优先匹配完整路径
- 其次匹配 basename
- 最后匹配后缀
- 只要文件名相同即可

## 🎓 开发者说明

如果需要修改恢复逻辑，参考以下文件：

```
client/src/fileHandles.ts       - File System API 封装
client/src/batchStore.ts         - 批处理状态持久化
client/src/App.tsx (line 631)    - restoreBatchImages 实现
```

核心设计原则：
1. **最小化打扰** - 静默尝试恢复
2. **清晰反馈** - 失败时明确提示
3. **灵活恢复** - 多种恢复方式
4. **向后兼容** - 降级到传统方案

## 📚 相关文档

- [MDN: File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API)
- [Review 快速上手](./review-quick-start.md)
- [Review 工作流](./review-workflow.md)
