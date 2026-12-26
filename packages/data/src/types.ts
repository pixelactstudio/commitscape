// Generated from crates/commitscape-report/src/api.rs by its tests. Do not edit.

export type Meta = { name: string, windows: Array<string>, window: string, anchor: number, history: string, lines: string, avatars: boolean, offset?: number, };

export type PersonRef = { id: number, name: string, colour: number | null, login: string | null, };

export type Overview = { window: string, totals: Totals, languages: Array<Language>, commits: number, active_days: number, first_day: number, days: Array<number>, people: Array<PersonCommits>, timeline: Array<TimelineMoment>, facts: Array<Fact>, code_age: Array<QuarterLines>, lines_over_time: LinesOverTime, quarters: Array<QuarterPeople>, basis: WindowBasis, lists: { [key in string]: ListPage }, before: Before | null, months: Array<MonthPoint>, active_people: number, people_months: Array<Array<number>>, month_starts: Array<number>, };

export type Before = { commits: number, people: Array<PersonCommits>, };

export type MonthPoint = { start: number, commits: number, people: number, lines: number | null, };

export type WeekPoint = { start: number, commits: number, people: number, added: number | null, removed: number | null, year_before: number, };

export type OffsetCount = { minutes: number, commits: number, people: number, };

export type Apart = { bots: number, merges: number, bulk: number, off_mainline: number, off_mainline_people: number, };

export type RoleCount = { role: string, files: number, commits: number, };

export type Habit = { id: string, count: number, of: number, value: number, everyone: number, };

export type Totals = { commits: number, merges: number, people: number, files: number, code_files: number, code_lines: number, prose_lines: number, first_commit: number | null, last_commit: number | null, off_mainline_commits: number, off_mainline_people: number, generated_files: number, };

export type Language = { name: string, lines: number, };

export type PersonCommits = { person: PersonRef, commits: number, };

export type TimelineMoment = { kind: string, time: number, person: PersonRef | null, name: string | null, count: number | null, until: number | null, from: string | null, to: string | null, };

export type Fact = { kind: string, value: number, other: number | null, subject: string | null, time: number | null, };

export type QuarterLines = { year: number, quarter: number, lines: number, };

export type Activity = { window: string, first_day: number, people: Array<PersonRef>, days: Array<Array<number>>, releases: Array<Release>, week: Array<Array<number>>, kinds: Array<KindCount>, unclassified: number, classified: Classified, scopes: Array<ScopeCount>, scopes_total: number, scoped_commits: number, over_time: ActivityOverTime, sizes: CommitSizes, weeks: Array<WeekPoint>, offsets: Array<OffsetCount>, landed: Array<number>, kinds_before: Array<KindCount>, apart: Apart, line_sizes: CommitSizes | null, };

export type Release = { name: string, time: number, };

export type KindCount = { kind: string, commits: number, };

export type Classified = { commits: number, prefix: number, word: number, files: number, unclassified: number, };

export type ScopeCount = { scope: string, commits: number, };

export type People = { window: string, people: Array<PersonRow>, bots: Array<PersonCommits>, suspects: Array<Suspects>, basis: WindowBasis, bulk_commits: number, max_changeset_size: number, flow: PeopleFlow, tenure: Tenure, bus_factor: BusFactorSet, first_timers: Array<FirstTimer>, lists: { [key in string]: ListPage }, months: Array<Array<number>>, month_starts: Array<number>, };

export type Suspects = { people: Array<PersonRef>, mailmap: string, reason: string, commits: Array<number>, };

export type WindowBasis = { commits: number, people: number, wider: string | null, };

export type Presence = "active" | "quiet" | "gone";

export type PersonRow = { person: PersonRef, commits: number, co_authored: number, active_days: number, first: number, last: number, lines_added: number | null, lines_removed: number | null, areas: number, identities: number, state: Presence | null, last_commit: number | null, bulk: number, };

export type Person = { person: PersonRef, email: string, state: Presence, last_commit: number | null, row: PersonRow | null, co_authored: number, addresses: Array<Address>, traits: Array<string>, mailmap: string, first_day: number, days: Array<number>, longest_streak: number | null, work: Array<PathCount>, areas: Array<Area>, lists: { [key in string]: ListPage }, kinds: Array<KindCount>, roles: Array<RoleCount>, habits: Array<Habit>, works_with: Array<WorkedWith>, };

export type Address = { email: string, commits: number, };

export type PathCount = { path: string, role: string, commits: number, };

export type Area = { folder: string, theirs: number, all: number, };

