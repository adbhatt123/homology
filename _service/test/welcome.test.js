import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MemoryStore } from '../src/store.js';
import { newApplication, recordDecisionEmail, recordInvitation, setStatus } from '../src/applications.js';
import { welcomeDelivery } from '../src/emails.js';
import { sendWelcome } from '../src/welcome.js';
import { MailError } from '../src/mailer.js';
import { ADMIN, valid } from './helpers.js';

const joinUrl = 'https://join.slack.com/t/homologybio/shared_invite/test';
const make = () => setStatus(newApplication(valid(), new Date().toISOString(), randomUUID()), 'approved', ADMIN, new Date().toISOString());

test('older manual email and invitation records keep their distinct meaning', () => {
  const app = make();
  recordDecisionEmail(app, 'welcome', 'sent', ADMIN, new Date().toISOString());
  assert.equal(welcomeDelivery(app, joinUrl).label, 'Send Slack invite');
  assert.equal(welcomeDelivery(app, joinUrl).message.subject, 'Your Homology Slack invite');
  recordInvitation(app, 'sent', ADMIN, new Date().toISOString());
  assert.equal(welcomeDelivery(app, joinUrl), null);
  const invited = make();
  recordInvitation(invited, 'sent', ADMIN, new Date().toISOString());
  assert.equal(welcomeDelivery(invited, joinUrl).label, 'Send welcome email');
  assert.ok(!welcomeDelivery(invited, joinUrl).message.body.includes(joinUrl));
});

test('an uncertain provider response reuses the original body and key, even after configuration changes', async () => {
  const store = new MemoryStore();
  const app = make();
  await store.create(app);
  let clock = Date.now();
  const seen = [];
  const mailer = { send: async (...args) => {
    seen.push(args);
    if (seen.length === 1) throw new MailError('unreachable');
    return 'accepted-123';
  } };
  const opts = { store, mailer, now: () => new Date(clock), id: app.id, reviewer: ADMIN, via: 'slack', joinUrl };
  await assert.rejects(sendWelcome(opts), { code: 'welcome_unconfirmed' });
  assert.equal((await store.get(app.id)).invitation.status, 'not_sent');
  await assert.rejects(sendWelcome(opts), { code: 'welcome_in_progress' });
  clock += 60_000;
  const doc = await sendWelcome({ ...opts, joinUrl: joinUrl + '-changed' });
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(doc.invitation.providerId, 'accepted-123');
  await assert.rejects(sendWelcome(opts), { code: 'already_recorded' });
});

test('explicit rejection leaves the case unsent and releases the claim', async () => {
  const store = new MemoryStore();
  const app = make();
  await store.create(app);
  const mailer = { send: async () => { throw new MailError('403_not_allowed'); } };
  await assert.rejects(sendWelcome({ store, mailer, now: () => new Date(), id: app.id, reviewer: ADMIN, via: 'slack', joinUrl }), { code: 'welcome_failed' });
  const doc = await store.get(app.id);
  assert.equal(doc.welcomeAttempt, undefined);
  assert.equal(doc.emails.welcome.sentAt, null);
  assert.equal(doc.invitation.status, 'not_sent');
});
