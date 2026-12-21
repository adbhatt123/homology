import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, LIMITS, OPTIONAL, normalizeLinkedin, validateApplication } from '../src/validate.js';
import { valid } from './helpers.js';

test('a complete application passes', () => {
  const r = validateApplication(valid());
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, {});
});

const MUST_ANSWER = FIELDS.filter((f) => !OPTIONAL.includes(f));

test('eight fields are required, and how they heard about Homology is the one that is not', () => {
  assert.equal(MUST_ANSWER.length, 8);
  assert.deepEqual(OPTIONAL, ['heardFrom']);
  for (const field of MUST_ANSWER) {
    for (const empty of ['', '   ', undefined, null, 42]) {
      const r = validateApplication(valid({ [field]: empty }));
      assert.equal(r.ok, false, `${field} = ${JSON.stringify(empty)} should fail`);
      assert.deepEqual(Object.keys(r.errors), [field]);
    }
  }
});

test('an empty submission reports all eight required fields', () => {
  const r = validateApplication({});
  assert.deepEqual(Object.keys(r.errors).sort(), [...MUST_ANSWER].sort());
});

test('how they heard about Homology is kept when given and never blocks an application', () => {
  const given = validateApplication(valid({ heardFrom: '  Arthur mentioned it at the dinner.  ' }));
  assert.equal(given.ok, true);
  assert.equal(given.values.heardFrom, 'Arthur mentioned it at the dinner.');

  // A page that was open or cached before the question existed sends no answer at all.
  const { heardFrom, ...olderPage } = valid();
  for (const input of [olderPage, valid({ heardFrom: '' }), valid({ heardFrom: '   ' }), valid({ heardFrom: null }), valid({ heardFrom: 42 })]) {
    const r = validateApplication(input);
    assert.equal(r.ok, true);
    assert.equal(r.values.heardFrom, '');
  }

  assert.ok(validateApplication(valid({ heardFrom: 'x'.repeat(LIMITS.heardFrom + 1) })).errors.heardFrom);
});

test('email must look like an email', () => {
  for (const bad of ['nope', 'a@b', 'a b@c.org', '@c.org']) {
    assert.ok(validateApplication(valid({ email: bad })).errors.email, bad);
  }
});

test('LinkedIn must be a profile URL and is tidied', () => {
  assert.equal(normalizeLinkedin('linkedin.com/in/jane'), 'https://linkedin.com/in/jane');
  assert.equal(normalizeLinkedin('  HTTP://www.LinkedIn.com/in/jane/?utm=x#top '), 'https://www.linkedin.com/in/jane/');
  for (const bad of ['example.com/in/jane', 'linkedin.com', 'linkedin.com/company/acme', 'linkedin.com.evil.org/in/x', 'javascript:alert(1)', 'https://user:pw@linkedin.com/in/x']) {
    assert.equal(normalizeLinkedin(bad), null, bad);
    assert.ok(validateApplication(valid({ linkedinUrl: bad })).errors.linkedinUrl, bad);
  }
});

test('answers are kept as written', () => {
  const text = 'Line one.\r\n\r\n  Indented line with  two spaces.\tTab. Ünïcode ok.';
  const r = validateApplication(valid({ workingOn: `  ${text}  ` }));
  assert.equal(r.values.workingOn, 'Line one.\n\n  Indented line with  two spaces.\tTab. Ünïcode ok.');
});

test('each field has a length limit', () => {
  for (const field of FIELDS.filter((f) => f !== 'linkedinUrl' && f !== 'email')) {
    const r = validateApplication(valid({ [field]: 'x'.repeat(LIMITS[field] + 1) }));
    assert.ok(r.errors[field], field);
    assert.equal(validateApplication(valid({ [field]: 'x'.repeat(LIMITS[field]) })).ok, true, field);
  }
});

test('people without a company or a title can apply', () => {
  for (const roleAndOrg of ['Student', 'Independent researcher', 'Exploring my next step']) {
    assert.equal(validateApplication(valid({ roleAndOrg })).ok, true);
  }
});
