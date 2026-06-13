# i18n 国际化功能说明

## ✨ 功能概述

LocateAnything 现已支持中英文双语切换，自动检测浏览器语言并持久化用户选择。

## 🌍 支持的语言

- 🇺🇸 **English** (en) - 英文
- 🇨🇳 **简体中文** (zh) - 中文

## 🎯 使用方法

### 切换语言

**方式 1：侧边栏按钮**
```
左侧导航栏底部 → 点击 🌐 按钮 → 切换语言
```

**自动切换**：
- 当前为英文 → 点击按钮 → 切换到中文
- 当前为中文 → 点击按钮 → 切换到英文

### 语言自动检测

首次打开应用时，系统会自动选择语言：

1. **优先级 1**: 检查 localStorage 中保存的语言偏好
2. **优先级 2**: 检测浏览器语言设置
   - `zh-CN`, `zh-TW`, `zh` → 中文
   - 其他 → 英文
3. **默认**: 英文

### 语言持久化

选择的语言会自动保存到浏览器 localStorage：
```
Key: "locate-anything-locale"
Value: "en" | "zh"
```

刷新页面或重新打开应用会保持上次选择的语言。

## 📁 技术实现

### 文件结构

```
client/src/
├── i18n.tsx                    # i18n Context 和 Provider
├── LanguageSwitcher.tsx        # 语言切换组件
├── locales/
│   ├── en.json                 # 英文翻译
│   └── zh.json                 # 中文翻译
└── main.tsx                    # 注入 I18nProvider
```

### 核心组件

#### 1. I18nProvider

```typescript
// client/src/i18n.tsx
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(getInitialLocale);
  
  const t = (key: TranslationKey): string => {
    // 根据 key 查找翻译
    // 自动 fallback 到英文
  };
  
  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}
```

#### 2. useI18n Hook

```typescript
const { locale, setLocale, t } = useI18n();

// 使用翻译
<h1>{t("review.title")}</h1>

// 切换语言
<button onClick={() => setLocale("zh")}>中文</button>
```

#### 3. LanguageSwitcher

```typescript
export function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();
  
  const handleToggle = () => {
    setLocale(locale === "en" ? "zh" : "en");
  };
  
  return (
    <button onClick={handleToggle}>
      <Globe size={16} />
      <span>{locale === "en" ? "中文" : "EN"}</span>
    </button>
  );
}
```

### 翻译文件格式

```json
// client/src/locales/en.json
{
  "review": {
    "title": "Review",
    "splitView": "Split view",
    "fullscreenCompare": "Fullscreen Compare"
  },
  "common": {
    "save": "Save",
    "cancel": "Cancel"
  }
}
```

```json
// client/src/locales/zh.json
{
  "review": {
    "title": "审核",
    "splitView": "分屏视图",
    "fullscreenCompare": "全屏对比"
  },
  "common": {
    "save": "保存",
    "cancel": "取消"
  }
}
```

## 🎨 已翻译的区域

### Review 页面

| 英文 | 中文 |
|------|------|
| Review | 审核 |
| Split view | 分屏视图 |
| Overlay | 叠加视图 |
| Final | 最终结果 |
| Fullscreen Compare | 全屏对比 |
| Manual Annotation | 手动标注 |
| Model Prediction | 模型预测 |
| Keep manual | 保留手动标注 |
| Accept model | 接受模型预测 |
| Replace | 替换 |
| Reject | 拒绝 |

### 全屏查看器

| 英文 | 中文 |
|------|------|
| Scroll to zoom | Drag to pan | 滚轮缩放 | 拖拽平移 |
| Zoom In | 放大 |
| Zoom Out | 缩小 |
| Reset | 重置 |
| Exit Fullscreen | 退出全屏 |

### 队列页面

| 英文 | 中文 |
|------|------|
| Queue | 队列 |
| Images | 图片 |
| Start | 开始 |
| Pause | 暂停 |
| Stop | 停止 |
| Clear | 清空 |

### 项目页面

| 英文 | 中文 |
|------|------|
| Projects | 项目 |
| Load project | 加载项目 |
| Save project | 保存项目 |
| Bind images | 绑定图片 |
| Export Final | 导出最终结果 |

## 🔧 开发指南

### 添加新的翻译

1. **在翻译文件中添加键值**

```json
// en.json
{
  "myFeature": {
    "title": "My New Feature",
    "description": "This is a new feature"
  }
}

// zh.json
{
  "myFeature": {
    "title": "我的新功能",
    "description": "这是一个新功能"
  }
}
```

2. **在组件中使用**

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

### 翻译命名规范

**键名格式**：`模块.功能.描述`

```
review.splitView           ✅ 好
review.split_view          ❌ 避免下划线
reviewSplitView            ❌ 避免驼峰
```

**组织结构**：
```json
{
  "模块名": {
    "子功能": "翻译",
    "按钮": {
      "save": "保存",
      "cancel": "取消"
    }
  }
}
```

### 处理动态内容

**方式 1：字符串模板**
```typescript
// 不推荐：硬编码
const text = `Matched ${count} images`;

// 推荐：在翻译文件中使用占位符
// en.json: "matchedImages": "Matched {count} images"
// zh.json: "matchedImages": "匹配了 {count} 张图片"

const text = t("import.matchedImages").replace("{count}", String(count));
```

**方式 2：分离数字**
```typescript
// en.json: "matchedImages": "matched images"
// zh.json: "matchedImages": "已匹配图片"

<span>{count} {t("import.matchedImages")}</span>
```

## 🌐 Fallback 机制

如果翻译键不存在：

1. 尝试从当前语言查找
2. 如果找不到，尝试从英文查找
3. 如果仍然找不到，返回键名本身

```typescript
t("nonexistent.key")  // → "nonexistent.key"
```

## 📊 覆盖率

当前翻译覆盖率：

- **Review 页面**: 100% ✅
- **全屏查看器**: 100% ✅
- **Queue 页面**: 60% ⚠️ (待完善)
- **Projects 页面**: 60% ⚠️ (待完善)
- **Inference 页面**: 0% ❌ (待添加)

## 🚀 未来增强

### 计划支持的语言

- 🇯🇵 日文 (ja)
- 🇰🇷 韩文 (ko)
- 🇩🇪 德文 (de)
- 🇫🇷 法文 (fr)
- 🇪🇸 西班牙文 (es)

### 功能增强

- [ ] 自动翻译工具集成
- [ ] 翻译覆盖率报告
- [ ] 翻译缺失检测
- [ ] 日期/时间本地化
- [ ] 数字格式本地化
- [ ] 右到左 (RTL) 语言支持

## 🧪 测试

### 手动测试清单

- [x] 点击语言切换按钮
- [x] 语言成功切换
- [x] 刷新页面，语言保持
- [x] 清除 localStorage，使用浏览器语言
- [x] 所有翻译文本正确显示
- [x] 无控制台错误

### 浏览器兼容性

- ✅ Chrome 90+
- ✅ Edge 90+
- ✅ Firefox 88+
- ✅ Safari 14+

## 📚 相关文档

- [Review 快速上手](./review-quick-start.md)
- [全屏功能说明](./fullscreen-sync-viewer.md)
- [Code Review 报告](./code-review-synced-viewer.md)

---

**实现日期**: 2026-06-13  
**版本**: v1.0  
**状态**: ✅ 已完成并通过验证
