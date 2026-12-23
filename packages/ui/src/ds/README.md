# The design system

Every component of the Figma page Components, imported from `@commitscape/ui/ds`. Each group has a story (`*.gallery.tsx`) that the Design workflow shoots in both themes.

## Composing a page

A page stands in `Frame`, opens with `PageBar`, and is one sheet divided by lines into `Pane`s.

```tsx
import { Frame, PageBar, Pane, PaneHeader, SideColumn, useSiteParts } from "@commitscape/ui/ds";

<Frame nav={nav}>
  <PageBar title="Releases" actions={<Button>Compare</Button>} />
  <SideColumn aside={<Pane>…</Pane>}>
    <Pane labelledBy="lead">
      <PaneHeader lead id="lead" title="A release every 23 days" note="Releases in 12 months." />
    </Pane>
  </SideColumn>
</Frame>;
```

A Report's page does not write `Frame` itself: `Workspace` (in `App.tsx`) builds the sidebar, the Window and the page bar, and a screen returns only its panes. The person and organisation pages use `YouSpace` in the Site, which does the same. What every frame shares (Home, you, your repositories, Search) comes from the Site through `useSiteParts`.

| Frame | What it is |
|---|---|
| `Frame` | Sidebar, rail or phone bar by width, and the raised sheet; all drawn by the server |
| `PageBar` | The page's one `h1`, a crumb, view tabs and actions |
| `Pane`, `PaneRow`, `SideColumn` | Parts of the sheet: stacked, side by side, or with a 340 column |
| `WindowControl` | The Window button with its menu, or the sheet on a phone |
| `PageLoading`, `PageFailed` | A page that is still coming, or could not be read |
| `ToastHost`, `useNotify` | One toast at the bottom |
| `Sidebar`, `Rail`, `PhoneNav`, `Allowance` | The parts `Frame` is made of |

## Components

| Component | What it is |
|---|---|
| `Button`, `IconButton` | Primary (one a page), secondary, tertiary, harm; a link when given `href` |
| `Switch`, `Checkbox`, `Option`, `PhoneOption` | On or off, picked or not, one of a few with its reason |
| `SearchField`, `TextField`, `AddressField`, `PhoneField` | Typing |
| `Filter`, `Choice`, `PhoneChoice`, `PersonChip` | Narrowing and switching views |
| `ViewTab`, `PhoneTab`, `Crumb` | Views of a page and the way back |
| `SidebarItem`, `RailPlace`, `PhonePlace`, `Switcher`, `PhoneBar` | Navigation |
| `WindowButton`, `WindowMenu` | Choosing the Window |
| `RepositoryTile` | A repository's year as a small hill; `null` is no Report yet |
| `Person`, `Avatar`, `Presence`, `Size`, `Checks`, `ChangeMark`, `Label`, `Path` | Marks in rows |
| `Key`, `Shortcut`, `Command`, `ChartTooltip`, `Swatch` | Around drawings and text |
| `Metric`, `PhoneMetric`, `PaneHeader`, `Fact`, `Finding` | What a pane says |
| `NeedRow`, `FeedRow`, `PullRow`, `CommitRow`, `ReleaseRow`, `PackageRow`, `GroupHeader`, `Step`, `CodeLine` | Rows; `PhoneRow` and `PhonePullRow` on a phone |
| `MenuItem`, `PaletteRow`, `DialogHeader`, `DialogFooter`, `PhoneSheetHead`, `Toast` | Menus, search and dialogs |
| `Modal`, `Menu`, `KeysDialog` | A dialog (a sheet on a phone), a menu with its letters, and the list `?` opens |
| `Notice`, `NoMatch`, `SkeletonRow`, `NotReadYet` | Conditions |
| `WhatIsThis`, `ReasonToSignIn`, `PinToggle` | Without an account, and pinning |

## Rules

- Colour and type come from the tokens (`bg-surface-sheet`, `text-secondary`, `type-body-14`); never a raw hex.
- A row is opened by its `Stretch` link, so its other controls still work.
- States are variants: `hov:`, `focused:` and `opened:` also take `data-preview`, which the stories use.
- Keys are in one place, `keyboard.ts`, and `Frame` listens: `/` and Ctrl K search, J and K move between rows, E presses the focused row's `data-key="e"` and the next row takes the focus, F goes to the list's `SearchField`, `?` lists the keys. A row is a `data-row`, or any row that opens by its `Stretch` link. A page adds its own keys with `useShortcuts`.
- Numbers: in full in sentences and tables, `short()` where room is short.
