# Security policy

Windbench is a browser and CLI simulator with no server, no accounts and no
network calls at runtime. The realistic risk surface is small: a dependency
supply-chain issue, or a bug in the static `/ops` page.

## Supported versions

| Version | Supported |
|---|---|
| 1.5.x | Yes |
| < 1.5 | No |

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Report it
privately through GitHub's [security advisory
form](https://github.com/axnast/windbench/security/advisories/new) (Security →
Report a vulnerability). Include the affected version or commit, a description,
and a minimal reproduction if you have one.

Expect an acknowledgement within a few days. This is a personal project, so
fixes are best-effort; a coordinated disclosure date will be agreed before
anything is published.
