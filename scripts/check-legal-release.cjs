'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const notices = require('../src/assets/legal/notices.json');

function verifyLegalLocales(notice, expected = fs.readdirSync(path.join(__dirname, '../src/assets/i18n'))
  .filter(name => name.endsWith('.json')).map(name => name.slice(0, -5))) {
  assert.ok(Array.isArray(notice.languages), 'Missing legal translations');
  assert.deepEqual(notice.languages.map(entry => entry.lang).sort(), [...expected].sort(),
    'Legal notice languages must match application languages exactly');
  for (const locale of notice.languages) {
    for (const key of ['label', 'draftNotice', 'publisherLabel', 'contactLabel', 'contactPendingNotice']) {
      assert.ok(typeof locale[key] === 'string' && locale[key].trim(), 'Missing ' + key + ': ' + locale.lang);
    }
    assert.equal(locale.sections.length, 7, 'Incomplete legal sections: ' + locale.lang);
    for (const section of locale.sections) {
      for (const key of ['title', 'body']) {
        assert.ok(typeof section[key] === 'string' && section[key].trim(), 'Missing ' + key + ': ' + locale.lang);
      }
    }
    assert.equal(new Set(locale.sections.map(section => section.title)).size, 7, 'Duplicate legal sections: ' + locale.lang);
  }
}
function verifyLegalRelease(notice) {
  assert.equal(notice.status, 'approved', 'Legal notices are still a draft; complete review before release');
  assert.deepEqual(notice.pending, [], 'Legal review has outstanding blockers');
  verifyLegalLocales(notice);
  for (const key of ['name', 'contact', 'securityContact']) {
    assert.ok(typeof notice.publisher[key] === 'string' && notice.publisher[key].trim(),
      'Publisher field missing: ' + key);
  }
  assert.equal(notice.publisher.contactVerified, true, 'Publisher contact verification pending');
  for (const key of ['retention', 'logFields', 'hosting', 'legalBasis', 'recipients']) {
    assert.ok(typeof notice.twister32[key] === 'string' && notice.twister32[key].trim(),
      'Twister32 field missing: ' + key);
  }
}
if (require.main === module) verifyLegalRelease(notices);
module.exports = { verifyLegalRelease, verifyLegalLocales };
