'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyze } = require('../skills/flutter-pubspec-doctor/scripts/pubspec-doctor.cjs');

function project(pubspec, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-'));
  fs.writeFileSync(path.join(dir, 'pubspec.yaml'), pubspec);
  for (const [f, c] of Object.entries(files || {})) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), c);
  }
  return dir;
}
const ids = (r) => r.findings.map((f) => f.id);
const head = 'name: app\npublish_to: none\nenvironment:\n  sdk: ^3.4.0\n';

test('P01 flags a dependency that nothing imports, and not a used one', () => {
  const d = project(head + 'dependencies:\n  http: ^1.0.0\n  dio: ^5.0.0\n', { 'lib/a.dart': "import 'package:http/http.dart';\n" });
  const r = analyze(d);
  assert.deepStrictEqual(r.findings.filter((f) => f.id === 'P01').map((f) => /"(\w+)"/.exec(f.detail)[1]), ['dio']);
});
test('P01 does not flag flutter, cupertino_icons or federated implementations', () => {
  const d = project(head + 'dependencies:\n  flutter:\n    sdk: flutter\n  cupertino_icons: ^1.0.0\n  foo: ^1.0.0\n  foo_android: ^1.0.0\n  foo_platform_interface: ^1.0.0\n', { 'lib/a.dart': "import 'package:foo/foo.dart';\n" });
  assert.ok(!ids(analyze(d)).includes('P01'));
});
test('P01 says move to dev_dependencies when only tests import it', () => {
  const d = project(head + 'dependencies:\n  mocktailx: ^1.0.0\n', { 'test/a_test.dart': "import 'package:mocktailx/m.dart';\n" });
  const f = analyze(d).findings.find((x) => x.id === 'P01');
  assert.match(f.fix, /dev_dependencies/);
});
test('P02 flags an undeclared import but not the package itself', () => {
  const d = project(head + 'dependencies:\n  http: ^1.0.0\n', { 'lib/a.dart': "import 'package:http/http.dart';\nimport 'package:app/b.dart';\nimport 'package:ghost/ghost.dart';\n" });
  const p2 = analyze(d).findings.filter((f) => f.id === 'P02');
  assert.strictEqual(p2.length, 1);
  assert.match(p2[0].detail, /ghost/);
});
test('P03 flags a dev_dependency imported from lib/', () => {
  const d = project(head + 'dev_dependencies:\n  collection: ^1.0.0\n', { 'lib/a.dart': "import 'package:collection/collection.dart';\n" });
  assert.ok(ids(analyze(d)).includes('P03'));
});
test('P03 allows flutter_test in dev_dependencies imported from tests', () => {
  const d = project(head + 'dev_dependencies:\n  flutter_test:\n    sdk: flutter\n', { 'test/a_test.dart': "import 'package:flutter_test/flutter_test.dart';\n" });
  assert.ok(!ids(analyze(d)).includes('P03'));
});
test('P04 flags build_runner under dependencies, ignores it under dev_dependencies', () => {
  assert.ok(ids(analyze(project(head + 'dependencies:\n  build_runner: ^2.0.0\n'))).includes('P04'));
  assert.ok(!ids(analyze(project(head + 'dev_dependencies:\n  build_runner: ^2.0.0\n'))).includes('P04'));
});
test('P05 flags version any and ignores a caret range', () => {
  assert.ok(ids(analyze(project(head + 'dependencies:\n  http: any\n', { 'lib/a.dart': "import 'package:http/http.dart';" }))).includes('P05'));
  assert.ok(!ids(analyze(project(head + 'dependencies:\n  http: ^1.0.0\n', { 'lib/a.dart': "import 'package:http/http.dart';" }))).includes('P05'));
});
test('P06 flags git without ref and accepts a ref', () => {
  const bad = head + 'dependencies:\n  x:\n    git:\n      url: https://e.com/x.git\n';
  const good = head + 'dependencies:\n  x:\n    git:\n      url: https://e.com/x.git\n      ref: v1.0.0\n';
  assert.ok(ids(analyze(project(bad, { 'lib/a.dart': "import 'package:x/x.dart';" }))).includes('P06'));
  assert.ok(!ids(analyze(project(good, { 'lib/a.dart': "import 'package:x/x.dart';" }))).includes('P06'));
});
test('P07 flags path dependency only when the package is publishable', () => {
  const body = 'dependencies:\n  y:\n    path: ../y\n';
  const lib = { 'lib/a.dart': "import 'package:y/y.dart';" };
  assert.ok(ids(analyze(project('name: lib\nenvironment:\n  sdk: ^3.4.0\n' + body, lib))).includes('P07'));
  assert.ok(!ids(analyze(project(head + body, lib))).includes('P07'));
});
test('P08 flags a missing or open-ended SDK constraint, accepts a caret range', () => {
  assert.ok(ids(analyze(project('name: a\npublish_to: none\n'))).includes('P08'));
  assert.ok(ids(analyze(project('name: a\npublish_to: none\nenvironment:\n  sdk: ">=2.12.0"\n'))).includes('P08'));
  assert.ok(!ids(analyze(project(head))).includes('P08'));
});
test('P10 flags a missing asset and accepts an existing one', () => {
  const ps = head + 'flutter:\n  assets:\n    - assets/a.png\n    - assets/b.png\n';
  const r = analyze(project(ps, { 'assets/a.png': 'x' }));
  const p10 = r.findings.filter((f) => f.id === 'P10');
  assert.strictEqual(p10.length, 1);
  assert.match(p10[0].detail, /b\.png/);
});
test('P11 flags a duplicate key and P12 a package in both sections', () => {
  const lib = { 'lib/a.dart': "import 'package:http/http.dart';" };
  assert.ok(ids(analyze(project(head + 'dependencies:\n  http: ^1.0.0\n  http: ^1.1.0\n', lib))).includes('P11'));
  assert.ok(ids(analyze(project(head + 'dependencies:\n  http: ^1.0.0\ndev_dependencies:\n  http: ^1.0.0\n', lib))).includes('P12'));
});
test('a clean pubspec scores 100', () => {
  const d = project(head + 'dependencies:\n  http: ^1.0.0\n', { 'lib/a.dart': "import 'package:http/http.dart';" });
  const r = analyze(d);
  assert.strictEqual(r.score, 100);
  assert.deepStrictEqual(r.findings, []);
});
test('comments and quoted values do not confuse the parser', () => {
  const d = project(head + "dependencies:\n  http: '^1.0.0' # pinned\n  # dio: any\n", { 'lib/a.dart': "import 'package:http/http.dart';" });
  assert.deepStrictEqual(ids(analyze(d)), []);
});
