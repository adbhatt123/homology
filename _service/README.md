# Homology application service

The public site (`index.html`, served by GitHub Pages) is a static page and cannot keep anything private. This small service does the two things the page cannot:

1. **Receives applications** from the form on homology.bio and stores them privately as "Pending review".
2. **Serves the review view** at `/review`, where authorized reviewers read applications, decide, keep private notes and record Slack invitations. Its Introductions tab tracks who has been introduced to whom.
3. **Optionally posts each application to the reviewers' private Slack channel**, where the same reviewers can decide with buttons. See "Review in Slack" below.

The folder name starts with an underscore so GitHub Pages leaves it out of the published site.

## The flow, and what is kept separate

| Step | Who | What happens | What does not happen |
| --- | --- | --- | --- |
| Apply | Anyone | One record is stored with status `pending`. If the receipt is switched on, the applicant is emailed a short "we got it" note | No Slack access, no sign-in, and the receipt says nothing about the outcome |
| Call (optional) | A reviewer | Status becomes `call`. The reviewer emails the applicant an invite to a short intro call from their own inbox, then records that it went out | Nothing is decided and nobody is invited |
| Decide | A reviewer | Status becomes `approved` or `declined`, with who and when. This can follow a call or skip it | Nobody is invited |
| Welcome | A reviewer after approval | Preview the email on the private Slack card or review page. **Send welcome + invite** emails the applicant the configured Homology join link and records both steps on provider acceptance. | Approval alone never sends a message |
| Invite only | A reviewer after an earlier manual welcome | **Send Slack invite** sends the join link without repeating the welcome. Earlier individual Slack invitations remain on record. | Sending the link does not mark the applicant as joined |

Rules the server enforces (see `src/applications.js`, covered by `test/flow.test.js`):

- A new application is always `pending`. Anything else an applicant sends is ignored.
- No application is dropped out of sight. One that trips the spam check is saved and marked for a reviewer (see "The spam check").
- A call invite can only be recorded while the application is at the `call` stage. A call, however it goes, grants nothing.
- A welcome email can only be recorded for an `approved` application, and a decline email for a `declined` one. If the decision changes later the record stays, because the email did go out.
- An invitation can only be recorded while the application is `approved`.
- While an invitation is on record, the decision cannot be changed. Revoke the invitation in Slack and clear the record first.
- Every decision, note edit and invitation record is stored with the reviewer's email and the time, in the application's history.
- Dinner requests live in Luma. Nothing here reads them, so a dinner request or approval cannot create a membership.

### The intro call

Reviewers can move an application to an intro call before deciding. The idea is a 15 minute conversation to learn what the person is working on and who they want to meet, so introductions are better. It is optional per application: "Approve without a call" and "Decline" stay available from the start.

At the call stage the review view and the Slack message offer two steps:

1. **Write the invite.** A link opens a ready-to-send draft in the reviewer's own Gmail, addressed to the applicant. This service never sends email. The wording is in `src/emails.js`.
2. **Record call invite sent.** So the other reviewers know. It can be cleared if pressed by mistake.

After the call, the reviewer writes what they learned in the private notes, then approves or declines.

**Adding the booking link.** Until a link is set, the draft asks the applicant to suggest a couple of times. To switch to a booking link, add one line to `_service/env.yaml` and deploy:

```yaml
CALL_BOOKING_URL: "https://cal.com/your-name/intro"
```

Nothing else changes: the draft then says "You can pick a time here:" followed by the link, in both the review view and Slack.

### The spam check

The form on the site has one field that people never see. A bot that fills in every field fills that one too.

A filled hidden field does not prove a bot, though. A browser's autofill or a password manager can fill it for a real person, who then sees "Thanks for applying" like anyone else. So the service never throws such an application away:

- It is checked and saved like any other, with status `pending`.
- It is marked. The review view shows a "Check for spam" label and the Slack message says so under the name.
- It gets no receipt email, because a bot may have typed someone else's address.
- A reviewer then treats it like any other application: move it to a call, approve it, or decline it.

What was typed into the hidden field is not kept. If the form has a mistake in it, the applicant is told about the mistake as usual, whatever the hidden field holds.

The field is called `leave_blank` on the page and is hidden with `display: none`, so that autofill leaves it alone. The service also accepts the older name `company_website`, for pages that were open or cached before the name changed. Both names are in `TRAP_FIELDS` in `src/server.js`, and `test/spamcheck.test.js` checks that the page and the service agree.

Before 2026-11-24 a filled hidden field made the service answer "Thanks" and keep nothing. One real application was lost that way, which is why it works like this now.

### How they heard about Homology

The form asks "How did you hear about Homology?" as its ninth question, added on 2026-12-21. The page asks everyone for an answer. The service saves an application without one, as an empty answer, so a page that was open or cached before the question existed can still send. `OPTIONAL` in `src/validate.js` holds that rule.

