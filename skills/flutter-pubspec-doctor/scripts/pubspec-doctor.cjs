#!/usr/bin/env node
'use strict';
// flutter-pubspec-doctor: zero-dependency pubspec.yaml health check.
const fs = require('fs');
const path = require('path');

const IGNORED_DIRS = new Set(['.git', '.dart_tool', 'build', 'node_modules', '.idea', '.vscode', 'ios', 'android', 'macos', 'windows', 'linux', 'web']);
const DEV_ONLY = new Set(['build_runner', 'flutter_lints', 'lints', 'test', 'flutter_test', 'integration_test', 'mockito', 'mocktail', 'very_good_analysis', 'json_serializable', 'freezed', 'riverpod_generator', 'injectable_generator', 'hive_generator', 'flutter_launcher_icons', 'flutter_native_splash', 'custom_lint', 'dart_code_metrics', 'build_verify']);
// Packages that are used without a Dart import (tooling or config-driven).
const NO_IMPORT_OK = new Set(['flutter', 'flutter_localizations', 'flutter_web_plugins', 'cupertino_icons', 'flutter_test', 'integration_test', 'flutter_lints', 'lints', 'very_good_analysis', 'build_runner', 'flutter_launcher_icons', 'flutter_native_splash', 'custom_lint', 'json_serializable', 'freezed', 'riverpod_generator', 'injectable_generator', 'hive_generator', 'dependency_validator', 'dart_code_metrics', 'build_verify', 'flutter_gen_runner', 'intl_utils', 'pigeon', 'ffigen', 'protoc_plugin', 'import_sorter', 'icons_launcher', 'change_app_package_name', 'rename_app', 'msix', 'test_api']);

function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