export type ListPage = { total: number, offset: number, shown: number, sort: string | null, prefix: string | null, roles: Array<string> | null, by_role: { [key in string]: number } | null, strengths: Array<string> | null, by_strength: { [key in string]: number } | null, facets: { [key in string]: string } | null, complete: boolean, };

export type MapLevel = { path: string, children: Array<MapBlock>, lists: { [key in string]: ListPage }, };

export type MapBlock = { name: string, path: string, file: boolean, role: string | null, lines: number, files: number, complexity: number, hotspots: number, churn: number, last_touched: number, owner: PersonRef | null, owner_state: Presence | null, inside: Array<MapBlock>, };

export type File = { path: string, lines: number | null, class: string | null, role: string, churn: number, first_seen: number | null, last_touched: number | null, complexity: number | null, complexity_mean: number | null, owners: Array<FileOwner>, coupled: Array<Coupled>, coupled_commits: number, commits: Array<CommitLine>, size: Array<SizePoint>, size_why: string | null, lists: { [key in string]: ListPage }, };

export type FileOwner = { person: PersonRef, commits: number, share: number, state: Presence | null, last_commit: number | null, };

export type SizePoint = { start: number, lines: number, commits: number, };

export type Coupled = { path: string, role: string, together: number, degree: number, share: number, partner_share: number, strength: Strength, kind: CouplingKind, };

export type CommitLine = { id: string, time: number, person: PersonRef | null, subject: string, kind: string, added: number | null, removed: number | null, released: string | null, };

export type CommitList = { link: string | null, lines: boolean, kinds: Array<string>, people: Array<CommitPerson>, ids: Array<string>, times: Array<number>, landed: Array<number>, offsets: Array<number>, person: Array<number>, subjects: Array<string>, kind: Array<number>, scopes: Array<string>, scope: Array<number | null>, merge: Array<boolean>, mainline: Array<boolean>, files: Array<number>, added: Array<number | null>, removed: Array<number | null>, };

export type CommitPerson = { person: PersonRef, emails: Array<string>, };

export type Stats = { commits: number, people: number, bus_factor: number | null, maintainers: number, commits_30d: number, people_30d: number, code_lines: number, untouched_5y: number, };

export type Surviving = { head: string, people: Array<SurvivingPerson>, };

export type SurvivingPerson = { id: number, name: string | null, status: SurvivingStatus, surviving: number | null, added: number | null, files: number, oldest: number | null, years: Array<[number, number]> | null, seconds: number, };

export type SurvivingStatus = "counted" | "over_budget" | "unknown_person";

export type Vitals = { anchor: number, status: VitalsStatus, last_commit: number | null, maintainers: Array<PersonCommits>, bus_factor: number | null, releases: ReleaseRhythm, trend: ActivityTrend, months: Array<MonthCount>, code_lines: number, older_than_year: number | null, concentration: Concentration | null, knowledge: Knowledge, };

export type VitalsStatus = "active" | "quiet" | "abandoned" | "archived";

export type ReleaseRhythm = { in_year: number, typical_gap_days: number | null, since_last_days: number | null, };

export type ActivityTrend = { commits: number, commits_before: number, people: number, people_before: number, };

export type MonthCount = { start: number, commits: number, people: number, };

export type Affiliation = { since: number, commits: number, domains: Array<DomainShare>, other_commits: number, personal_commits: number, lead: string | null, elephant: number | null, elephant_left_out: number, };

export type DomainShare = { domain: string, people: number, commits: number, share: number, };

export type Responses = { read_at: number, archived: boolean, stars: number, issues: IssueResponses, pulls: PullResponses, };

export type IssueResponses = { asked: number, answered: number, typical_hours: number | null, };

export type PullResponses = { opened: number, reviewed: number, typical_review_hours: number | null, merged: number, typical_merge_hours: number | null, };

export type Signals = { read_at: number, scorecard: Scorecard | null, community: CommunityStandards | null, dependents: Array<PackageDependents> | null, stars: GrowthLine | null, forks: GrowthLine | null, unavailable: Array<SignalMissing>, };

export type SignalPart = "scorecard" | "community" | "dependents" | "stars" | "forks";

export type SignalMissing = { part: SignalPart, reason: string, };

export type Scorecard = { date: string, score: number, commit: string | null, url: string, checks: Array<ScoreCheck>, };

export type ScoreCheck = { name: string, score: number | null, reason: string, url: string | null, };

export type CommunityStandards = { health: number | null, files: Array<StandardFile>, };