Reviewers see the answer as "Heard about us" with the other facts in the review view and in Slack, and the review view's search looks at it too. Applications from before the question was added have no answer, so the line is left out for them.

### The receipt

This is the one email the service sends by itself. When an application is saved, the applicant gets a short note: we got it, you'll hear back from us soon. It is plain text, holds no link, and says nothing about the outcome. The wording is in `src/emails.js`.

It goes out through Resend from an address on homology.bio (see `src/mailer.js`). Things worth knowing:

- **It cannot be used to send someone else's text.** The subject, sender and body are fixed. The only thing in it an applicant typed is a first name, and only if it is made of letters.
- **One address gets at most one receipt a day**, however many times it is entered into the form. Every application is still saved.
- **It never blocks an application.** The application is saved first. If the mail service is down the failure is logged, the reviewers still see the application, and the review view shows "Not emailed".
- **Nothing is sent for a submission that is not saved**: an invalid one, or one past the rate limit.
- **Nothing is sent for an application that trips the spam check** (see below). It is saved, and a reviewer looks first.

To switch it on:

1. Add the domain in Resend and create the DNS records it lists (a DKIM record, plus an MX and an SPF record on a `send` subdomain).
2. Create a Resend API key that can only send, and store it:

   ```bash
   pbpaste | gcloud secrets create homology-resend-api-key --project PROJECT_ID --data-file=-
   gcloud secrets add-iam-policy-binding homology-resend-api-key --project PROJECT_ID \
     --member serviceAccount:homology-applications@PROJECT_ID.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
   ```

3. Add the sender to `_service/env.yaml`, and where replies should go:

   ```yaml
   EMAIL_FROM: "Homology <hello@homology.bio>"
   EMAIL_REPLY_TO: "first.reviewer@example.org"
   ```

4. Deploy with `RESEND_API_KEY=homology-resend-api-key:latest` added to `--set-secrets`.

To switch it off, remove the two lines and the secret from the deploy command.

### Welcome and decline emails

When the Homology sender is connected, approval shows a preview and a send button in Slack and in the review page. The email is addressed to the approved applicant. The reviewer can send it from either surface. Decline and intro-call emails still open as Gmail drafts.

### Slack invitations

Configure `HOMOLOGY_SLACK_JOIN_URL` as a Secret Manager reference to the Homology workspace join link saved in Funnel. Update the secret when the workspace rotates its link. The public site and public configuration endpoint do not expose it. With the link configured, the welcome includes the invitation. Without it, a welcome email and an individual invitation are separate steps. If the Homology email sender is disabled, reviewers can use the manual process.

The application records provider acceptance separately from workspace membership. Concurrent sends share a transactional claim, and a provider retry uses the same message and idempotency key. If a request times out, use the same button again after a minute. Unconfirmed sends older than 23 hours need reconciliation against the provider’s history before a further attempt. Sending is always initiated by a reviewer.

## Introductions

Introductions are what members were promised, so the review view has an Introductions tab to keep track of them. It records; it never contacts anyone. A reviewer makes the introduction themselves and notes it here.

- **Record an introduction.** For one approved member, with another approved member or with someone outside Homology. An outsider is recorded by name and a short description only, with no contact details.
- **Where it stands.** Suggested, Both asked, Made, Happened, or Dropped. "Both asked" is its own step so each side can agree before they are connected. Every change is kept with who made it and when.
- **Owed an introduction.** Approved members who have not been part of a made introduction yet, longest wait first, each with what they asked for in their application.
- **Possible fits.** For each of those members, up to three other members whose answers share words with what the person asked for. This is a word-overlap guide that runs in the reviewer's browser. Nothing is sent to any outside service, and it is not a recommendation.

Rules the server enforces (see `src/introductions.js`, covered by `test/introductions.test.js`): both people must be approved members when it is recorded, never the same person, and exactly one of "another member" or "someone outside". Recording or updating one changes no application and sends nothing by email or to Slack.

They are stored beside the applications, in the same private database, in their own collection.

## Review in Slack

When the Slack settings are present, each new application is posted to one private channel, and reviewers can press Move to call, Approve, Decline, Move back to pending, Record call invite sent, Record welcome email sent, Record decline email sent, Record invitation sent, Mark as joined, Clear invitation record and Add note there. A decision made in Slack and one made in the review view are the same thing: same rules, same record of who and when (Slack changes are marked `via: slack` in the history), and the Slack message is redrawn after every change from either place.

What keeps this private and safe (see `src/slack.js`, covered by `test/slack.test.js`):

