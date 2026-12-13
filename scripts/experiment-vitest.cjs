'use strict';

// First stage of the migration only: keep Karma and security overrides intact.
// Run against a disposable checkout, not a production wallet.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
process.chdir(root);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const head = file => JSON.parse(execFileSync('git', ['show', 'HEAD:' + file], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
const tracked = () => execFileSync('git', ['ls-files', '-z', 'src'], { encoding: 'utf8' }).split('\0').filter(Boolean);

// Parse the test source instead of matching arbitrary comments with a regexp.
// Only change empty arrow callbacks on the two known asynchronous spy methods.
// Insertion preserves comments and leaves every existing nonempty callback intact.
function repairAsyncStubs(source, file) {
  const ts = require('typescript');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edits = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'mockImplementation' && node.arguments.length === 1) {
      const spy = node.expression.expression;
      const callback = node.arguments[0];
      if (ts.isCallExpression(spy) && ts.isPropertyAccessExpression(spy.expression) &&
          ts.isIdentifier(spy.expression.expression) && spy.expression.expression.text === 'vi' &&
          spy.expression.name.text === 'spyOn' && spy.arguments.length === 2 &&
          ts.isStringLiteral(spy.arguments[1]) &&
          ['ngOnInit', 'checkNodeAvailability'].includes(spy.arguments[1].text) &&
          ts.isArrowFunction(callback) && callback.parameters.length === 0 &&
          ts.isBlock(callback.body) && callback.body.statements.length === 0) {
        const closing = callback.body.end - 1;
        assert.equal(source[closing], '}', 'Expected closing stub brace');
        edits.push(closing);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  for (const pos of edits.sort((a, b) => b - a)) {
    const lineStart = source.lastIndexOf('\n', pos - 1) + 1;
    const indent = source.slice(lineStart, pos);
    if (indent.trim() === '') {
      // Insert ahead of the closing-brace indentation; no blank trailing spaces.
      source = source.slice(0, lineStart) + indent + '  return undefined as never;\n' + source.slice(lineStart);
    } else {
      source = source.slice(0, pos) + '\nreturn undefined as never;\n' + source.slice(pos);
    }
  }
  return source;
}

// Zone.js patches Vitest's global lifecycle and test functions, not the
// imported bindings. Preserve imported vi, expect and types; use only the
// patched globals for registration. No changes to test bodies or assertions.
function useZonePatchedGlobals(source, file) {
  const ts = require('typescript');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const names = new Set(['describe', 'suite', 'it', 'test', 'beforeEach',
    'afterEach', 'beforeAll', 'afterAll']);
  const edits = [];
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== 'vitest') continue;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const retained = [];
    for (const element of bindings.elements) {
      if (!element.isTypeOnly && !clause.isTypeOnly && names.has((element.propertyName || element.name).text)) {
        assert.ok(!element.propertyName || element.propertyName.text === element.name.text,
          'Review aliased Vitest hook in ' + file);
      } else {
        retained.push(element.getText(ast));
      }
    }
    if (retained.length === bindings.elements.length) continue;
    if (retained.length) {
      edits.push([bindings.getStart(ast), bindings.end, '{ ' + retained.join(', ') + ' }']);
    } else if (clause.name) {
      edits.push([clause.getStart(ast), clause.end, clause.name.getText(ast)]);
    } else {
      edits.push([statement.getStart(ast), statement.end, '']);
    }
  }
  for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) {
    source = source.slice(0, start) + replacement + source.slice(end);
  }
  return source;
}

