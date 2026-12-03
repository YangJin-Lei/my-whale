---
name: pptx-design
description: High-craft presentation architecture, content-informed palettes, typography contrast, chart/image layout selection, and anti-AI aesthetics for my-whale PPTX decks.
---

# PPTX Design Skill

## 1. Visual & Color Discipline
- **Topic-Driven Palette**: Pick a theme that fits the subject—avoid defaulting blindly to corporate blue:
  - `ocean_pro`: Enterprise strategy, B2B tech, executive reviews
  - `tech_dark`: AI infrastructure, developer tools, hardware launches
  - `warm_creative`: Marketing, education, product storytelling, workshops
  - `academic_green`: Healthcare, sustainability, academic research, labs
  - `royal_purple`: Premium innovation, fintech, future roadmaps
  - `minimal_light`: Editorial briefs, design critiques, clean minimalist decks
- **60-30-10 Dominance**: 60–70% clean canvas/surface breathing room, 20–30% structured neutral surface, 10% primary/accent focal highlights.
- **Dark-Light Sandwich**: Keep slide 1 (`cover`) and final slide (`closing`) dark & immersive, and body slides crisp and high-contrast (or cohesive dark under `tech_dark`).

## 2. Anti-AI & Editorial Layout Rules (Strictly Enforced)
- **One Takeaway Per Slide**: Every slide anchors on one concrete claim, comparison, metric, or workflow—never vague generic topic labels.
- **Never End Slide Titles With Periods**: Write crisp insight headlines (`<= 14` CJK chars / concise English action headline) with no trailing `.` or `。`.
- **Never Center Body Paragraphs**: Keep prose, bullets, cards, and tables left-aligned; reserve centering strictly for `cover`, `closing`, or `quote`.
- **Strong Scale Contrast & Macro-Whitespace**: Target `>= 35%` open whitespace; pair bold headlines with compact structured blocks instead of dense walls of text.
- **No Monotonous Layouts**: Never repeat the same layout (especially plain `bullets`) across 2 consecutive body slides—rotate actively across `chart`, `image_text`, `cards`, `metrics`, `two_column`, `table`, `timeline`, `quote`, `custom`.
- **Zero Fluff Copy**: Keep `bullets` `<= 5` items per slide, each `<= 28` CJK chars using `短标题：具体事实或量化指标` format. No generic filler sentences.

## 3. Data Visualization & Image Pairing
- **Use `chart` for Quantitative Evidence**: Never wrap trend or distribution numbers inside plain text bullets when a chart communicates faster:
  - `bar` / `hbar`: Category or period comparisons
  - `line`: Time-series trends, growth curves, latency/error trajectories
  - `pie`: Budget, market share, or revenue mix (percentage composition)
  - Add 2–4 concise `bullets` alongside `chart` summarizing the "so what" insight.
- **Use `image_text` When Images Exist**: Whenever the user provides images in the session, embed relevant `fileId`s into `image_text` slides (`imagePosition`: `"right"` / `"left"` / `"top"`) with crisp captions and 3–4 supporting takeaways instead of describing photos only in text.
- **Coherent Closing & Notes**: End with clear next steps on `closing`, and provide 2–3 spoken, natural sentences in `notes` on every slide.
