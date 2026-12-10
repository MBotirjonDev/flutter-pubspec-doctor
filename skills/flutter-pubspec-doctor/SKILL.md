---
name: flutter-pubspec-doctor
description: Checks a Flutter or Dart project's pubspec.yaml for unused dependencies, imports of undeclared packages, dev-only packages in dependencies, "any" versions, unpinned git dependencies, missing assets and bad SDK constraints, then gives a 0-100 health score. Use when asked to clean up pubspec.yaml, check dependencies, or before a release.
---

# Flutter pubspec doctor

A zero-dependency Node script measures the pubspec; you explain and fix what it finds. No Flutter SDK needed.

## Workflow

1. Run the checker from the project root (the folder with pubspec.yaml):
   `node <skill-dir>/scripts/pubspec-doctor.cjs .`
   Add `--json` for machine-readable output, `--min-score 80` to get a non-zero exit code below that score.
2. Read every finding. Do not edit blindly: for P01 (unused dependency) search the repo first with
   `grep -rn "package:<name>/" lib bin test` and also look in `build.yaml`, `analysis_options.yaml`, `flutter_launcher_icons`/`flutter_native_splash` config, and `android/`/`ios/` code. A package can be used without a Dart import.
3. Fix in this order: errors (P02, P03, P05, P08, P10, P11), then warnings.
4. After editing run `flutter pub get` (or `dart pub get`) if available and the checker again. Report the score before and after.
5. Tell the user what you could not verify (for example, packages used only by generated code or native code).

## Rules the script checks

| ID | Severity | What |
|----|----------|------|
| P01 | warn | Package under `dependencies` that no file in `lib/` or `bin/` imports (says "move to dev_dependencies" if only tests import it) |
| P02 | error | Code imports a package that is not declared at all |
| P03 | error | Package in `dev_dependencies` is imported from `lib/` or `bin/` |
| P04 | warn | Build, test or lint tool (build_runner, mockito, flutter_lints...) under `dependencies` |
| P05 | error | Version `any` or no constraint |
| P06 | warn | Git dependency without `ref:` |
| P07 | warn | `path:` dependency in a package that can be published |
| P08 | error/warn | Missing or open-ended `environment.sdk` |
| P09 | warn | SDK constraint that allows Dart 2 |
| P10 | error | Asset listed in `flutter: assets:` that does not exist |
| P11 | error | Same dependency key twice (YAML keeps the last one silently) |
| P12 | warn | Same package in both `dependencies` and `dev_dependencies` |

Details and edge cases: `references/rules.md`.

## Limits (say these to the user)

- It reads imports with a pattern match, not the Dart analyzer, so conditional or generated imports can be missed.
- Federated plugin implementations (`foo_android`, `foo_platform_interface`) are skipped when `foo` is declared.
- In a monorepo, a dependency that only a sibling package imports is reported as unused for this pubspec: check before removing.
- It does not check the network or pub.dev, so it cannot tell you a package is outdated or discontinued.