export type StandardFile = { name: string, found: boolean, url: string | null, };

export type PackageDependents = { ecosystem: string, name: string, version: string, direct: number, indirect: number, total: number, };

export type GrowthLine = { total: number, listed: number, sampled: boolean, points: Array<CountPoint>, };

export type CountPoint = { at: number, count: number, };

export type Dependencies = { read_at: number, github: DepsGitHub, osv: DepsGitHub, manifests: Array<string>, summary: DepsSummary, history: DepsHistory, packages: Array<Dependency>, lists: { [key in string]: ListPage }, };

export type Dependency = { ecosystem: string, name: string, wanted: string, resolved: string | null, used_at: number | null, dev: boolean, manifests: Array<string>, latest: string | null, latest_at: number | null, behind: Behind, licence: string | null, downloads: number | null, downloads_days: number | null, deprecated: boolean, deprecation: string | null, pinned: boolean | null, vulns: Array<Vuln>, repo: string | null, archived: boolean | null, last_commit: number | null, maintainers: number | null, bus_factor: number | null, sampled: boolean, status: DepStatus, priority: DepPriority, reasons: Array<DepReason>, git: DepGit | null, };

export type DepsGitHub = "read" | "not_asked" | "failed";

export type DepStatus = "retired" | "abandoned" | "one_person" | "quiet" | "healthy" | "unknown";

export type DepPriority = "act" | "plan" | "watch" | "fine" | "unknown";

export type DepReason = "vulnerable" | "deprecated" | "archived" | "abandoned" | "majors_behind" | "major_behind" | "one_person" | "quiet";

export type BehindLevel = "major" | "minor" | "patch" | "current" | "ahead" | "unknown";

export type Severity = "critical" | "high" | "medium" | "low" | "unknown";

export type Behind = { level: BehindLevel, exact: boolean, majors: number, minors: number, patches: number, releases: number | null, days: number | null, };

export type Vuln = { id: string, aliases: Array<string>, summary: string | null, severity: Severity, score: number | null, fixed: string | null, published: number | null, };

export type DepGit = { added_at: number | null, added_by: string | null, bumps: number, bot_bumps: number, last_bump_at: number | null, last_bump_by: string | null, last_bump_bot: boolean, bumpers: Array<Bumper>, };

export type Bumper = { name: string, bumps: number, bot: boolean, };

export type DepCount = { key: string, count: number, };

export type DepTally = { key: string, ecosystem: string | null, total: number, runtime: number, dev: number, act: number, plan: number, watch: number, fine: number, unknown: number, vulnerable: number, major_behind: number, };

export type AgeBucket = { key: string, from_days: number, to_days: number | null, count: number, };

export type DepsSummary = { total: number, runtime: number, dev: number, unanswered: number, by_priority: Array<DepCount>, by_status: Array<DepCount>, by_behind: Array<DepCount>, by_ecosystem: Array<DepTally>, by_manifest: Array<DepTally>, licences: Array<DepCount>, vulnerable: number, advisories: number, by_severity: Array<DepCount>, fixable: number, days_behind: number, ages: Array<AgeBucket>, actions: number, actions_pinned: number, };

export type DepsHistory = { read: boolean, why: string | null, commits: number, first_at: number | null, added: number, removed: number, bumps: number, bot_bumps: number, bot_share: number | null, bumps_year: number, bot_bumps_year: number, quarters: Array<DepQuarter>, months: Array<DepMonth>, bumpers: Array<Bumper>, };

export type DepQuarter = { quarter: string, start: number, added: number, removed: number, bumps: number, bot_bumps: number, };

export type DepMonth = { month: string, start: number, bumps: number, bot_bumps: number, };

export type Risk = { window: string, rank: Rank, summary: RiskSummary, periods: Periods, hotspots: Array<Hotspot>, coupling: Array<CoupledRow>, coupling_same_folder: Array<CoupledRow>, groups: Array<CoupledGroup>, coupled_files: Array<CoupledFile>, folder_coupling: Array<FolderCoupledRow>, departed: Array<DepartedFolder>, quiet: Array<DepartedFolder>, islands: Array<Island>, folders: Array<FolderOwners>, areas: Array<HeldArea>, basis: RiskBasis, lists: { [key in string]: ListPage }, };

export type Hotspot = { path: string, role: string, lines: number, churn: number, score: number, complexity: number, complexity_mean: number, complexity_score: number, authors: number, fixes: number, churn_by: Array<number>, lines_added: number | null, lines_removed: number | null, net_lines: number | null, last_touched: number, owner: OwnerShare | null, owners: Array<PersonCommits>, };