function verifyAsyncStubRepair() {
  const prefix = "vi.spyOn(component, 'ngOnInit').mockImplementation(() => {";
  const comments = '/* fixture */'.repeat(2048);
  const original = prefix + comments + '});';
  const expected = prefix + comments + '\nreturn undefined as never;\n});';
  assert.equal(repairAsyncStubs(original, 'fixture.spec.ts'), expected);
  assert.equal(repairAsyncStubs(expected, 'fixture.spec.ts'), expected, 'Repair must be idempotent');
  const indented = prefix + '\n      // preserve this comment\n    });';
  const indentedExpected = prefix + '\n      // preserve this comment\n      return undefined as never;\n    });';
  assert.equal(repairAsyncStubs(indented, 'fixture.spec.ts'), indentedExpected);
  const imports = "import { describe, beforeEach, it, vi, expect, type Mock } from 'vitest';\nit('works', () => {});";
  const importsExpected = "import { vi, expect, type Mock } from 'vitest';\nit('works', () => {});";
  assert.equal(useZonePatchedGlobals(imports, 'fixture.spec.ts'), importsExpected);
  assert.equal(useZonePatchedGlobals(importsExpected, 'fixture.spec.ts'), importsExpected);
  const realCallback = prefix + 'return Promise.resolve();});';
  assert.equal(repairAsyncStubs(realCallback, 'fixture.spec.ts'), realCallback);
  const unrelated = "vi.spyOn(component, 'other').mockImplementation(() => {});";
  assert.equal(repairAsyncStubs(unrelated, 'fixture.spec.ts'), unrelated);
}

