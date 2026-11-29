# Track the health score

After every analysis the status bar shows a single number:

```
$(heart) Devloom 87/100
```

- **100** — clean bill of health
- **80+** — green, minor polish left
- **60–79** — yellow background, needs attention
- **below 60** — red background, fixes required

The score is transparent: each error costs 12 points, warnings 5, info 1.5
and hints 0.5, and every check that could not run costs 2. Fix the errors
first and watch the score recover on the next run.

Click the status bar item to open the full Project Overview. Prefer a clean
status bar? Disable `devloom.statusBar.enabled`.