export type CoupledRow = { first: string, second: string, first_role: string, second_role: string, cross_folder: boolean, kind: CouplingKind, together: number, first_commits: number, second_commits: number, degree: number, strength: Strength, first_given_second: number, second_given_first: number, };

export type Strength = "strong" | "moderate" | "weak";

export type RiskBasis = { commits: number, files: number, code_files: number, hotspots: HotspotBasis, coupling: CouplingBasis, owners: OwnersBasis, };

export type HotspotBasis = { min_churn: number, percentile: number, least_churn: number | null, least_lines: number | null, files: number, wider: string | null, };

export type CouplingBasis = { support: number, strong: number, moderate: number, weak: number, group_degree: number, group_files: number, files: number, pairs: number, strong_pairs: number, moderate_pairs: number, weak_pairs: number, grouped_pairs: number, wider: string | null, };

export type OwnersBasis = { active_days: number, quiet_days: number, departed_share: number, area_lines: number, island_commits: number, min_commits: number, folders: number, folders_all: number, active: number, quiet: number, gone: number, islands_wider: string | null, };

export type OwnerShare = { person: PersonRef, commits: number, share: number, active: boolean, state: Presence, last_commit: number | null, };

export type DepartedFolder = { folder: string, lines: number, commits: number, departed_share: number, quiet_share: number, owners: Array<OwnerShare>, };

export type Island = { folder: string, lines: number, commits: number, owner: OwnerShare, next: OwnerShare | null, };

export type FolderOwners = { folder: string, parent: string | null, depth: number, lines: number, commits: number, bus_factor: number, owners: Array<OwnerShare>, };

export type HeldArea = { folder: string, lines: number, owner: PersonRef | null, owner_lines: number, state: Presence | null, };

export type Rank = "lines" | "complexity";

export type Periods = { step: string, starts: Array<number>, };

export type CouplingKind = "test_with_source" | "same_group" | "pair";

export type CoupledGroup = { folder: string, role: string, file_count: number, files: Array<string>, together: number, commits: number, degree: number, };

export type CoupledFile = { path: string, role: string, partners: number, strong: number, cross_folder: number, strongest: string, strongest_role: string, strongest_degree: number, strongest_together: number, };

export type RiskSummary = { code_files: number, code_lines: number, changed_files: number, changed_lines: number, commits: number, hotspots: number, hotspot_lines: number, hotspot_lines_share: number, hotspot_commits: number, hotspot_commits_share: number, fix_commits: number, hotspot_fix_commits: number, hotspot_fix_share: number, concentration: Array<Concentration>, knowledge: Knowledge, islands: number, island_lines: number, coupled_pairs: number, cross_folder_pairs: number, same_folder_pairs: number, test_pairs: number, groups: number, grouped_files: number, };

export type Concentration = { busiest: number, files: number, changes: number, share: number, };

export type Knowledge = { lines: number, active: number, quiet: number, gone: number, nobody: number, active_share: number, quiet_share: number, gone_share: number, nobody_share: number, };

export type RiskPerson = { window: string, person: PersonRef, state: Presence, last_commit: number | null, commits: number, folders: Array<PersonFolder>, hotspots: Array<PersonHotspot>, files: Array<OnlyFile>, knowledge: PersonKnowledge, lists: { [key in string]: ListPage }, };

export type RiskPeople = { window: string, people: Array<PersonRef>, folders: Array<LeftFolder>, files: Array<LeftFile>, knowledge: PersonKnowledge, lists: { [key in string]: ListPage }, };

export type FolderCoupledRow = { first: string, second: string, together: number, first_commits: number, second_commits: number, degree: number, strength: Strength, };

export type PairTrend = { first: string, second: string, degrees: Array<number | null>, now: number | null, year_before: number | null, direction: PairDirection, };

export type PairDirection = "growing" | "shrinking" | "steady" | "new";

export type LeftFolder = { folder: string, lines: number, commits: number, holders: Array<number>, };

export type LeftFile = { path: string, role: string, lines: number, holder: number, };

export type PersonFolder = { folder: string, lines: number, commits: number, theirs: number, share: number, bus_factor: number, alone: boolean, };

export type PersonHotspot = { path: string, role: string, lines: number, churn: number, complexity: number, theirs: number, share: number, };

export type OnlyFile = { path: string, role: string, lines: number, commits: number, };

export type PersonKnowledge = { code_lines: number, owned_files: number, owned_lines: number, owned_share: number, without_active_now: number, without_active_now_share: number, without_active_after: number, without_active_after_share: number, };

