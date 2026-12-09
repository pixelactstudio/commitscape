**Dependency watch.** 3 of 7 direct dependencies are flagged: 2 act, 1 plan, 2 watch, 1 fine, 1 unknown. 1 dependency has a known vulnerability.

| Dependency | Ecosystem | Version | Latest | Behind | Priority | Why |
|---|---|---|---|---|---|---|
| [`minimist`](https://github.com/acme/minimist) (dev) | npm | 1.2.0 | 1.3.0 | 2 majors, 13 months | act | 1 known vulnerability, the worst high; fixed in 1.2.4; 2 majors behind (latest 1.3.0) |
| [`left-pad`](https://github.com/acme/left-pad) | npm | 1.2.0 | 1.3.0 | current | act | Deprecated: use String.prototype.padStart() |
| [`old-crate`](https://github.com/acme/old-crate) | cargo | 0.1 \|\| 0.2 | 1.3.0 | current | plan | No commit or release in a year, last release 2 years ago |

Read from 2 manifests at HEAD. Flagged means act (a known vulnerability, or deprecated or archived at run time) or plan (deprecated or archived in development, abandoned at run time, or two or more majors behind at run time).
