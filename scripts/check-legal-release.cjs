'use strict';
const assert = require('node:assert/strict');
const notices = require('../src/assets/legal/notices.json');

function verifyLegalRelease(notice) {
  assert.equal(notice.status, 'approved', 'Legal notices are still a draft; complete review before release');
  assert.deepEqual(notice.pending, [], 'Legal review has outstanding blockers');
  for (const key of ['name', 'contact', 'securityContact']) {
    assert.ok(typeof notice.publisher[key] === 'string' && notice.publisher[key].trim(),
      'Publisher field missing: ' + key);
  }
  for (const key of ['retention', 'logFields', 'hosting', 'legalBasis', 'recipients']) {
    assert.ok(typeof notice.twister32[key] === 'string' && notice.twister32[key].trim(),
      'Twister32 field missing: ' + key);
  }
}
if (require.main === module) verifyLegalRelease(notices);
module.exports = { verifyLegalRelease };
