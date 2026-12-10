# flutter-pubspec-doctor

![cover](docs/cover.png)

Health check for a Flutter `pubspec.yaml`. One command finds unused and undeclared packages, `any` versions, missing assets and loose SDK constraints, then gives a 0-100 score. Zero dependencies, Node 18+.

## Use

```bash
node skills/flutter-pubspec-doctor/scripts/pubspec-doctor.cjs <flutter-project-dir>
node skills/flutter-pubspec-doctor/scripts/pubspec-doctor.cjs <dir> --json
node skills/flutter-pubspec-doctor/scripts/pubspec-doctor.cjs <dir> --min-score 80
```

As an agent skill, copy `skills/flutter-pubspec-doctor` into your agent's skills folder.

## Rules (12)

| ID | Finds |
|---|---|
| P01 | Dependency declared but never imported |
| P02 | Package imported but not declared (error) |
| P03 | dev_dependency imported from `lib/` (error) |
| P04 | Dev-only tool listed under `dependencies` |
| P05 | Version `any` or empty (error) |
| P06 | Git dependency without a ref |
| P07 | Path dependency in a publishable package |
| P08 | Missing or open-ended SDK constraint |
| P09 | Dart 2 SDK constraint |
| P10 | Asset path that does not exist (error) |
| P11 | Duplicate dependency key (error) |
| P12 | Package in both dependencies and dev_dependencies |

Score = 100 - 12 per error - 5 per warning.

## Real runs

Run on 2026-12-10 with this version:

| Project | Score |
|---|---|
| examples/bad | 17/100 |
| examples/good | 100/100 |
| LocalSend app | 66/100 (4 findings) |
| wger | 95/100 |
| Wonderous | 100/100 |
| material_3_demo | 88/100 |

## Honest limits

- Static check only: it reads `pubspec.yaml` and `import` lines. It does not run `pub get` and does not know about code generation that imports packages indirectly.
- In monorepos, a package used only by a sibling package is reported as unused. Check before deleting.
- Federated plugin implementation packages are skipped when the app-facing package is declared.
- 15 tests (`npm test`) pass; the Flutter SDK was not used.

MIT license.