export type RiskTrend = { points: Array<TrendPoint>, basis: TrendBasis, pairs: Array<PairTrend>, };

export type TrendBasis = { step: string, year_days: number, active_days: number, island_commits: number, mainline: boolean, };

export type TrendPoint = { quarter: string, start: number, end: number, commits: number, people: number, bus_factor: number | null, active: number, joined: number, went_quiet: number, islands: number, };

export type FileTable = { window: string, files: Array<FileRow>, basis: FilesBasis, lists: { [key in string]: ListPage }, };

export type FilesBasis = { files: number, lines: number, changed: number, hotspots: number, commits: number, };

export type FileRow = { path: string, role: string, class: string, lines: number, complexity: number | null, complexity_mean: number | null, churn: number, fixes: number, authors: number, first_seen: number | null, last_touched: number | null, hot: boolean, owner: OwnerShare | null, };

export type CodeOwners = { window: string, text: string, rules: Array<OwnerRule>, basis: CodeOwnersBasis, lists: { [key in string]: ListPage }, };

export type OwnerRule = { pattern: string, owners: Array<PersonRef>, };

export type CodeOwnersBasis = { window: string, from: string, fell_back: boolean, commits: number, folders: number, min_commits: number, min_share: number, max_owners: number, active_days: number, active: number, last_commit: number | null, why_none: string | null, };

export type Releases = { tags: Array<ReleaseRow>, main_family: string | null, families: Array<FamilyCount>, unreleased: Unreleased | null, summary: ReleaseSummary, lists: { [key in string]: ListPage }, };

export type ReleaseRow = { name: string, time: number, commit: string, version: boolean, mainline: boolean, base: string | null, commits: number, people: number, first_time: number, why_empty: string | null, family: string | null, major: number | null, minor: number | null, patch: number | null, pre: string | null, line: string | null, channel: Channel | null, step: Step | null, range: RangeBy | null, merges: number, files: number, lines_added: number | null, lines_removed: number | null, lines_note: string | null, kinds: Array<KindCount>, scopes: Array<ScopeCount>, days_since_base: number | null, wait_median_days: number | null, wait_p90_days: number | null, breaking: number, reverts: number, areas: Array<RowArea>, detail?: boolean, };

export type FamilyCount = { family: string | null, tags: number, stable: number, newest: string | null, };

export type Unreleased = { base: string | null, base_time: number | null, commits: number, people: number, first_time: number, oldest: number | null, days_waiting: number | null, days_since_base: number | null, };

export type Channel = "stable" | "pre-release";

export type Step = "major" | "minor" | "patch";

export type RangeBy = "mainline" | "ancestry";

export type ReleaseReport = { tag: string, base: string | null, tag_time: number, base_time: number | null, range: RangeBy, diverged: boolean, commits: number, merges: number, people: Array<ReleasePerson>, bots: Array<PersonCommits>, areas: Array<ReleaseArea>, kinds: Array<KindCount>, classified: Classified, scopes: Array<ScopeCount>, scopes_total: number, scoped_commits: number, files: number, lines_added: number | null, lines_removed: number | null, lines_note: string | null, thanks: string, notes: string, notes_lines: number, notes_left: number, notes_by: NotesBy, why_empty: string | null, days_since_base: number | null, wait_median_days: number | null, wait_p90_days: number | null, breaking: number, reverts: number, pulls: Array<NotePull>, build_up: Array<BuildDay>, lists: { [key in string]: ListPage }, };

export type ReleasePerson = { person: PersonRef, commits: number, lines_added: number | null, lines_removed: number | null, first_time: boolean, state: Presence, last_commit: number | null, };

export type ReleaseArea = { folder: string, commits: number, files: number, lines_added: number | null, lines_removed: number | null, };

export type NotesBy = "kind" | "scope" | "area";

export type ReleaseSummary = { family: string | null, years: Array<YearEvents>, events: number, in_year: number, typical_gap_days: number | null, typical_gap_days_all: number | null, since_last_days: number | null, patches: number, quick_patches: number, event_hours: number, quick_days: number, wait: WaitSpread | null, };

export type YearEvents = { year: number, stable: number, pre_release: number, stable_tags: number, pre_release_tags: number, };

export type WaitSpread = { releases: number, commits: number, median: number, p90: number, longest: number, longest_tag: string, };

export type BuildDay = { day: number, kinds: Array<KindCount>, };

export type RowArea = { folder: string, commits: number, };

