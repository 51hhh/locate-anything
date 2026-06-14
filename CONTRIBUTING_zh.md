# 为 LocateAnything 做贡献

感谢您对 LocateAnything 项目的关注！本文档提供了为本项目做贡献的指南和说明。

[English](CONTRIBUTING.md) | 简体中文

## 🎯 贡献方式

- 🐛 报告错误和问题
- 💡 提出新功能或改进建议
- 📝 改进文档
- 🌍 添加新语言的翻译
- 🔧 提交错误修复
- ✨ 实现新功能
- 🧪 添加或改进测试

## 🚀 开始

### 前置要求

- Node.js 18+ 和 npm/yarn/pnpm
- Python 3.10+（用于推理服务器）
- Git
- React 和 TypeScript 基础知识

### 开发环境设置

1. **Fork 和克隆**
   ```bash
   git clone https://github.com/yourusername/locate-anything.git
   cd locate-anything
   ```

2. **安装依赖**
   ```bash
   cd client
   npm install
   ```

3. **启动开发服务器**
   ```bash
   npm run dev
   ```

4. **运行类型检查**
   ```bash
   npm run typecheck
   ```

## 📋 开发工作流

### 1. 创建分支

```bash
git checkout -b feature/你的功能名称
# 或
git checkout -b fix/错误描述
```

分支命名约定：
- `feature/` - 新功能
- `fix/` - 错误修复
- `docs/` - 文档更新
- `refactor/` - 代码重构
- `test/` - 测试添加/改进
- `i18n/` - 翻译更新

### 2. 进行更改

- 编写清晰、可读的代码
- 遵循现有代码风格
- 为复杂逻辑添加注释
- 如有需要更新文档
- 为新 UI 字符串添加翻译

### 3. 测试更改

```bash
# 类型检查
npm run typecheck

# 构建
npm run build

# 手动测试
npm run dev
```

### 4. 提交更改

遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

```bash
git commit -m "feat: 添加新的检测模式"
git commit -m "fix: 解决推理超时问题"
git commit -m "docs: 更新 API 文档"
git commit -m "i18n: 添加日语翻译"
```

### 5. 推送并创建 PR

```bash
git push origin feature/你的功能名称
```

然后在 GitHub 上创建 Pull Request。

## 📝 代码风格指南

### TypeScript/React

- 所有新代码使用 TypeScript
- 使用函数组件和 Hooks
- 优先使用 `const` 而不是 `let`
- 使用有意义的变量名
- 为公共 API 添加 JSDoc 注释
- 遵循现有文件结构

**示例：**
```typescript
/**
 * 将状态消息翻译为当前语言环境
 * @param status - 状态消息键
 * @returns 翻译后的状态消息
 */
function translateStatus(status: string): string {
  const { t } = useI18n();
  return t(`status.${status}`);
}
```

### CSS

- 尽可能使用现有 CSS 类
- 遵循 BEM 命名约定
- 保持较低的特异性
- 使用 CSS 变量定义颜色
- 移动优先的响应式设计

### 文件组织

```
client/src/
├── components/          # 可复用的 UI 组件
├── pages/              # 页面级组件
├── hooks/              # 自定义 React Hooks
├── utils/              # 工具函数
├── types/              # TypeScript 类型定义
├── locales/            # 翻译文件
└── styles.css          # 全局样式
```

## 🌍 添加翻译

### 1. 更新翻译文件

在 `en.json` 和你的语言文件中添加键：

```json
// locales/en.json
{
  "myFeature": {
    "title": "My Feature",
    "description": "Feature description"
  }
}

// locales/zh.json
{
  "myFeature": {
    "title": "我的功能",
    "description": "功能描述"
  }
}
```

### 2. 在组件中使用

```typescript
import { useI18n } from "./i18n";

function MyComponent() {
  const { t } = useI18n();
  
  return (
    <div>
      <h1>{t("myFeature.title")}</h1>
      <p>{t("myFeature.description")}</p>
    </div>
  );
}
```

### 3. 翻译指南

- 保持翻译简洁
- 使用一致的术语
- 在两种语言中测试
- 更新文档
- 检查 UI 中的截断

## 🐛 报告错误

报告错误时，请包含：

1. **描述** - 问题的清晰描述
2. **重现步骤** - 重现错误的详细步骤
3. **预期行为** - 您期望发生的事情
4. **实际行为** - 实际发生的事情
5. **环境**
   - 操作系统和版本
   - 浏览器和版本
   - Node.js 版本
   - LocateAnything 版本
6. **截图** - 如果适用
7. **控制台错误** - 任何错误消息

**模板：**
```markdown
### 描述
错误的简要描述

### 重现步骤
1. 转到 '...'
2. 点击 '...'
3. 向下滚动到 '...'
4. 看到错误

### 预期行为
应该发生什么

### 实际行为
实际发生了什么

### 环境
- 操作系统：Ubuntu 22.04
- 浏览器：Chrome 120
- Node.js：18.17.0
- 版本：0.1.0

### 截图
[如果适用]

### 控制台错误
```
错误信息在这里
```
```

## 💡 建议功能

建议功能时，请包含：

1. **用例** - 为什么需要这个功能？
2. **描述** - 功能的详细描述
3. **原型图** - 如果适用，提供 UI 原型图
4. **替代方案** - 考虑过的其他解决方案
5. **附加信息** - 任何其他相关信息

## 🔍 代码审查流程

### 我们关注的内容

- ✅ 代码质量和可读性
- ✅ 测试覆盖率（如适用）
- ✅ 文档更新
- ✅ 翻译完整性
- ✅ 无破坏性变更（除非经过讨论）
- ✅ 遵循项目约定
- ✅ 性能考虑

### 审查时间表

- 小修复：1-2 天
- 功能：3-7 天
- 大型变更：1-2 周

## 📦 Pull Request 指南

### PR 标题

遵循 Conventional Commits 格式：
- `feat: 添加新功能`
- `fix: 解决错误`
- `docs: 更新文档`
- `i18n: 添加翻译`

### PR 描述

包含：
```markdown
## 变更内容
- 所做变更的列表

## 测试
- 如何测试这些变更

## 截图
- 前后对比截图（如果是 UI 变更）

## 检查清单
- [ ] 代码编译无错误
- [ ] 添加/更新了测试（如适用）
- [ ] 更新了文档
- [ ] 添加了翻译（如果有新 UI 字符串）
- [ ] 无破坏性变更（或已讨论）
```

### 提交前

- [ ] 运行 `npm run typecheck` - 无错误
- [ ] 运行 `npm run build` - 构建成功
- [ ] 在浏览器中手动测试
- [ ] 如需要更新翻译
- [ ] 更新文档
- [ ] 编写清晰的提交消息

## 🎨 设计指南

- 遵循现有 UI 模式
- 使用 Cloudflare Kumo 组件
- 保持深色主题美学
- 使用橙色 (#f48120) 作为强调色
- 确保移动端响应式
- 测试键盘导航
- 验证屏幕阅读器兼容性

## 📄 许可证

通过贡献，您同意您的贡献将在 MIT 许可证下授权。

## 🙏 有问题？

- 💬 GitHub Discussions - 一般问题
- 🐛 GitHub Issues - 错误报告和功能请求
- 📧 电子邮件 - 针对敏感问题

## 🌟 认可

贡献者将在以下位置获得认可：
- README 致谢
- 发布说明
- 项目贡献者名单

感谢您为 LocateAnything 做出贡献！🎉
