# UI Registry

This file is maintained by `/imprint`. It records only reusable visual patterns grounded in the existing app. No brand identity is claimed beyond the foundation styles already implemented.

## Product design direction (from `project-overview.md`, Feature 4)
- Modern B2B SaaS dashboard: clear sidebar navigation, restrained neutral surfaces, readable data density, strong task status/priority cues, responsive board layouts. Dribbble references are inspiration only, not assets to copy.

## Design tokens (observed in `apps/web/src/styles/index.css`)
- Dark-first violet surfaces: `canvas #0e0e12`, `sidebar #141419`, `surface #191920`, `elevated #212129`, `surface-muted #262630`.
- Text/borders: `ink #f4f4f5`, `muted #a1a1aa`, `subtle #71717a`, `line #2e2e38`, `line-strong #3b3b48`.
- Brand/semantic: `brand #a78bfa` (accent/focus), `brand-strong #7c3aed` (filled CTAs), `brand-soft #2a2140`; semantic `success/info/warning/danger` with matching `*-soft` tints for dark surfaces.
- Status badge variants: `neutral`, `info`, `success`, `warning`, `danger` (semantic token pairs; no hardcoded light palette classes).
- Typography: Inter → system sans stack; `text-xs/sm/base` for dense data, `text-2xl/3xl/4xl/5xl` for headings.
- Radius/shadow: `rounded-lg` controls, `rounded-xl` cards/dialogs, subtle inset ring + dark shadow on surfaces, stronger shadow on elevated dialogs.
- Global: dark `color-scheme`, violet `focus-visible` outline, dark select/option + date-picker treatment, subtle canvas radial glow, reduced-motion media query, antialiased body.

## Layout patterns (observed)
- Public layout: sticky translucent header with `Brand`, secondary nav link, primary "Open app" action; centered `max-w-6xl` content; dark footer.
- App shell: skip link, fixed mobile sidebar with scrim button and `Escape` to close, static `lg` sidebar with violet glow/active nav tint, sticky translucent header with workspace label and account dropdown, `max-w-6xl` main content.
- Page headers: title + supporting description, optional right-aligned action (e.g. `SetupCommandsDialog`).
- Responsive: mobile-first flex/grid; `sm`, `lg` breakpoints; sidebar collapses below `lg`.

## Component conventions (observed)
- `Button` (`cva` variants `primary|secondary|ghost|danger`, sizes `sm|md|lg|icon`, `isLoading` sets disabled + `aria-busy`).
- `Badge` semantic variants for status/priority cues.
- `Card` family: `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
- `Input`, `Skeleton`, `PageState` (`LoadingState`, `ErrorState` with retry, `EmptyState` with optional action).
- `Dialog` and `DropdownMenu` wrap Radix primitives with portal, overlay, focus styles, titles/descriptions, and close controls.
- `cn()` uses `clsx` + `tailwind-merge`. Variant constants live in `button-variants.ts` / `badge-variants.ts` so primitive files export only components (Fast Refresh).

## Reference components
- `apps/web/src/pages/landing-page.tsx` — hero, value cards, shipped-so-far card.
- `apps/web/src/pages/dashboard-page.tsx` — workspace CTA, ready-capabilities list, quick links, API status card.
- `apps/web/src/features/foundation/api-status-card.tsx` — TanStack Query loading/error/success states with retry.
- `apps/web/src/features/foundation/setup-commands-dialog.tsx` — copyable command list with toasts.

## Known inconsistencies / follow-ups
- Status/priority cues use semantic `Badge` variants and small status-color dots; keep extending tokens/variants rather than adding hardcoded palette classes.
- Vite build emits a >500 kB chunk advisory; consider route-level lazy loading when feature pages grow.
- Visual refresh was not manually verified in a browser by the agent; run a quick dark-theme pass for contrast/focus/overflow on key pages.