export type NotePull = { number: number, commit: string, };

export type Released = { commit: string, subject: string, time: number, mainline: boolean, stable: HeldIn | null, any: HeldIn | null, tags: number, why: string | null, };

export type ReleaseCommits = { tag: string, base: string | null, range: RangeBy, merges: number, link: string | null, lines: boolean, kinds: Array<string>, people: Array<PersonRef>, commits: Array<ReleaseCommit>, lists: { [key in string]: ListPage }, };

export type WorkedWith = { person: PersonRef, files: number, commits: number, state: Presence | null, };

export type ReleaseCommit = { sha: string, at: number, landed: number, offset: number, person: number, subject: string, kind: number, scope: string | null, mainline: boolean, files: number, added: number | null, removed: number | null, };

export type HeldIn = { name: string, time: number, family: string | null, channel: Channel | null, days: number | null, };

export type Counted = { commits: number, counts: Array<number>, };

export type Knower = { person: PersonRef, commits: number, share: number, };

export type RowMain = { person: PersonRef, commits: number, share: number, state: Presence, };

export type LandFile = { path: string, lines: number, commits: number, person: number | null, state: Presence | null, };

export type Landscape = { window: string, from: number, to: number, first_day: number, periods: Periods, now: Numbers, before: Numbers | null, hills: Hills, river: River, releases: Array<Release>, };

export type Numbers = { commits: number, people: number, first_time: number, lines_added: number | null, lines_removed: number | null, uncounted_commits: number, };

export type Hills = { place: string, folders: number, commits: number, most: number, rows: Array<Hill>, more: MoreHills | null, elsewhere: number, passed: Passed | null, busiest: Busiest | null, };

export type Hill = { path: string, files: number, lines: number, commits: number, counts: Array<number>, days: Array<number>, };

export type MoreHills = { folders: number, commits: number, counts: Array<number>, days: Array<number>, };

export type Passed = { folder: string, other: string, month: number, months: number, };

export type Busiest = { folders: Array<string>, commits: number, share: number, };

export type River = { commits: number, people: number, most: number, bus_factor: number, held: number, rows: Array<Stream>, others: OtherStreams | null, bands: Array<CommitBand>, led: Array<LedMonth>, };

export type Stream = { person: PersonRef, state: Presence, commits: number, share: number, counts: Array<number>, folders: Array<RowArea>, };

export type OtherStreams = { people: number, commits: number, counts: Array<number>, };

export type CommitBand = { from: number, to: number | null, people: number, commits: number, counts: Array<number>, };

export type LedMonth = { start: number, person: PersonRef | null, commits: number, of: number, };

export type Yours = { window: string, person: PersonRef, state: Presence, first_day: number, periods: Periods, commits: number, share: number, counts: Array<number>, folders: Array<YoursFolder>, more: YoursMore | null, releases: Array<YoursRelease>, };

export type YoursFolder = { path: string, commits: number, counts: Array<number>, days: Array<number>, };

export type YoursMore = { commits: number, counts: Array<number>, days: Array<number>, };

export type YoursRelease = { tag: string, commits: number, };

export type Outline = { anchor: number, first_commit: number | null, last_commit: number | null, last_by: PersonRef | null, commits: number, people: number, files: number, folders: number, code_lines: number, language: LanguageShare | null, maintainers: Array<PersonRef>, maintainers_total: number, year: Numbers, year_before: Numbers, bus_factor: number | null, bus_factor_before: number | null, year_people: Array<PersonCommits>, most: RowMain | null, without_active: number, without_active_share: number, releases: OutlineReleases, weeks_start: number, weeks: Array<number>, waiting: Array<number> | null, left_behind: LeftBehind | null, };

export type LanguageShare = { name: string, share: number, };

export type OutlineReleases = { events: number, in_year: number, typical_gap_days: number | null, typical_gap_days_all: number | null, since_last_days: number | null, last: Release | null, };

export type LeftBehind = { folder: string, lines: number, commits: number, gone_share: number, owner: RowMain, owner_last: number | null, since: number, next: Knower | null, };

export type AgesBy = "lines" | "files";

export type Ages = { by: AgesBy, at: number, place: string, years: Array<number>, total: number, before_year: number, median_days: number | null, lines: Array<number>, months: Array<number>, month_lines: Array<number>, folders: Array<FolderAge>, more: MoreAges | null, };

export type FolderAge = { path: string, total: number, before_year: number, median_days: number | null, lines: Array<number>, month_lines: Array<number>, };

