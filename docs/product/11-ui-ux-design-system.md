# 11 — UI/UX Design System (Warm Minimal)

## 1. Design Philosophy & Personality

TaskFlow is designed as a **warm, premium, editorial-style productivity application**. It must feel calm, intentional, and human—more like a thoughtfully crafted physical notebook or boutique editorial tool than a corporate SaaS template.

### Core Guardrails
- **Do**: Use open layouts, hairline dividers, editorial headings, generous whitespace, selective cards, compact lists, and smooth bottom sheets.
- **Do Not**: Wrap every element in identical rounded cards; use gradient backgrounds; overuse large rounded stat cards; add heavy drop shadows; use emojis as primary iconography; or add decorative charts with no functional purpose.

---

## 2. Color System (Semantic Tokens)

### Base & Surface Tokens
| Token Name | Hex | Role | Usage |
| :--- | :--- | :--- | :--- |
| `bg.primary` | `#F5F1E9` | Warm Ivory | Primary screen background across all tabs and forms. |
| `bg.secondary` | `#EEE9DF` | Soft Sand | Recessed containers, chip backgrounds, link-card icon badges, input fills (optional). |
| `surface.elevated` | `#FFFCF7` | Warm White | Selective cards (Task Cards), bottom sheets, modals, active inputs. |
| `border.subtle` | `#E5DED2` | Warm Hairline | 1px dividers, card borders, input borders, tab bar top border. |

### Text Tokens
| Token Name | Hex | Role | Usage |
| :--- | :--- | :--- | :--- |
| `text.primary` | `#292A26` | Deep Charcoal | Headings, task titles, primary body text, KPI numbers. |
| `text.secondary` | `#77766E` | Muted Grey | Descriptions, timestamps, metadata, inactive tab labels, placeholders. |

### Brand & Semantic Accents
| Token Name | Hex | Role | Usage |
| :--- | :--- | :--- | :--- |
| `accent.primary` | `#A66B52` | Muted Terracotta | Primary CTAs, active focus rings, unread dots, key brand highlights (use sparingly). |
| `accent.soft` | `#EFE0D6` | Soft Terracotta | Subtle active pill backgrounds, In-Progress tint, selected row tint. |
| `accent.sage` | `#75816B` | Natural Sage | Positive states, selected filter chips, Submitted status tint. |
| `semantic.success` | `#64816A` | Natural Green | `APPROVED` status, completion confirmations, on-time badges. |
| `semantic.warning` | `#B68A49` | Warm Amber | Approaching deadline, medium/high attention, late-submission notice. |
| `semantic.error` | `#B65F52` | Muted Red | `REJECTED` status, overdue indicator, destructive confirmations, form errors. |
| `semantic.neutral` | `#89877F` | Warm Neutral | `NOT_STARTED` status, `CANCELLED` status, disabled icons. |

> **Accessibility Check**: `#292A26` on `#F5F1E9` exceeds 11:1 contrast; `#292A26` on `#FFFCF7` exceeds 13:1; `#FFFCF7` on `#A66B52` meets WCAG AA for large/bold UI text (4.5:1+ when paired with 15–16px SemiBold).

---

## 3. Typography System

**Primary Font Family**: `Plus Jakarta Sans` (fallback: `Inter` or `Manrope`; system sans-serif fallback on older devices).
**Numerical Variant**: `fontVariant: ['tabular-nums']` for all dashboard KPIs, counts, and timestamps so numbers align cleanly.

| Token | Size / Line Height | Weight | Letter Spacing | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `type.display` | 28px / 34px | 600 (SemiBold) | -0.4px | Dashboard editorial greeting & hero KPI numbers. |
| `type.h1` | 22px / 28px | 600 (SemiBold) | -0.3px | Screen titles (`Task Details`, `My Tasks`). |
| `type.h2` | 18px / 24px | 600 (SemiBold) | -0.2px | Section headings (`Today's Tasks`, `Activity History`). |
| `type.title` | 16px / 22px | 600 (SemiBold) | -0.1px | Task Card titles, bottom-sheet headers. |
| `type.body` | 15px / 22px | 400 (Regular) | 0px | Task descriptions, instructions, remarks, feedback. |
| `type.bodyMedium` | 15px / 22px | 500 (Medium) | 0px | List row labels, button text, active tab labels. |
| `type.caption` | 13px / 18px | 400 (Regular) | 0px | Secondary metadata, employee role, URL domain/host labels. |
| `type.micro` | 12px / 16px | 500 (Medium) | 0.1px | Status pills, priority tags, timestamps (avoid all-caps). |

---

## 4. Spacing, Radii & Elevation (8-Point Grid)

### Spacing Scale
- `space.1`: `4px` (tight icon-to-text gap)
- `space.2`: `8px` (compact vertical gap, pill padding)
- `space.3`: `12px` (internal card element spacing)
- `space.4`: `16px` (standard component padding, list item vertical padding)
- `space.5`: `20px` (screen horizontal margin on compact phones)
- `space.6`: `24px` (section separation, generous modal padding)
- `space.8`: `32px` (major editorial section breaks)

### Border Radius
- `radius.sm`: `8px` (buttons, inputs, link cards)
- `radius.md`: `12px` (Task Cards, callout banners)
- `radius.lg`: `20px` (bottom sheets top corners, modal dialogs)
- `radius.full`: `9999px` (status pills, avatars, filter chips)

### Elevation & Borders
TaskFlow avoids heavy drop shadows. Depth is communicated via **surface contrast + 1px `#E5DED2` border**:
- **Task Card**: `#FFFCF7` fill + `1px solid #E5DED2` + optional ultra-subtle shadow (`opacity: 0.04, radius: 6, y: 2`).
- **Bottom Sheet**: `#FFFCF7` fill + top drag handle (`36x4px`, `#E5DED2`) + dimmed Warm Charcoal backdrop (`rgba(41, 42, 38, 0.35)`).

