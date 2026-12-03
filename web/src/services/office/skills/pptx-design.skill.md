---
name: pptx-design
description: Adaptive, user-intent-first presentation design playbook covering scenario routing, bespoke color/style recipes, layout diversity, custom grid compositions, charts, images, and editorial copywriting.
---

# PPTX Design Skill

## 0. Priority Contract (User Intent First)
1. **Explicit User Overrides Win**: If the user specifies a visual style, light/dark preference, color palette, slide count, detail level, exact layout, outline, alignment, or requests omitting cover/agenda/closing slides, follow the user's request unconditionally—even when it differs from any default guideline below.
2. **Smart Defaults When Unspecified**: Apply the playbooks below only to decisions the user left open.
3. **Output Language**: Always write slide titles, body copy, labels, and speaker notes in the user's language.

## 1. Adaptive Scenario Routing
Choose narrative flow and visual tone to fit the topic instead of forcing every deck into a corporate pitch mold:
- **Executive / Strategy / Business Pitch**: Pyramid conclusion-first structure; open with key takeaway, back with `metrics`, `chart`, `two_column` comparisons, and quantified ROI.
- **Course Summary / Workshop / Practical Reflection**: Warm editorial tone (`warm_creative` or Warm Paper `style`), emphasize `image_text` for real photos/screenshots + structured `cards` or `timeline`; avoid artificial business KPIs.
- **Academic / Research Defense**: High-clarity light or `academic_green` palette; structured arc (Context & Gap → Method/Architecture → Experimental Results via `table` / `chart` → Key Findings & Future Work).
- **Technical Architecture / Product Launch**: Crisp contrast (`minimal_light` or `tech_dark`); favor `custom` layered diagrams, `chart` benchmarks, and concise `two_column` trade-offs.
- **Detailed / Reading Deck**: When the user asks for comprehensive notes or self-contained reading slides, relax brevity ceilings and organize dense points cleanly across `two_column`, `cards`, or `table` without dropping user facts.
- **Short Briefs (2–5 slides)**: Skip filler `agenda` or generic `closing` slides unless asked; devote every slide to substance.

## 2. Palette & Bespoke `style` Recipes
Never default blindly to generic blue. Pick a base `theme` OR craft a tailored palette via per-slide `style` (`bgColor`, `surfaceColor`, `primaryColor`, `accentColor`, `textColor`, `mutedColor`, `borderColor`, `cardStyle: "soft"|"solid"|"outlined"|"minimal"`):
- **Built-in Themes**:
  - `ocean_pro`: Enterprise strategy & B2B reviews
  - `tech_dark`: AI infrastructure, developer tooling, hardware
  - `warm_creative`: Education, storytelling, creative workshops
  - `academic_green`: Medical, bio, sustainability, academic research
  - `royal_purple`: Innovation, fintech, forward-looking roadmaps
  - `minimal_light`: Editorial briefs, design critiques, clean minimalist decks
- **Bespoke `style` Recipes** (6-char uppercase HEX without `#`; keep consistent across body slides):
  - *Warm Editorial Paper*: `bgColor:"FAF6F0", surfaceColor:"FFFFFF", primaryColor:"C85A17", accentColor:"0F766E", textColor:"2C1E14", mutedColor:"6B5B4D", borderColor:"E6DDD0", cardStyle:"soft"`
  - *Editorial Monochrome*: `bgColor:"FFFFFF", surfaceColor:"F4F4F5", primaryColor:"18181B", accentColor:"2563EB", textColor:"18181B", cardStyle:"soft"`
  - *Healthcare / Bio Mint*: `bgColor:"F7FCF9", surfaceColor:"FFFFFF", primaryColor:"0F766E", accentColor:"059669", textColor:"0F172A", cardStyle:"outlined"`
  - *Formal Crimson*: `bgColor:"FFFDFB", surfaceColor:"FFFFFF", primaryColor:"B91C1C", accentColor:"D97706", textColor:"1C1917", cardStyle:"solid"`
  - *Deep Tech Midnight*: `bgColor:"0B1120", surfaceColor:"111C33", primaryColor:"38BDF8", accentColor:"818CF8", textColor:"F1F5F9", mutedColor:"94A3B8", borderColor:"1E293B", cardStyle:"solid"`
- **Dominance & Contrast**: Apply 60-30-10 balance (60–70% open canvas, 20–30% neutral cards/surfaces, 10% primary/accent focal points). Default to dark `cover`/`closing` + clean light body ONLY when the user has not requested an all-light or all-dark look.

## 3. Layout Diversity & `custom` Grid Recipes
When the user doesn't specify layouts, vary visual structure actively so consecutive body slides feel purposeful rather than monotonous (`bullets` back-to-back < 2 unless requested):
- **Quantitative Evidence → `chart`**: Use `bar`/`hbar` for category comparison, `line` for trends over time, `pie` for share/mix—paired with 2–4 concise `bullets` explaining the takeaway.
- **Session Media → `image_text`**: Whenever relevant user images exist in the session, embed their `fileId` (`imagePosition: "right"|"left"|"top"`) with short captions alongside structured `cards` or `bullets`.
- **Comparisons / Process / Insight**: Use `two_column`, `cards` (3–6 items), `metrics` (2–4 KPI numbers), `table` (concise matrix), `timeline` (milestones), or `quote` (anchor thesis).
- **Asymmetric Composition → `custom` Canvas** (`x,y,w,h` are non-overlapping 0–100% bounds of the content area; keep >=3% gutter):
  1. *62 / 34 Insight Split*: Main `list` (`x:0,y:0,w:62,h:100`) + top `stat` (`x:66,y:0,w:34,h:46`) + bottom `callout` (`x:66,y:52,w:34,h:48`).
  2. *Top KPI Strip + 3 Pillars*: 3 top `stat` blocks (`w:31,h:34` at `x:0,34,69,y:0`) + 3 bottom `card` blocks (`w:31,h:60` at `x:0,34,69,y:40`).
  3. *2×2 Quadrant Matrix*: 4 `card` blocks of `w:48,h:46` at `(0,0)`, `(52,0)`, `(0,52)`, `(52,52)`.
  4. *3-Tier Stack*: 3 full-width `callout`/`card` bars (`w:100,h:28` at `y:0`, `y:36`, `y:72`).

## 4. Editorial Copywriting & Polish Defaults
- **Insight Headlines**: State the conclusion, not the category—never append trailing `.` or `。` to titles (`<= 14` CJK chars / 8 words by default unless detail requested).
  - *Weak*: `系统性能测试情况。` → *Strong*: `KV 前缀缓存使首字延迟降低 42%`
- **Scannable Body Copy**: Left-align lists, cards, and paragraphs (center only `cover`, `closing`, or `quote`). Prefer `短标题：具体事实与数据` over vague prose paragraphs. Preserve >= 35% open whitespace unless the user requests a dense handout.
- **Speaker Notes**: Include 2–3 natural spoken sentences in `notes` per slide covering context or transition cues not printed verbatim on the slide.