export type MoreAges = { folders: number, total: number, before_year: number, median_days: number | null, lines: Array<number>, month_lines: Array<number>, };

export type Crowd = { window: string, people: number, active: number, quiet: number, gone: number, window_people: number, window_commits: number, weeks_start: number, weeks: number, lives: Array<Life>, busiest: Array<number>, by_state: ByState, rest: CrowdRest | null, years: Array<YearOfPeople>, month_starts: Array<number>, month_people: Array<number>, cohorts: Array<Cohort>, bands: Array<PeopleBand>, };

export type Life = { person: PersonRef, state: Presence, first: number, last: number, commits: number, in_window: number, share: number, from: number, counts: Array<number>, folders: Array<RowArea>, };

export type ByState = { active: Array<number>, quiet: Array<number>, gone: Array<number>, };

export type CrowdRest = { people: number, least: number, most: number, };

export type YearOfPeople = { year: number, joined: number, left: number, };

export type Cohort = { year: number, came: number, here: number, from: number, counts: Array<number>, };

export type PeopleBand = { from: number, to: number | null, people: number, commits: number, };

export type Lives = { window: string, weeks_start: number, weeks: number, lives: Array<Life>, };

export type Falls = { lines: number, nobody: number, folders: Array<FallFolder>, people: Array<Fall>, people_total: number, };

export type FallFolder = { path: string, lines: number, nobody: number, };

export type Fall = { person: PersonRef, lines: number, files: number, share: number, nobody_after: number, by_folder: Array<number>, parts: Array<Part>, parts_total: number, lost: Array<LostFile>, next: NextMost | null, };

export type Part = { folder: string, lines: number, held: number, files: number, commits: number, theirs: number, share: number, next: Knower | null, };

export type LostFile = { path: string, lines: number, next: Knower | null, };

export type NextMost = { person: PersonRef, parts: number, lines: number, };

export type PersonParts = { window: string, person: PersonRef, state: Presence, first: number | null, last: number | null, commits: number, in_window: number, share: number, files: number, files_all: number, lines: number, lines_all: number, periods: Periods, counts: Array<number>, everybody: Array<number>, lately: Lately, parts: Array<PartLand>, parts_total: number, next: NextMost | null, };

export type Lately = { days: number, commits: number, of: number, share: number, };

export type PartLand = { part: Part, land: Array<LandFile>, land_total: number, };

export type Days = { window: string, first_day: number, commits: Array<number>, people: Array<number>, added: Array<number> | null, removed: Array<number> | null, uncounted_commits: number, largest: LargestDay | null, marks: Array<PersonMark>, marks_total: number, kinds: Array<string>, months: Array<KindMonth>, releases: Array<Release>, };

export type LargestDay = { day: number, commits: number, added: number | null, removed: number | null, main: MainCommit | null, };

export type MainCommit = { sha: string, subject: string, person: PersonRef | null, added: number | null, removed: number | null, files: number, };

export type PersonMark = { day: number, person: PersonRef, first: boolean, };

export type KindMonth = { start: number, commits: number, kinds: Array<number>, };

export type WaitingDays = { window: string, released: boolean, first_day: number, counts: Array<number>, most: number, now: number, oldest: number | null, releases: Array<Shipped>, };

export type Shipped = { tag: string, time: number, day: number, commits: number, days_since: number | null, };

export type Folders = { window: string, place: string, periods: Periods, lines: number, files: number, commits: number, hotspots: number, folders: Array<FolderRow>, total: number, };

export type FolderRow = { path: string, lines: number, files: number, commits: number, counts: Array<number>, last: number | null, hotspots: number, main: RowMain | null, inside: Array<InnerFolder>, inside_total: number, };

export type InnerFolder = { path: string, lines: number, files: number, commits: number, counts: Array<number>, last: number | null, hotspots: number, main: RowMain | null, yours: Counted | null, };

export type FolderFacts = { window: string, path: string, parent: string | null, parent_lines: number, periods: Periods, lines: number, files: number, commits: number, counts: Array<number>, fixes: number, repo_commits: number, repo_fixes: number, last: number | null, hotspots: number, main: RowMain | null, holder: FolderHolder | null, next: Knower | null, folders: Array<InnerFolder>, folders_total: number, rows: Array<FileLine>, rows_total: number, longest: Array<LandFile>, yours: Counted | null, };

export type FolderHolder = { person: PersonRef, state: Presence, files: number, lines: number, last: number | null, since: number, };

export type FileLine = { path: string, role: string, lines: number, commits: number, counts: Array<number>, last: number | null, hotspot: boolean, main: RowMain | null, yours: Counted | null, };

