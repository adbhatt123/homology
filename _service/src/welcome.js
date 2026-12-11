import { DomainError, recordInvitation, recordDecisionEmail } from './applications.js';
import { welcomeDelivery } from './emails.js';
import { MailError } from './mailer.js';

// Resend retains an idempotency key for 24 hours. Stop early if a previous
// request had an uncertain result so the same welcome cannot go out twice.
const SAFE_RETRY_MS = 23 * 60 * 60 * 1000;
const LEASE_MS = 15_000;

export async function sendWelcome({ store, mailer, now, id, reviewer, via, joinUrl }) {
  if (!mailer) throw new DomainError('mail_off', 'The Homology email sender is unavailable.', 503);
  const time = now();
  const claimed = await store.update(id, (app) => {
    if (app.status !== 'approved') throw new DomainError('wrong_status', 'Approve this applicant before sending a welcome email.', 409);
    const delivery = welcomeDelivery(app, joinUrl);
    if (!delivery) throw new DomainError('already_recorded', 'This applicant has already received the welcome and invitation steps on record.', 409);
    const previous = app.welcomeAttempt;
    if (previous && time - Date.parse(previous.startedAt) >= SAFE_RETRY_MS) {
      throw new DomainError('check_delivery', 'Check this delivery in Resend before trying again. Its outcome is unconfirmed.', 409);
    }
    if (previous && time - Date.parse(previous.triedAt) < LEASE_MS) {
      throw new DomainError('welcome_in_progress', 'This welcome email is already being sent.', 409);
    }
    app.welcomeAttempt = {
      ...(previous || { startedAt: time.toISOString(), reviewer, via, ...delivery }),
      triedAt: time.toISOString(),
    };
    return app;
  });
  if (!claimed) throw new DomainError('not_found', 'This application no longer exists.', 404);

  const attempt = claimed.welcomeAttempt;
  let providerId;
  try {
    providerId = await mailer.send(attempt.message, 'homology-welcome/' + id + '/' + (attempt.includesInvite ? 'invite' : 'welcome'));
  } catch (err) {
    // These are explicit refusals. A timeout, server failure or idempotency
    // conflict is ambiguous and must retain the original payload and key.
    if (err instanceof MailError && /^(400|401|403|422|429)(_|$)/.test(err.code)) {
      await store.update(id, (app) => {
        if (app.welcomeAttempt?.triedAt === attempt.triedAt) delete app.welcomeAttempt;
        return app;
      });
      throw new DomainError('welcome_failed', 'The email provider rejected this welcome. Check the sender settings and try again.', 502);
    }
    throw new DomainError('welcome_unconfirmed', 'Delivery is unconfirmed. Try the same Send button again in a minute.', 503);
  }

  return store.update(id, (app) => {
    if (!app.welcomeAttempt) return app;
    delete app.welcomeAttempt;
    const sentAt = now().toISOString();
    if (attempt.includesWelcome) {
      recordDecisionEmail(app, 'welcome', 'sent', attempt.reviewer, sentAt);
      app.emails.welcome.providerId = providerId;
      app.history.at(-1).via = attempt.via;
    }
    if (attempt.includesInvite) {
      recordInvitation(app, 'sent', attempt.reviewer, sentAt, 'welcome_email');
      app.invitation.providerId = providerId;
      app.history.at(-1).via = attempt.via;
    }
    return app;
  });
}
