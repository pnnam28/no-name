# MOBILE-DESIGN.md — `no-name` (vivu)

## App Read
```text
APP READ: calm local-first travel journal for everyday travelers, cozy tactile clay
language, clean and easy to understand without clutter.
platforms: iOS first-class · Android first-class · web best-effort
posture: unified-brand (one warm look across platforms, native navigation chrome)
```

Core principles: **clean · easy to use · easy to understand · not overwhelming**.

## Dials (Cozy Cute Clay)
- `DESIGN_EXPRESSION: 6` (warm cream stone, pillowy radii, tactile 3.5px bottom-lip buttons, original transparent matte 3D clay spot art)
- `MOTION_INTENSITY: 4` (soft bouncy press spring on `MotionPressable`, Polaroid print + flash Welcome animation; honors `ReduceMotion.System`)
- `VISUAL_DENSITY: 3` (airy spacing, clear hierarchy, 2-column aspect-ratio masonry memory grid in Trip Detail)

## Light & Dark Mode
- `app.config.js` sets `userInterfaceStyle: 'automatic'`, warm cream splash `#F8F2E8`, and `ios.icon: './assets/images/icon.png'`.
- `ThemePreferenceProvider` (`src/theme/ThemePreferenceProvider.tsx`) stores the user's choice (`system` / `light` / `dark`) via `expo-secure-store` (or `localStorage` on web).
- Switch anytime from **Map → Tools (`Light` / `Dark`)** or **Profile → Appearance (`Auto · Light · Dark`)**.

## Design System — Cozy Cute Clay (Warm Terracotta)
Source files:
- Semantic tokens: [`src/theme/tokens.ts`](src/theme/tokens.ts)
- Legacy map: [`src/constants/theme.ts`](src/constants/theme.ts)
- Hooks: [`src/hooks/use-theme.ts`](src/hooks/use-theme.ts) (`useTheme()`, `useThemeTokens()`, `useResolvedThemeMode()`)

### Color Tokens
| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#F8F2E8` | `#1B1917` | Warm cream / espresso-moss canvas |
| `surface` | `#FFFDF9` | `#26221E` | Cards, sheets, circular medallions |
| `surface_subtle` | `#F1E8DA` | `#322C27` | Secondary fills, chips, inputs |
| `text_primary` | `#2B241F` | `#F7F1E8` | Headings and primary labels |
| `text_muted` | `#75685D` | `#B0A396` | Helper text, dates, inactive labels |
| `border` | `#E8DCCB` | `#3D352E` | Subtle card definition |
| `accent` | `#D46D44` | `#E68A62` | **One primary accent** (terracotta) |
| `accent_lip` | `#AD4F2C` | `#B55B36` | Tactile 3.5px bottom lip on CTAs |
| `accent_ink` | `#FFFFFF` | `#21140E` | Text/icon on accent surfaces |
| `accent_soft` | `#FBE5DA` | `#422A1F` | Selected tab / halo tint |
| `success` | `#537356` | `#89B38C` | Sage green (sync/active status) |
| `success_soft` | `#E3EFE1` | `#223124` | Soft status badge fill |
| `destructive` | `#C24141` | `#E87373` | Delete and sign-out danger actions |
| `destructive_soft` | `#FAE6E4` | `#3B2020` | Soft danger fill |

### Typography, Shapes & Elevation
- **Type:** `Nunito` for display/headings/labels/tabs; system sans for body/captions/notes. `font_scale_bounds`: `chrome: 1.35`, `body: 1.6`.
- **Radius lock:** `chip: 999`, `input: 16`, `button: 22`, `card: 24`, `sheet: 28`, `full: 999`.
- **Motion:** `MotionPressable` bouncy spring (`scale: 0.955`, `damping: 14, stiffness: 320`); `GlobeBackdrop` runs a grounded flash burst + looping Polaroid print/drop + lens sheen (all honoring `ReduceMotion.System`).

## Original Matte Clay Assets & App Icons
Spot illustrations in `assets/images/clay/` (transparent 512x512 PNGs, original designs):
- `hero-globe.png` — Instant camera with 3D world-globe lens, sage map, hills print
- `camera-base.png` — Clean trimmed camera body for the looping Polaroid print animation
- `map-spot.png` — Map tab compact card fallback & Trips cover
- `camera-spot.png` — Trip Detail empty memories & Trips cover
- `journal-spot.png` — Trips empty state, Updates empty state & Trips cover

Launcher icons & splash in `assets/images/` (generated from the full-res camera-globe hero):
- `icon.png` (1024x1024 opaque `#F5E9D8`), `android-icon-foreground.png`, `android-icon-background.png`, `android-icon-monochrome.png`, `splash-icon.png`, `favicon.png`.

## Completed Work
- **Phase 1 (Complete):** Semantic tokens, `useThemeTokens()`, `app.config.js` `automatic` + warm splash, baseline files.
- **Phase 2 (Complete):** `GestureHandlerRootView`, dynamic Light/Dark `ThemeProvider` & `StatusBar`, full Cozy Cute Clay restyle across auth, onboarding, tabs, Map, Camera, Trips, Trip Detail, Trip Form, Memory Editor, Updates, Profile, and shared UI kit. Zero emoji chrome.
- **In-app Theme Switcher (Complete):** `ThemePreferenceProvider` with saved `Auto · Light · Dark` in Profile and quick `Light / Dark` toggle in Map → Tools.
- **Trip Bar Gesture Fix (Complete):** 44pt+ grab zone, live Reanimated `translateY` drag, `onPanResponderTerminationRequest: () => false`, `Expanded -> Compact -> Hidden` step transitions, removed `Viewing:` top bar.
- **Trips & Trip Detail (Complete):** `TripListScreen` uses `FlatList` with clay covers; `TripDetailScreen` uses a 2-column aspect-ratio masonry memory grid and top-right `Edit` header button.
- **Brand Assets & Welcome Animation (Complete):** Camera-globe hero, full iOS/Android/Splash/Favicon icon set, looping Polaroid print + flash + lens sheen animation on `WelcomeScreen`.
- **Showcase PDF:** `/home/annguyen/Downloads/no-name-design-showcase.pdf` (9 pages, updated with Dark Welcome screenshot and camera-globe hero).

## Open Polish & Approval-Gated Items
- **Map header contrast in Dark mode:** Add a subtle pill backdrop behind `no-name •` over bright map tiles.
- **Camera top-right button label:** Confirm whether `⇄ Back` should say `⇄ Flip`.
- **Phase 3 (Optional):** Reusable skeleton loaders for async lists/media.
- **Phase 6 (Approval-gated):** Remove dead starter `src/app/explore.tsx` and unused `src/components/app-tabs.tsx`; hold `friends.tsx` outside `(tabs)/`; convert `ProfileHome` sheet/onboarding to Expo Router routes.
- **Unverified on device:** Native launcher icon crop/splash after rebuild, final flash/Polaroid pixel alignment, and Map Dark header readability.