- **Only reviewers see answers.** Before posting, the service checks that the channel is private, is not shared with another organization, and has no member other than the app itself and the reviewers in `SLACK_REVIEWERS`. If any check fails, it posts a short notice with a link to the review view and no answers.
- **Only reviewers can decide.** Every button press must carry Slack's signature, come from the Homology workspace and that channel, and be made by someone listed in `SLACK_REVIEWERS` whose email is also in `ADMIN_EMAILS`. Anyone else gets a private "you are not set up to review" reply and nothing changes. Removing someone from `ADMIN_EMAILS` stops their Slack buttons at once.
- **Answers cannot act on Slack.** What applicants wrote is sent as plain text only, so it cannot ping the channel, mention people, disguise a link or change formatting. The phone notification says "New Homology application" and names nobody.
- **Applying still grants nothing.** The application is saved before Slack is contacted. If Slack is down, the applicant still gets the thank-you line, the application is in the review view, and it is posted to Slack the next time it changes.
- **Approval saves the decision.** A separate click emails the welcome with the Slack join link to the approved address.

The app's permissions are `chat:write` and `groups:read`. It cannot read messages or member emails.

### Set it up

1. Create a private channel for reviewers only, for example `#applications`. Add the reviewers and nobody else.
2. Go to https://api.slack.com/apps, choose Create New App, From a manifest, pick the Homology workspace and paste `slack-app-manifest.yaml`. Install it to the workspace.
3. In the reviewers channel, type `/invite @Homology Applications`.
4. Store the app's two secrets. Copy each one in Slack, then run the matching command so the value goes from the clipboard straight into Secret Manager and never into a file or a chat:

   ```bash
   # "Bot User OAuth Token" on the app's OAuth & Permissions page
   pbpaste | gcloud secrets create homology-slack-bot-token --project PROJECT_ID --data-file=-
   # "Signing Secret" on the app's Basic Information page
   pbpaste | gcloud secrets create homology-slack-signing-secret --project PROJECT_ID --data-file=-
   ```

   Then let the service read them:

   ```bash
   for name in homology-slack-bot-token homology-slack-signing-secret; do
     gcloud secrets add-iam-policy-binding "$name" --project PROJECT_ID \
       --member serviceAccount:homology-applications@PROJECT_ID.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
   done
   ```

5. Add three lines to `_service/env.yaml`. The channel ID is the last part of the channel's link (right-click the channel, Copy link). A member ID is under the three dots on that person's Slack profile, Copy member ID.

   ```yaml
   SERVICE_URL: "https://homology-applications-PROJECT_NUMBER.us-east4.run.app"
   SLACK_REVIEW_CHANNEL: "C0123456789"
   SLACK_REVIEWERS: "U012ABCDEF=first.reviewer@example.org,U045GHIJKL=second.reviewer@example.org"
   ```

6. Deploy as in step 5 of "Deploy" below, with the two secrets added:

   ```bash
   --set-secrets SESSION_SECRET=homology-session-secret:latest,SLACK_BOT_TOKEN=homology-slack-bot-token:latest,SLACK_SIGNING_SECRET=homology-slack-signing-secret:latest
   ```

7. Check it with a made-up application: submit it on the site, see it appear in the channel, press Approve, then Decline, and confirm the review view shows the same. Delete the made-up record afterwards.

To add a reviewer later: add them to the channel, to `SLACK_REVIEWERS`, to `ADMIN_EMAILS` and to the Google test users, then deploy. To turn Slack review off, remove the Slack lines from `env.yaml` and the two Slack secrets from the deploy command.

Two things to expect. The first button press after a quiet spell can show a small warning in Slack, because the service takes a few seconds to wake and Slack only waits three; the change still goes through and the message updates. And anyone added to the reviewers channel who is not a reviewer can read what is already there, so keep the channel to reviewers.

## Run it locally

```bash
npm install
npm test
npm run dev
```

`npm run dev` starts the service on port 4180 with an in-memory store mirrored to `.data/` and a local-only sign-in form. Serve the repository root on port 4178 (for example `python3 -m http.server 4178`) and the form on the page posts to the local service. The local sign-in accepts the placeholder reviewers in the `dev` script. It does not exist in production: the service refuses to start if `ALLOW_DEV_LOGIN` is set there.

