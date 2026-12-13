'use strict';

// Enforce the validated migration baseline without preventing new unit tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const filename = process.argv[2];
assert.ok(filename, 'Usage: node scripts/check-vitest-results.cjs <report.json>');
const report = JSON.parse(fs.readFileSync(filename, 'utf8'));
assert.ok(Number.isInteger(report.numTotalTests) && report.numTotalTests >= 607,
  'Vitest discovered fewer than the validated 607 tests');
assert.equal(report.numPassedTests, report.numTotalTests, 'All discovered tests must pass');
assert.equal(report.numFailedTests, 0, 'No failed tests');
assert.equal(report.numPendingTests, 0, 'No skipped tests');
assert.equal(report.numTodoTests, 0, 'No TODO tests');
console.log('Vitest regression baseline verified:', report.numPassedTests, '/', report.numTotalTests);