switch (process.argv[2]) {
case 'verify-lock': {
  const prior = head('package.json');
  const current = read('package.json');
  assert.deepEqual(current.dependencies, prior.dependencies, 'Production declarations changed');
  assert.deepEqual(current.overrides, prior.overrides, 'Security overrides changed');
  assert.deepEqual(current.scripts, prior.scripts, 'Existing lifecycle/security scripts changed');
  for (const [name, version] of Object.entries(prior.devDependencies)) {
    assert.equal(current.devDependencies[name], version, 'Existing dev declaration changed: ' + name);
  }
  const old = head('package-lock.json');
  const lock = read('package-lock.json');
  assert.equal(lock.lockfileVersion, 2, 'Preserve both lockfile sections for existing security tests');
  for (const [name, entry] of Object.entries(old.packages)) {
    if (!name || entry.dev) continue;
    assert.equal(lock.packages[name]?.version, entry.version, 'Production lock version/path changed: ' + name);
    assert.equal(lock.packages[name]?.integrity, entry.integrity, 'Production integrity changed: ' + name);
  }
  const changes = Object.entries(lock.packages).filter(([name, entry]) => old.packages[name]?.version !== entry.version).map(([name, entry]) => [name, old.packages[name]?.version || null, entry.version]);
  write('vitest-experiment/lock-changes.json', changes);
  break;
}
case 'configure': {
  const a = read('angular.json');
  const architect = a.projects.nault.architect;
  const opts = architect.test.options;
  assert.equal(architect.test.builder, '@angular/build:unit-test');
  assert.equal(opts.runner, 'karma');
  opts.runner = 'vitest';
  delete opts.runnerConfig;
  opts.browsers = ['chromiumHeadless'];
  const poly = architect.build.configurations.testing.polyfills;
  assert.ok(poly.includes('zone.js/testing'));
  if (!poly.includes('zone.js/plugins/vitest-patch')) poly.push('zone.js/plugins/vitest-patch');
  write('angular.json', a);
  const ts = read('src/tsconfig.spec.json');
  ts.compilerOptions.types = ['vitest/globals', 'node'];
  // Root tsconfig limits typeRoots to @types and src/typings. Vitest's own
  // declarations live in node_modules/vitest, not in @types.
  ts.compilerOptions.typeRoots = ['../node_modules/@types', './typings', '../node_modules'];
  write('src/tsconfig.spec.json', ts);
  break;
}
case 'repair-known-types': {
  verifyAsyncStubRepair();
  // The Angular schematic scans project-wide *.spec.ts files, including
  // Playwright E2E specs. They already use a different runner and must not
  // be converted. Preserve the exact tracked source from this CI checkout.
  const e2e = 'e2e/wallet-launch.spec.ts';
  const originalE2e = execFileSync('git', ['show', 'HEAD:' + e2e]);
  assert.ok(originalE2e.toString('utf8').includes("from '@playwright/test'"), 'Expected Playwright E2E suite');
  if (!fs.readFileSync(e2e).equals(originalE2e)) {
    fs.writeFileSync(e2e, originalE2e);
    console.log('Restored unchanged Playwright E2E suite: ' + e2e);
  }
  assert.ok(fs.readFileSync(e2e).equals(originalE2e), 'Playwright E2E source must remain unchanged');
  // The official schematic does not visit shared, non-spec test helpers.
  const helper = 'src/testing/component-test.module.ts';
  let code = fs.readFileSync(helper, 'utf8');
  assert.ok(code.includes("spyOn(LedgerService.prototype, 'checkBrowserSupport').and.returnValue(Promise.resolve());"));
  assert.ok(code.includes("spyOn(MusigService.prototype, 'getWASM').and.returnValue(EMPTY);"));
  code = "import { vi } from 'vitest';\n" + code
    .replace("spyOn(LedgerService.prototype, 'checkBrowserSupport').and.returnValue(Promise.resolve());", "vi.spyOn(LedgerService.prototype, 'checkBrowserSupport').mockReturnValue(Promise.resolve());")
    .replace("spyOn(MusigService.prototype, 'getWASM').and.returnValue(EMPTY);", "vi.spyOn(MusigService.prototype, 'getWASM').mockReturnValue(EMPTY);");
  fs.writeFileSync(helper, code);
  // Address the exact patterns reported by the previous experiment. An absent
  // lastCall still throws at runtime, as it did with Jasmine mostRecent().args.
  for (const file of tracked().filter(file => file.endsWith('.spec.ts'))) {
    const source = fs.readFileSync(file, 'utf8');
    const fixed = source
      .replace(/\.mockResolvedValue\(\)/g, '.mockResolvedValue(undefined)')
      .replace(/vi\.spyOn<any>\(\s*service\s*,/g, 'vi.spyOn(service as any,')
      .replace(/vi\.spyOn<any>/g, 'vi.spyOn<any, any>')
      .replace(/\.mock\.lastCall(?=\[|;)/g, '.mock.lastCall!');
    // The old Jasmine stubs deliberately return undefined even for methods
    // declared async or boolean. Keep their runtime behaviour and call tracking,
    // with an explicit test-only cast at the affected mock boundaries.
    let repaired = fixed;
    const stubMethods = ['isNetworkOnline', 'checkNodeAvailability', 'loadLedger',
      'activateFailover', 'fetch', 'getHashWebGL', 'refresh'];
    for (const method of stubMethods) {
      const pattern = new RegExp("(['\"]" + method + "['\"]\\)\\.mockReturnValue\\()undefined(\\))", 'g');
      repaired = repaired.replace(pattern, '$1undefined as never$2');
    }
    // Angular's schematic turns .and.stub() into a void callback; retain the
    // intentional undefined result for these typed async lifecycle/probe stubs.
    repaired = repairAsyncStubs(repaired, file);
    repaired = useZonePatchedGlobals(repaired, file);
    if (file.endsWith('/receivable-push.service.spec.ts')) {
      repaired = repaired.replace(/\(service\.isInstalledPwa as Mock\)\.and\.callThrough\(\)/g,
        '(service.isInstalledPwa as Mock).mockImplementation(ReceivablePushService.prototype.isInstalledPwa)');
    }
    if (file.endsWith('/wallet.service.spec.ts')) {
      repaired = repaired.replace(/vi\.spyOn\(service,\s*'createLedgerAccount'\)/g,
        "vi.spyOn(service as { createLedgerAccount: (index: number) => Promise<any> }, 'createLedgerAccount')");
    }
    if (repaired !== source) fs.writeFileSync(file, repaired);
  }
  // No test exclusions, assertion removal or changes to production code.
  const changed = execFileSync('git', ['diff', '--name-only', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const file of changed) assert.ok(
    ['package.json', 'package-lock.json', 'angular.json', 'src/tsconfig.spec.json', helper].includes(file) ||
    file.startsWith('src/') && file.endsWith('.spec.ts'),
    'Unexpected schematic change: ' + file
  );
  break;
}
case 'parity': {
  const expected = Number(fs.readFileSync('vitest-experiment/karma-count.txt', 'utf8'));
  const r = read('vitest-experiment/vitest.json');
  assert.ok(expected >= 607);
  assert.equal(r.numTotalTests, expected, 'Number of discovered tests changed');
  assert.equal(r.numPassedTests, expected, 'All original tests must pass');
  assert.equal(r.numFailedTests, 0);
  assert.equal(r.numPendingTests || 0, 0, 'No skipped tests');
  assert.equal(r.numTodoTests || 0, 0, 'No TODO tests');
  console.log('Karma / Vitest parity:', expected, '/', r.numPassedTests);
  break;
}
default: throw Error('Expected verify-lock, configure, repair-known-types or parity');
}