## Settings

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `ADMIN_EMAILS` | yes | Comma-separated Google accounts allowed into the review view. Checked on every request, so removing an address takes effect at once. |
| `GOOGLE_CLIENT_ID` | for review | OAuth client ID (type "Web application") used for Google sign-in. Until it is set, applications are still received but nobody can open the review view. |
| `SESSION_SECRET` | yes | At least 32 random characters. Signs the reviewer session cookie. Keep it in Secret Manager. |
| `ALLOWED_ORIGINS` | no | Sites allowed to post applications. Default `https://homology.bio`. |
| `SITE_URL` | no | Where the "Back to Homology" link points. Default `https://homology.bio/`. |
| `SLACK_WORKSPACE_URL` | no | Default `https://homologybio.slack.com`. |
| `FIRESTORE_DATABASE` | no | Default `(default)`, the project's own database. |
| `FIRESTORE_COLLECTION` | no | Default `applications`. |
| `FIRESTORE_INTRO_COLLECTION` | no | Default `introductions`. Where introductions between members are kept. |
| `RESEND_API_KEY` | for the receipt | Key for the mail service that sends the receipt. Keep it in Secret Manager. |
| `EMAIL_FROM` | for the receipt | Who the receipt is from, for example `Homology <hello@homology.bio>`. The domain must be verified in Resend. |
| `EMAIL_REPLY_TO` | no | Where a reply to the receipt goes. |
| `CALL_BOOKING_URL` | no | Where applicants book the intro call, as an https link. Until it is set, the call invite asks them to suggest times. |
| `SERVICE_URL` | for Slack | This service's own https address. Used for the "Open in review view" link. |
| `SLACK_BOT_TOKEN` | for Slack | The Slack app's bot token. Keep it in Secret Manager. |
| `SLACK_SIGNING_SECRET` | for Slack | Proves a button press came from Slack. Keep it in Secret Manager. |
| `SLACK_REVIEW_CHANNEL` | for Slack | ID of the reviewers' private channel. |
| `SLACK_REVIEWERS` | for Slack | `SlackMemberID=email` pairs, separated by commas. Each email must also be in `ADMIN_EMAILS`. |
| `SLACK_TEAM_ID` | no | Default `T0CJTMG3DT8`, the Homology workspace. Presses from any other workspace are refused. |

The five "for Slack" settings go together: the service refuses to start with only some of them.

## Deploy (Cloud Run + Firestore)

Production runs in the Google Cloud project `homology-bio`, at `https://homology-applications-1032824467826.us-east4.run.app`. The steps below are how it was set up. Use a project whose owners are all people who may read applications, because project owners can read its databases.

1. Create the private database, a service identity for this service, and let the project's build account build it:

   ```bash
   gcloud firestore databases create --project PROJECT_ID --location us-east4 --type firestore-native
   gcloud iam service-accounts create homology-applications --project PROJECT_ID
   gcloud projects add-iam-policy-binding PROJECT_ID \
     --member serviceAccount:homology-applications@PROJECT_ID.iam.gserviceaccount.com --role roles/datastore.user
   gcloud projects add-iam-policy-binding PROJECT_ID \
     --member serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com --role roles/run.builder
   ```

2. Create the session secret:

   ```bash
   openssl rand -hex 32 | gcloud secrets create homology-session-secret --project PROJECT_ID --data-file=-
   gcloud secrets add-iam-policy-binding homology-session-secret --project PROJECT_ID \
     --member serviceAccount:homology-applications@PROJECT_ID.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
   ```

3. In the Google Cloud console, open Google Auth Platform. Set it up with audience "External" (needed if any reviewer uses a personal Gmail account), then under Clients create a client of type "Web application". Leave the origins empty for now. The app stays in "Testing", so under Audience add every reviewer as a test user. A reviewer has to be in both places: the test users in Google and `ADMIN_EMAILS` here.

4. Write `_service/env.yaml` (it is ignored by git):

   ```yaml
   ADMIN_EMAILS: "first.reviewer@example.org,second.reviewer@example.org"
   GOOGLE_CLIENT_ID: "xxxxxxxx.apps.googleusercontent.com"
   ```

5. Deploy:

   ```bash
   gcloud run deploy homology-applications --project PROJECT_ID --region us-east4 \
     --source _service \
     --service-account homology-applications@PROJECT_ID.iam.gserviceaccount.com \
     --env-vars-file _service/env.yaml \
     --set-secrets SESSION_SECRET=homology-session-secret:latest \
     --allow-unauthenticated --max-instances 2
   ```

6. Add the service URL that Cloud Run prints to the OAuth client's "Authorized JavaScript origins".

7. Put `SERVICE_URL/api/apply` in the `action` of the form in `index.html`, then publish the page.

8. Check production with a made-up application: submit it on the site, sign in at `SERVICE_URL/review`, confirm it is pending, then decline it. Do not invite a real person as a test.

## What this does not do

- It sends one email on its own, the receipt. Everything after that is a promise the reviewers keep by hand: for the intro call, the welcome and the decline it writes the draft, and a reviewer sends it.
- It does not schedule calls or know whether one happened. The booking link, once set, is only text in the invite.
- It does not notify reviewers of new applications unless Slack review is set up. Without it, open `/review` to see what is pending.
- It does not send Slack invitations, with or without Slack review.
- It does not make introductions. It records the ones reviewers make, and its "possible fits" are a word match, not a judgment.
- It does not check whether an invited person has joined Slack. A reviewer marks that.
- It does not delete applications. Remove a record in the Firestore console if one must go.
