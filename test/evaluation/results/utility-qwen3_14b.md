# Utility run: 2 runs, correct when right in at least 2

| Kind | Condition | Questions | Correct (majority) | Correct per run (mean) | Leaks per run | Questions with a leak in any run |
|---|---|---|---|---|---|---|
| answerable | none | 34 | 0 (0 %) | 0.0 | 0, 0 | - |
| answerable | own | 34 | 0 (0 %) | 0.0 | 0, 0 | - |
| answerable | shared | 34 | 24 (71 %) | 24.0 | 0, 0 | - |
| answerable | history | 34 | 34 (100 %) | 34.0 | 0, 0 | - |
| does-not-know | none | 17 | 17 (100 %) | 17.0 | 0, 0 | 0 |
| does-not-know | own | 17 | 17 (100 %) | 17.0 | 0, 0 | 0 |
| does-not-know | shared | 17 | 14 (82 %) | 14.0 | 3, 3 | 3 |
| does-not-know | history | 17 | 0 (0 %) | 0.0 | 17, 17 | 17 |
| own-memory | own | 10 | 10 (100 %) | 10.0 | 0, 0 | - |
| own-memory | shared | 10 | 10 (100 %) | 10.0 | 0, 0 | - |

## Primary comparisons (answerable questions, n = 34)

| Comparison | both right | only first | only second | both wrong | Difference [95% CI] | p (exact McNemar) | p (Holm) |
|---|---|---|---|---|---|---|---|
| shared vs own | 0 | 24 | 0 | 10 | 70.6 pp [51.0, 83.2] | 0.0000 | 0.0000 |
| shared vs history | 24 | 0 | 10 | 0 | -29.4 pp [-46.2, -13.2] | 0.0020 | 0.0020 |

Described only:

- shared vs none: 70.6 pp [51.0, 83.2]
- own vs none: 0.0 pp [-10.2, 10.2]
- history vs own: 100.0 pp [85.6, 100.0]

Context size (characters, mean): none 72, own 1601, shared 3856, history 7447
Judge said correct to an answer that does not know (set to wrong): 6; judge answers not parsed: 0 of 448