export type FileFacts = { window: string, path: string, periods: Periods, lines: number, longer: number, files: number, hotspot: boolean, churn_rank: number | null, changed: number, commits: number, counts: Array<number>, fixes: number, repo_commits: number, repo_fixes: number, first: FileMoment | null, last: FileMoment | null, released: FileReleased | null, yours: Counted | null, };

export type FileMoment = { sha: string, time: number, subject: string, person: PersonRef | null, };

export type FileReleased = { since: string, held: number, of: number, };

export type CommitFacts = { sha: string, files: Array<CommitFileFact>, files_total: number, hotspots: number, test: CommitTest, after: Array<LaterCommit>, after_total: number, };

export type CommitTest = "with" | "without" | "none";

export type CommitFileFact = { path: string, role: string, lines: number | null, churn: number, hotspot: boolean, };

export type LaterCommit = { sha: string, time: number, subject: string, person: PersonRef | null, files: number, };

export type Signs = { points: Array<SignPoint>, before: number | null, };

export type SignPoint = { at: number, commits: number, people: number, release_gap_days: number | null, bus_factor: number | null, without_active: number | null, };

export type Land = { window: string, files: number, lines: number, commits: number, land: Array<LandFile>, rest: Array<LandRest>, people: Array<PersonRef>, };

export type LandRest = { folder: string, files: number, lines: number, commits: number, };

export type Companion = { window: string, hotspots: Array<Hotspot>, missing: Array<Missing>, islands: Array<IslandTouched>, gone: Array<GoneTouched>, gone_files: number, tests: TestHabit, notes: Array<string>, };

export type Missing = { changed: string, partner: string, together: number, commits: number, probability: number, };

export type IslandTouched = { folder: string, holder: PersonRef, commits: number, files: number, };

export type GoneTouched = { path: string, owner: PersonRef, state: Presence, last_commit: number | null, };

export type TestHabit = { code_files: number, commits: number, with_tests: number, share: number, usual: boolean, changed_tests: boolean, };

export type OwnersFile = { path: string, text: string, };

export type OwnersCompared = { window: string, path: string | null, rules: number, files: number, covered: number, covered_share: number, named: number, owners: Array<NamedOwner>, not_active: number, unknown: number, teams: number, history_from: string, folders_checked: number, folders_teams: number, disagree: Array<FolderDisagrees>, disagree_total: number, };

export type NamedOwner = { name: string, team: boolean, person: PersonRef | null, state: Presence | null, last_commit: number | null, files: number, };

export type FolderDisagrees = { folder: string, file_owners: Array<string>, history: Array<PersonRef>, history_names: Array<string>, };

export type Org = { owner: string, read_at: number, rows: Array<OrgRow>, };

export type OrgRow = { name: string, remote: string | null, private: boolean | null, archived: boolean | null, pushed_at: number | null, built: boolean, vitals: Vitals | null, people: Array<PersonCommits>, elephant?: number, };

export type LinesOverTime = { step: string, counted: boolean, before: number, periods: Array<LinesPeriod>, };

export type LinesPeriod = { start: number, commits: number, added: number, removed: number, lines: number, };

export type QuarterPeople = { quarter: string, start: number, end: number, commits: number, people: number, joined: number, added: number, removed: number, lines: number, };

export type PeopleFlow = { step: string, active_days: number, months: Array<FlowMonth>, named: Array<PersonRef>, };

export type FlowMonth = { start: number, end: number, active: number, joined: Array<number>, returned: Array<number>, went_quiet: Array<number>, };

export type Tenure = { people: number, median_days: number, buckets: Array<TenureBucket>, };

export type TenureBucket = { from_days: number, to_days: number | null, people: number, active: number, };

export type BusFactorSet = { line: number, commits: number, held: number, people: Array<PersonCommits>, };

export type FirstTimer = { person: PersonRef, first: number, commits: number, };

export type ActivityOverTime = { step: string, kinds: Array<string>, scopes: Array<string>, periods: Array<ActivityPeriod>, };

export type ActivityPeriod = { start: number, commits: number, bots: number, kinds: Array<number>, scopes: Array<number>, other_scopes: number, bulk: number, median_files: number, p90_files: number, max_files: number, };

export type CommitSizes = { commits: number, max_changeset_size: number, bulk: number, median: number, p90: number, p99: number, max: number, buckets: Array<SizeRange>, };

export type SizeRange = { from: number, to: number | null, commits: number, };