// Minimal indentation-based parser: enough for pubspec.yaml.
function parsePubspec(text) {
  const root = {};
  const stack = [{ indent: -1, node: root, lineNo: 0 }];
  const lines = text.split(/\r?\n/);
  const lineOf = {};
  for (let n = 0; n < lines.length; n++) {
    const raw = stripComment(lines[n]).replace(/\s+$/, '');
    if (!raw.trim()) continue;
    const indent = raw.match(/^ */)[0].length;
    const body = raw.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const top = stack[stack.length - 1];
    if (body.startsWith('- ')) {
      if (!Array.isArray(top.node.__list)) top.node.__list = [];
      top.node.__list.push(body.slice(2).trim().replace(/^['"]|['"]$/g, ''));
      continue;
    }
    const m = body.match(/^([^:]+?):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim().replace(/^['"]|['"]$/g, '');
    const val = m[2].trim().replace(/^['"]|['"]$/g, '');
    const parentPath = stack.map((s) => s.key).filter(Boolean).join('.');
    lineOf[(parentPath ? parentPath + '.' : '') + key] = n + 1;
    if (val === '') {
      const child = {};
      top.node[key] = child;
      stack.push({ indent, node: child, key });
    } else {
      top.node[key] = val;
    }
  }
  return { data: root, lineOf };
}

function walk(dir, out, exts) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (IGNORED_DIRS.has(e.name) || e.name.startsWith('.')) continue;
      walk(path.join(dir, e.name), out, exts);
    } else if (exts.some((x) => e.name.endsWith(x))) out.push(path.join(dir, e.name));
  }
}

function collectImports(root) {
  const used = { lib: new Set(), other: new Set() };
  for (const sub of ['lib', 'bin', 'test', 'integration_test', 'tool', 'example']) {
    const files = [];
    walk(path.join(root, sub), files, ['.dart']);
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const re = /^\s*(?:import|export|part)\s+['"]package:([a-zA-Z0-9_]+)\//gm;
      let m;
      while ((m = re.exec(src))) {
        (sub === 'lib' || sub === 'bin' ? used.lib : used.other).add(m[1]);
      }
    }
  }
  return used;
}

function depSpec(v) {
  if (typeof v === 'string') return { kind: 'hosted', version: v };
  if (v && typeof v === 'object') {
    if ('sdk' in v) return { kind: 'sdk', version: v.sdk };
    if ('git' in v) return { kind: 'git', git: v.git, hasRef: !!(v.ref || (v.git && v.git.ref)) };
    if ('path' in v) return { kind: 'path', path: v.path };
    return { kind: 'hosted', version: v.version || '', hosted: v.hosted };
  }
  return { kind: 'hosted', version: '' };
}

function analyze(root) {
  const file = path.join(root, 'pubspec.yaml');
  const findings = [];
  const add = (id, severity, title, detail, fix, line) => findings.push({ id, severity, title, detail, fix, line: line || null });
  if (!fs.existsSync(file)) return { error: 'No pubspec.yaml in ' + root };
  const { data, lineOf } = parsePubspec(fs.readFileSync(file, 'utf8'));
  const name = data.name || '';
  const deps = data.dependencies && typeof data.dependencies === 'object' ? data.dependencies : {};
  const dev = data.dev_dependencies && typeof data.dev_dependencies === 'object' ? data.dev_dependencies : {};
  const used = collectImports(root);
  const all = new Set([...Object.keys(deps), ...Object.keys(dev)]);
  const isPublishable = data.publish_to !== 'none';

  // P01 unused dependency
  for (const d of Object.keys(deps)) {
    if (NO_IMPORT_OK.has(d)) continue;
    // Federated plugin implementations (foo_android, foo_platform_interface...) are loaded by the app-facing package, never imported.
    const fed = d.match(/^(.+)_(android|ios|darwin|macos|linux|windows|web|platform_interface)$/);
    if (fed && (deps[fed[1]] || dev[fed[1]])) continue;
    if (!used.lib.has(d)) {
      const onlyTests = used.other.has(d);
      add('P01', onlyTests ? 'warn' : 'warn', onlyTests ? 'Dependency used only in test/tool code' : 'Unused dependency',
        `"${d}" is under dependencies but no file in lib/ or bin/ imports it${onlyTests ? ' (only test/tool code does)' : ''}.`,
        onlyTests ? `Move "${d}" to dev_dependencies.` : `Remove "${d}" if nothing uses it (check generated code, build.yaml and platform code first).`,
        lineOf['dependencies.' + d]);
    }
  }
  // P02 undeclared import
  const everyUsed = new Set([...used.lib, ...used.other]);
  for (const u of everyUsed) {
    if (u === name) continue;
    if (!all.has(u) && !(data.dependency_overrides && data.dependency_overrides[u])) {
      add('P02', 'error', 'Import of a package that is not in pubspec.yaml',
        `Code imports package:${u}/ but "${u}" is not declared in dependencies or dev_dependencies.`,
        `Run "flutter pub add ${u}" (or fix the import).`, null);
    }
  }
  // P03 dev package imported from lib/
  for (const d of Object.keys(dev)) {
    if (used.lib.has(d) && !deps[d] && !['flutter_test', 'integration_test'].includes(d)) {
      add('P03', 'error', 'dev_dependency imported from lib/',
        `"${d}" is only in dev_dependencies but lib/ or bin/ imports it, so release builds can break.`,
        `Move "${d}" to dependencies.`, lineOf['dev_dependencies.' + d]);
    }
  }
  // P04 dev-only tool in dependencies
  for (const d of Object.keys(deps)) {
    if (DEV_ONLY.has(d) && !used.lib.has(d)) {
      add('P04', 'warn', 'Dev-only tool listed under dependencies',
        `"${d}" is a build/test/lint tool but sits under dependencies, so it ships in your dependency graph.`,
        `Move "${d}" to dev_dependencies.`, lineOf['dependencies.' + d]);
    }
  }
  // P05 any / empty version
  for (const section of ['dependencies', 'dev_dependencies']) {
    const obj = section === 'dependencies' ? deps : dev;
    for (const [d, v] of Object.entries(obj)) {
      const s = depSpec(v);
      if (s.kind === 'hosted' && (s.version === 'any' || s.version === '')) {
        add('P05', 'error', 'Unconstrained dependency version',
          `"${d}" has ${s.version === 'any' ? 'version "any"' : 'no version constraint'}; any future major release can break your build.`,
          `Pin a range, for example "${d}: ^<current version>" (see pubspec.lock).`, lineOf[section + '.' + d]);
      }
      if (s.kind === 'git' && !s.hasRef) {
        add('P06', 'warn', 'Git dependency without a pinned ref',
          `"${d}" comes from git with no ref, so every "pub upgrade" follows the default branch.`,
          'Add ref: <tag or commit hash>.', lineOf[section + '.' + d]);
      }
      if (s.kind === 'path' && section === 'dependencies' && isPublishable) {
        add('P07', 'warn', 'Path dependency in a package that can be published',
          `"${d}" uses path: ${s.path}. pub.dev rejects path dependencies.`,
          'Set publish_to: none for apps, or depend on a hosted version.', lineOf[section + '.' + d]);
      }
    }
  }
  // P08 environment constraint
  const env = data.environment && typeof data.environment === 'object' ? data.environment : null;
  if (!env || !env.sdk) {
    add('P08', 'error', 'No Dart SDK constraint', 'environment.sdk is missing.', "Add environment:\n  sdk: ^3.x.y (match the Flutter version you build with).", null);
  } else if (/^>=?\s*[\d.]+\s*$/.test(env.sdk.replace(/['"]/g, '')) ) {
    add('P08', 'warn', 'Open-ended Dart SDK constraint', `environment.sdk is "${env.sdk}" with no upper bound.`, 'Use a caret range such as ^3.4.0.', lineOf['environment.sdk']);
  } else {
    const m = env.sdk.match(/(\d+)\.(\d+)/);
    if (m && Number(m[1]) < 3) {
      add('P09', 'warn', 'Dart 2 SDK constraint', `environment.sdk "${env.sdk}" allows Dart 2 (no null safety guarantee).`, 'Raise to ^3.x.', lineOf['environment.sdk']);
    }
  }
  // P10 missing assets
  const flutter = data.flutter && typeof data.flutter === 'object' ? data.flutter : null;
  if (flutter && flutter.assets && Array.isArray(flutter.assets.__list)) {
    for (const a of flutter.assets.__list) {
      if (a.includes('*') || a.includes('${')) continue;
      const p = path.join(root, a);
      if (!fs.existsSync(p)) {
        add('P10', 'error', 'Asset declared in pubspec.yaml does not exist', `"${a}" is listed under flutter: assets: but the file or folder is missing; the build fails or the image never loads.`, `Create ${a} or remove the entry.`, null);
      }
    }
  }
  // P11 duplicate keys inside dependencies (yaml last-wins hides a conflict)
  const seen = new Map();
  let section = null;
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((l, i) => {
    const c = stripComment(l);
    const top = c.match(/^([a-z_]+):\s*$/);
    if (top) { section = top[1]; seen.clear(); return; }
    const m = c.match(/^  ([a-zA-Z0-9_]+):/);
    if (m && (section === 'dependencies' || section === 'dev_dependencies')) {
      const key = section + '.' + m[1];
      if (seen.has(key)) add('P11', 'error', 'Duplicate dependency key', `"${m[1]}" appears twice in ${section} (lines ${seen.get(key)} and ${i + 1}); the later one silently wins.`, 'Delete one of them.', i + 1);
      else seen.set(key, i + 1);
    }
  });
  // P12 same package in both dependencies and dev_dependencies
  for (const d of Object.keys(deps)) {
    if (d in dev) add('P12', 'warn', 'Package listed in dependencies and dev_dependencies', `"${d}" is declared in both sections.`, 'Keep only the correct one.', lineOf['dev_dependencies.' + d]);
  }
  const weight = { error: 12, warn: 5 };
  const score = Math.max(0, 100 - findings.reduce((s, f) => s + (weight[f.severity] || 3), 0));
  return { root, package: name, score, counts: { dependencies: Object.keys(deps).length, dev_dependencies: Object.keys(dev).length }, findings };
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const mi = args.indexOf('--min-score');
  const minScore = mi >= 0 ? Number(args[mi + 1]) : null;
  const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--min-score') || '.';
  const res = analyze(path.resolve(target));
  if (res.error) { console.error(res.error); process.exit(2); }
  if (json) console.log(JSON.stringify(res, null, 2));
  else {
    console.log(`pubspec health: ${res.score}/100  (${res.package || 'unnamed'}; ${res.counts.dependencies} deps, ${res.counts.dev_dependencies} dev)`);
    if (!res.findings.length) console.log('No findings.');
    for (const f of res.findings) {
      console.log(`\n[${f.id}] ${f.severity.toUpperCase()}  ${f.title}${f.line ? '  (pubspec.yaml:' + f.line + ')' : ''}\n  ${f.detail}\n  Fix: ${f.fix}`);
    }
  }
  if (minScore !== null && res.score < minScore) process.exit(1);
}

if (require.main === module) main();
module.exports = { analyze, parsePubspec };
