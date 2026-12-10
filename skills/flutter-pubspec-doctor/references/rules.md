# Rule notes

- **P01** ignores: flutter, flutter_localizations, flutter_web_plugins, cupertino_icons and common tooling packages that run without an import (build_runner, flutter_launcher_icons, flutter_native_splash, json_serializable, freezed...). It also skips federated platform packages when the app-facing package is declared.
- **P02** also counts imports from `test/`, `integration_test/`, `tool/` and `example/`. The project's own package name is never reported.
- **P03** does not flag flutter_test or integration_test.
- **P07** only applies when `publish_to: none` is absent.
- **Score**: 100 minus 12 per error and 5 per warning, minimum 0.
- Excluded folders when scanning imports: .git, .dart_tool, build, ios, android, macos, windows, linux, web, node_modules.
