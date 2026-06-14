# Contributing to LocateAnything

Thank you for your interest in contributing to LocateAnything! This document provides guidelines and instructions for contributing to the project.

English | [简体中文](CONTRIBUTING_zh.md)

## 🎯 Ways to Contribute

- 🐛 Report bugs and issues
- 💡 Suggest new features or improvements
- 📝 Improve documentation
- 🌍 Add translations for new languages
- 🔧 Submit bug fixes
- ✨ Implement new features
- 🧪 Add or improve tests

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ and npm/yarn/pnpm
- Python 3.10+ (for inference server)
- Git
- Basic knowledge of React and TypeScript

### Development Setup

1. **Fork and Clone**
   ```bash
   git clone https://github.com/yourusername/locate-anything.git
   cd locate-anything
   ```

2. **Install Dependencies**
   ```bash
   cd client
   npm install
   ```

3. **Start Development Server**
   ```bash
   npm run dev
   ```

4. **Run Type Checking**
   ```bash
   npm run typecheck
   ```

## 📋 Development Workflow

### 1. Create a Branch

```bash
git checkout -b feature/your-feature-name
# or
git checkout -b fix/bug-description
```

Branch naming conventions:
- `feature/` - New features
- `fix/` - Bug fixes
- `docs/` - Documentation updates
- `refactor/` - Code refactoring
- `test/` - Test additions/improvements
- `i18n/` - Translation updates

### 2. Make Your Changes

- Write clean, readable code
- Follow existing code style
- Add comments for complex logic
- Update documentation if needed
- Add translations for new UI strings

### 3. Test Your Changes

```bash
# Type checking
npm run typecheck

# Build
npm run build

# Manual testing
npm run dev
```

### 4. Commit Your Changes

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```bash
git commit -m "feat: add new detection mode"
git commit -m "fix: resolve inference timeout issue"
git commit -m "docs: update API documentation"
git commit -m "i18n: add Japanese translations"
```

### 5. Push and Create PR

```bash
git push origin feature/your-feature-name
```

Then create a Pull Request on GitHub.

## 📝 Code Style Guidelines

### TypeScript/React

- Use TypeScript for all new code
- Use functional components with hooks
- Prefer `const` over `let`
- Use meaningful variable names
- Add JSDoc comments for public APIs
- Follow existing file structure

**Example:**
```typescript
/**
 * Translates a status message to the current locale
 * @param status - The status message key
 * @returns Translated status message
 */
function translateStatus(status: string): string {
  const { t } = useI18n();
  return t(`status.${status}`);
}
```

### CSS

- Use existing CSS classes when possible
- Follow BEM naming convention
- Keep specificity low
- Use CSS variables for colors
- Mobile-first responsive design

### File Organization

```
client/src/
├── components/          # Reusable UI components
├── pages/              # Page-level components
├── hooks/              # Custom React hooks
├── utils/              # Utility functions
├── types/              # TypeScript type definitions
├── locales/            # Translation files
└── styles.css          # Global styles
```

## 🌍 Adding Translations

### 1. Update Translation Files

Add keys to both `en.json` and your language file:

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

### 2. Use in Components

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

### 3. Translation Guidelines

- Keep translations concise
- Use consistent terminology
- Test in both languages
- Update documentation
- Check for truncation in UI

## 🐛 Reporting Bugs

When reporting bugs, please include:

1. **Description** - Clear description of the issue
2. **Steps to Reproduce** - Detailed steps to reproduce the bug
3. **Expected Behavior** - What you expected to happen
4. **Actual Behavior** - What actually happened
5. **Environment**
   - OS and version
   - Browser and version
   - Node.js version
   - LocateAnything version
6. **Screenshots** - If applicable
7. **Console Errors** - Any error messages

**Template:**
```markdown
### Description
Brief description of the bug

### Steps to Reproduce
1. Go to '...'
2. Click on '...'
3. Scroll down to '...'
4. See error

### Expected Behavior
What should happen

### Actual Behavior
What actually happens

### Environment
- OS: Ubuntu 22.04
- Browser: Chrome 120
- Node.js: 18.17.0
- Version: 0.1.0

### Screenshots
[If applicable]

### Console Errors
```
Error message here
```
```

## 💡 Suggesting Features

When suggesting features, please include:

1. **Use Case** - Why is this feature needed?
2. **Description** - Detailed description of the feature
3. **Mockups** - UI mockups if applicable
4. **Alternatives** - Alternative solutions considered
5. **Additional Context** - Any other relevant information

## 🔍 Code Review Process

### What We Look For

- ✅ Code quality and readability
- ✅ Test coverage (if applicable)
- ✅ Documentation updates
- ✅ Translation completeness
- ✅ No breaking changes (without discussion)
- ✅ Follows project conventions
- ✅ Performance considerations

### Review Timeline

- Small fixes: 1-2 days
- Features: 3-7 days
- Large changes: 1-2 weeks

## 📦 Pull Request Guidelines

### PR Title

Follow Conventional Commits format:
- `feat: add new feature`
- `fix: resolve bug`
- `docs: update documentation`
- `i18n: add translations`

### PR Description

Include:
```markdown
## Changes
- List of changes made

## Testing
- How to test these changes

## Screenshots
- Before/after screenshots (if UI changes)

## Checklist
- [ ] Code compiles without errors
- [ ] Tests added/updated (if applicable)
- [ ] Documentation updated
- [ ] Translations added (if new UI strings)
- [ ] No breaking changes (or discussed)
```

### Before Submitting

- [ ] Run `npm run typecheck` - no errors
- [ ] Run `npm run build` - builds successfully
- [ ] Test manually in browser
- [ ] Update translations if needed
- [ ] Update documentation
- [ ] Write clear commit messages

## 🎨 Design Guidelines

- Follow existing UI patterns
- Use Cloudflare Kumo components
- Maintain dark theme aesthetic
- Use orange (#f48120) for accents
- Ensure mobile responsiveness
- Test with keyboard navigation
- Verify screen reader compatibility

## 📄 License

By contributing, you agree that your contributions will be licensed under the MIT License.

## 🙏 Questions?

- 💬 GitHub Discussions - General questions
- 🐛 GitHub Issues - Bug reports and feature requests
- 📧 Email - For sensitive issues

## 🌟 Recognition

Contributors will be recognized in:
- README acknowledgments
- Release notes
- Project credits

Thank you for contributing to LocateAnything! 🎉
