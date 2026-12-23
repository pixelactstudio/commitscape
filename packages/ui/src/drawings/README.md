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
| A repository as one strip (Files) | `FolderStrip` | `folders` (`id`, `name`, `lines`, `parts`: `id`, `name`, `lines`, `density`), `selected?`, `label`, `onSelect?`, `still?`, `width?` |

`layoutLand` (`@commitscape/ui/drawings/land`) is the pure layout Terrain uses; its input and
output are in `land.ts`.

## Drawings of time

Shared props, unless a row says otherwise:

- `label`: what the drawing says, in a sentence. It is the text alternative.
- `width`: the width before it is measured.
- `active`, `onHover`, `onSelect`: what is lit, so a list beside the drawing can follow and lead.
- `still`: no arrival animation.
- `start`: the ISO date of the first day, week or month of the series.

Every drawing that answers the pointer is one Tab stop: arrow keys move, Home and End jump,
Enter selects, Escape clears.

| Drawing | Its own props | What it draws |
|---|---|---|
| `Hills` | `rows`, `start`, `from`, `to`, `releases`, `amp`, `rowMin`, `maxRows`, `labelWidth`, `valueWidth`, `onWindow`, `monthly`, `emptyNote` | Commits a week, one row a folder, yours in blue |
| `HistoryStrip` | `weeks`, `start`, `from`, `to`, `onWindow`, `onDrag`, `inset`, `height` | All of history, with two handles that pick a Window |
| `River` | `people`, `start`, `from`, `to`, `height`, `labelWidth`, `period` | Who committed over time |
| `YearsOfCode` | `folders`, `years`, `andBefore`, `seam`, `height`, `labelWidth`, `minWidth` | Lines left, by folder and the year they were written |
| `AgeRows` | `folders`, `years`, `seam`, `onSelect` | The same on a phone, as rows |
| `CommitPeaks` | `commits`, `from`, `to`, `now`, `height` | Every commit of a young repository at its own moment, as tall as the lines it added |
| `Columns` | `weeks`, `mine`, `start`, `height`, `noun`, `many`, `titleOf` | A column a week, for eight commits a week or fewer (`fewEnoughForColumns`, `weeksOf`) |
| `SmallHill` | `days`, `per` (`day`, `week`, `month`), `mine`, `you`, `max`, `height`, `empty` | A sparkline for rows and tiles; `smallScale(rows)` gives a shared `max` |
| `Shoreline` | `repositories`, `start`, `ramp`, `amp`, `maxScale`, `head`, `emptyNote` | Your year, by repository |
| `Waits` | `items`, `height`, `max`, `empty`, `emptyNote`, `noun` | How long open things have waited |
| `OneMarkEach` | `count`, `size` | A mark for each thing, up to 2,000 marks |
| `Week` | `hours` (7 by 24), `peak`, `gap`, `every` | When in the week commits are made |
| `Tide` | `days`, `start`, `releases`, `height` | What gathers until a release takes it |
| `LifeLines` | `people`, `start`, `max`, `rowHeight`, `grid`, `window`, `beads`, `onWindow`, `quiet` | When each person was there; `lifeScale` gives a shared `max` |
| `ActiveBand` | `active`, `height` | How many were active in each month |
| `Arrivals` | `years`, `start`, `height`, `table` | The years people came, and who is still here |
| `Core` | `runs`, `parts`, `now`, `view`, `onView`, `height` | A file from its first line to its last, newer lines stronger |
| `Hotspots` | `files`, `height` | Files by commits and by lines |
| `HowFarApart` | `rows`, `names`, `labelWidth`, `valueWidth`, `rowHeight`, `pad`, `tickGap` | Repositories measured from the first one |
| `BackToBack` | `left`, `right`, `start`, `height`, `gap`, `pad` | Two sides over the same time |
| `WhatStillRuns` | `years`, `you`, `height`, `gap`, `widest` | Lines written each year and how many are left |
| `Languages` | `languages`, `years`, `height`, `legend` | Lines by language over the years; `languageTone` gives a language its colour |
| `SmallYear` | `posts`, `start`, `days`, `from`, `height`, `names` | One person's year, a mark a thing done |
| `Steps` | `steps` (`total` when `waits` is a sample), `labelWidth`, `rowHeight` | How long each step takes; under 520 wide the names stand over each hill |
| `Stems` | `marks` (`label`, `name`, `value`, `words`), `line` | One number a month, each a stem with its value |
| `ActivityDays` | `added`, `removed`, `start`, `from`, `to`, `releases`, `moments`, `note`, `noun`, `up`, `narrow` | Each day, added above the line and removed below; weeks or months over a long Window |
| `DayStrip` | `hours` | One day on a 24 hour line, a mark a commit |
| `YearSpine` | `days`, `start`, `shown`, `height`, `onSelect` | A year standing upright beside a list, to jump in time |
| `VitalSigns` | `signs`, `start` | The signs of Vitals over the months |
| `AmongAll` | `name`, `mine`, `all`, `starts`, `step`, `you`, `height` | One person's commits inside everybody's |
| `NotThere` | `shape` (`hills`, `river`, `strata`, `land`), `height` | What stands while a drawing is loading |
