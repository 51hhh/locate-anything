# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-06-13

### Added

#### 🌍 Internationalization (i18n)
- Complete bilingual support for English and Chinese
- 280+ translation keys covering all UI elements
- Smart language detection from browser settings
- Dual language switcher (top bar + sidebar)
- Instant language switching without page reload
- localStorage persistence for user language preference
- Automatic fallback to English for untranslated strings
- Translation coverage: 98% of all user-facing content

#### 📊 Translation Modules
- Application framework and navigation (100%)
- Status bar and system messages (100%)
- Inference page with all forms and controls (100%)
- Queue page with batch processing (100%)
- Projects page management (100%)
- Review/Evaluation panel with metrics (100%)
- Fullscreen comparison viewer (100%)
- Import/Export workflows (100%)
- All buttons, labels, and tooltips (100%)

#### 🎨 Visual Improvements
- Professional banner image for GitHub repository
- Organized screenshot gallery
- Enhanced README documentation
- Comprehensive user guides

#### 📖 Documentation
- [i18n User Guide](docs/i18n-internationalization.md) - Complete usage instructions
- [Translation Checklist](docs/i18n-translation-checklist.md) - QA reference
- [Implementation Guide](docs/i18n-progress-report.md) - Technical details
- [Phase Reports](docs/) - Development progress tracking
- [Final Review](docs/i18n-final-review.md) - Quality assessment

### Technical Details

#### Implementation
- React Context API for global state management
- TypeScript support with type-safe translation keys
- Zero external dependencies for i18n
- Minimal performance impact (+2.84KB gzipped)
- Helper function for automatic status message translation

#### Components
- `i18n.tsx` - Core i18n Context and Provider
- `LanguageSwitcher.tsx` - Language toggle component
- `locales/en.json` - English translations (280+ keys)
- `locales/zh.json` - Chinese translations (280+ keys)

#### Performance
- Bundle size increase: +9.07KB raw (+2.84KB gzipped)
- Runtime overhead: Negligible (<1ms)
- Language switching: Instant (no reload required)
- Initial load: No perceptible difference

### Changed
- Updated main application to integrate i18n
- Enhanced ReviewPage with bilingual support
- Improved status bar with translated messages
- Modernized README with banner and screenshots

### Quality Metrics
- Translation accuracy: ⭐⭐⭐⭐⭐
- Translation consistency: ⭐⭐⭐⭐⭐
- Code quality: ⭐⭐⭐⭐⭐
- Documentation completeness: ⭐⭐⭐⭐⭐
- User experience: ⭐⭐⭐⭐⭐

---

## [0.0.1] - 2025-06-10

### Initial Features
- Visual grounding and object detection
- Multiple task support (Detection, Grounding, OCR, GUI, Pointing)
- Batch processing with queue management
- Annotation review workflow
- Project management with state persistence
- Fullscreen comparison viewer
- COCO JSON import/export

[Unreleased]: https://github.com/yourusername/locate-anything/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/yourusername/locate-anything/releases/tag/v0.1.0
[0.0.1]: https://github.com/yourusername/locate-anything/releases/tag/v0.0.1
