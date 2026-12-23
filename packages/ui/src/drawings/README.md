# Drawings

Data in, picture out. They know nothing of the Report, queries or routes. Colours are tokens,
geometry is pure TypeScript with tests, and every drawing is one Tab stop with arrow keys inside,
says the same under the pointer and a held finger, and has its contents as words.

## Land

| Drawing | Component | Props |
|---|---|---|
| Files as land (Terrain still, Cards, one island on a phone) | `FilesLand` | `files` (`LandFile[]`: `id`, `folder`, `region?`, `lines`, `born?`, `deleted?`), `height`, `width?`, `label`, `tone(column, land)`, `flat?`, `describe(column, land)`, `names?(island, land)`, `nameSize?`, `layout?` (`aspect`, `gap`, `turn`, `tallest`), `land?` (from a worker), `pins?`, `keep?`, `top?`, `bottom?`, `rise?`, `maxCell?`, `active?` (a file), `activeFolder?`, `onActive?`, `onSelect?`, `still?`, `text?` |
| Somebody taken away (Risk) | `TakenAway` | `files`, `standing(file)` (`stays`, `goes`, `none`), `height`, `width?`, `label`, `named?` (lines from which a folder says its loss), `onSelect?` |
| One pull request's land | `PullLand` | `files` (`LandFile` + `name`, `changed?`, `mine?`, `pin?`), `height`, `width?`, `label`, `onSelect?` |
| Islands of a year | `YearIslands` | `repos` (`name`, `days` of 364 counts), `end` (day of the last count), `label`, `height`, `width?`, `you?`, `names?`, `still?`, `onSelect?` |
| Who looks after what | `Estate` | `projects` (`name`, `lines`, `changes`, `owners`), `height`, `width?`, `label`, `onSelect?` |
| Drift (Branches) | `Drift` | `branches` (`name`, `ahead`, `days`, `state`, `mine?`), `height`, `width?`, `down?` (under 560 wide by itself), `label`, `words?`, `zones?`, `seed?`, `active?`, `onActive?`, `onSelect?`, `describe?` |
| Terraces (Dependencies) | `Terraces` | `packages` (`name`, `level`, `priority`, `production`, `days`), `width?`, `label`, `active?`, `onActive?`, `onSelect?`, `describe?` |
| Rings (a person's years) | `Rings` | `years` (`year`, `total`, `days`), `size`, `tone?` (`amount`, `you`, `ink`), `months?`, `label`, `active?`, `onActive?`, `onSelect?`, `still?` |
| Hills between sections of the landing page | `HillEdge` | `weeks`, `height`, `front?`, `back?`, `crest?`, `label?` |
| A repository's small picture | `RepoPicture` | `weeks` (or `null` before a first read), `size?`, `label?` |

`layoutLand` (`@commitscape/ui/drawings/land`) is the pure layout Terrain uses; its input and
output are in `land.ts`.