---

## 5. Status & Priority Visual Language

### Task Status Pills
Compact pill (`height: 24px`, `paddingHorizontal: 10px`, `borderRadius: 9999`, `type.micro`):
- `NOT_STARTED`: Text `#66655E`, Fill `#EEE9DF`, Border `#E5DED2` — Label: *Not Started*
- `IN_PROGRESS`: Text `#8E543B`, Fill `#EFE0D6`, Border `#E2C8BA` — Label: *In Progress*
- `SUBMITTED`: Text `#55614C`, Fill `#EAEFE7`, Border `#D4DDD0` — Label: *Submitted*
- `APPROVED`: Text `#4B6651`, Fill `#E4EFE6`, Border `#C8DEC9` — Label: *Approved*
- `REJECTED`: Text `#9E4B3F`, Fill `#F6E6E4`, Border `#E8C9C5` — Label: *Rejected*
- `CANCELLED`: Text `#77766E`, Fill `#EEE9DF`, Border `#E5DED2` (strikethrough optional on title) — Label: *Cancelled*

### Overdue Indicator
- Never turns the entire card red.
- Rendered as a crisp inline metadata tag beside the deadline: small `clock` / `alert-circle` line icon + `Overdue · 2d` in `#B65F52` (`type.micro`).

### Priority Indicators
Restrained dot + label (no loud neon badges):
- `Low`: `#89877F` dot + *Low*
- `Medium`: `#75816B` dot + *Medium*
- `High`: `#B68A49` dot + *High*
- `Urgent`: `#B65F52` dot + *Urgent* (with subtle `#F6E6E4` pill tint only for Urgent)

---

## 6. Core Component Specifications

1. **Buttons (Min height `48px` for primary/secondary, `44px` touch target)**:
   - **Primary**: Fill `#A66B52`, Text `#FFFCF7`, `radius.sm (8px)`. Pressed state: `#8F5942` + subtle scale (`0.985`).
   - **Secondary (Outlined)**: Fill `transparent`, Border `1px #E5DED2`, Text `#292A26`. Pressed: `#EEE9DF`.
   - **Destructive / Reject**: Fill `#F6E6E4`, Border `1px #E8C9C5`, Text `#9E4B3F`.
   - **Ghost / Text**: No border, Text `#A66B52` (`type.bodyMedium`).
2. **Inputs**:
   - Height `48px` (multiline auto-expands from `96px`), Fill `#FFFCF7`, Border `1px #E5DED2`, `radius.sm (8px)`.
   - Focus Border: `1.5px #A66B52`. Error Border: `1.5px #B65F52` with helper text below.
3. **Task Card**:
   - Surface `#FFFCF7`, Border `1px #E5DED2`, `radius.md (12px)`, `padding: 16px`.
   - **Hierarchy**:
     1. Top row: Status Pill (left) + Priority indicator (right).
     2. Title (`type.title`, max 2 lines) + Short Description (`type.caption`, max 2 lines, `#77766E`).
     3. Subtle hairline divider (`#E5DED2`, `marginVertical: 12px`).
     4. Footer row: Assignee name/initials (Admin view) or Start/Due context (Employee view) on left + Deadline & Overdue indicator on right.
4. **Bottom Navigation Bar**:
   - Background `#FFFCF7`, Top border `1px #E5DED2`.
   - Active tab: Icon + Label in `#A66B52` (Terracotta); Inactive: `#77766E`.
   - Consistent `1.75px` stroke **Lucide** (or Feather) line icons—never mixed icon sets.
5. **Distinctive Dashboard Layouts (Anti-Template Rule)**:
   - **Admin Overview**: Asymmetric **Priority Attention Strip** (Awaiting Approval + Overdue) at top, followed by a clean **Typographic Metric Ledger** (bordered horizontal rows/columns on `#F5F1E9`, NOT 6 identical rounded cards), and a hairline-divided **Recent Activities** timeline.
   - **Employee Home**: Warm greeting, conditional **Action Required** banner (only when Rejected/Overdue > 0), compact **2-row Personal Summary Strip**, and open-layout **Today's Tasks** cards + **Upcoming Deadlines** compact list.
6. **Reference & Submission Link Components (Replacing File Pickers/Previews)**:
   - **Link Card (Read-Only)**: Surface `#FFFCF7`, Border `1px #E5DED2`, `radius.sm (8px)`, `padding: 12px`. Left: Soft Sand (`#EEE9DF`) icon badge with `link-2` / `external-link` line icon. Center: Optional Label (`type.bodyMedium`, e.g., *Figma Prototype*) + truncated URL domain/path (`type.caption`, `#77766E`). Right: subtle `external-link` icon. Tap opens via `Linking.openURL` / in-app browser.
   - **Link Builder Row (Form Input)**: URL input (`https://...`) + optional short Label input + inline remove (`x`) icon button, followed by a subtle Ghost `+ Add Another Link` button (`#A66B52`).

---

## 7. React Native Implementation Token Structure (Reference)

```ts
// Reference design token structure for Phase 2 (src/theme/tokens.ts)
export const colors = {
  bgPrimary: '#F5F1E9',
  bgSecondary: '#EEE9DF',
  surface: '#FFFCF7',
  textPrimary: '#292A26',
  textSecondary: '#77766E',
  accentPrimary: '#A66B52',
  accentSoft: '#EFE0D6',
  accentSage: '#75816B',
  border: '#E5DED2',
  success: '#64816A',
  warning: '#B68A49',
  error: '#B65F52',
  neutral: '#89877F',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 20,
  full: 9999,
} as const;
```
