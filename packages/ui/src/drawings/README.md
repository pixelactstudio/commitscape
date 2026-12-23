# Drawings

React SVG drawings. Each takes plain data, measures its own width (`width` is what the server
draws it at), and colours itself only from tokens. Geometry is in `<name>Layout.ts`, with no React.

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
| `Hills` | `rows`, `start`, `from`, `to`, `releases`, `amp`, `rowMin`, `maxRows`, `labelWidth`, `valueWidth`, `onWindow`, `emptyNote` | Commits a week, one row a folder, yours in blue |
| `HistoryStrip` | `weeks`, `start`, `from`, `to`, `onWindow`, `onDrag`, `inset`, `height` | All of history, with two handles that pick a Window |
| `River` | `people`, `start`, `from`, `to`, `height`, `labelWidth` | Who committed over time |
| `YearsOfCode` | `folders`, `years`, `andBefore`, `seam`, `height`, `labelWidth`, `minWidth` | Lines left, by folder and the year they were written |
| `AgeRows` | `folders`, `years`, `seam`, `onSelect` | The same on a phone, as rows |
| `Columns` | `weeks`, `mine`, `start`, `height` | A column a week, for eight commits a week or fewer (`fewEnoughForColumns`, `weeksOf`) |
| `SmallHill` | `days`, `mine`, `you`, `max`, `height`, `empty` | A sparkline for rows and tiles; `smallScale(rows)` gives a shared `max` |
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
| `Steps` | `steps`, `labelWidth`, `rowHeight` | How long each step takes |
| `ActivityDays` | `added`, `removed`, `start`, `from`, `to`, `releases`, `moments`, `note`, `noun`, `up` | Each day, added above the line and removed below |
| `VitalSigns` | `signs`, `start` | The signs of Vitals over the months |
| `NotThere` | `shape` (`hills`, `river`, `strata`, `land`), `height` | What stands while a drawing is loading |
