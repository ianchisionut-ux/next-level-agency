# Next Level Agency Google OAuth verification

Google Cloud project: `nextlevel-505906` (`872528115956`). Production OAuth credentials must remain server-side.

## Requested scope union

- `openid` and `email`: identify and display the Google account connected to the internal calendar.
- `https://www.googleapis.com/auth/calendar.app.created`: create the dedicated Next Level secondary calendar and synchronize its events in both directions. The app does not request `calendar.events`, which would permit events on unrelated calendars.
- `https://www.googleapis.com/auth/business.manage`: read available Business Profile accounts/locations, publish user-prepared business posts, and fetch daily profile performance. Google Business APIs used by the app require this permission.
- `https://www.googleapis.com/auth/analytics.readonly`: list accessible GA4 properties and display aggregated reports for the explicitly selected property in each client workspace.
- `https://www.googleapis.com/auth/webmasters.readonly`: list Search Console sites and show search performance, queries and pages for the client's configured site. The legacy keyword snapshot collector also uses this scope with the Business Profile grant.

Google Cloud's Data Access screen is authoritative for each scope's current sensitivity classification. Declare the union of scopes actually requested by every flow using this OAuth client.

## Security and location selection

Google Business connect requires the owner of the active workspace. A ten-minute encrypted, HttpOnly cookie binds a random nonce, PKCE verifier, callback URI, user and client workspace. The database stores a hash of the nonce; only one callback can consume the pending attempt. Google tokens are encrypted at rest while awaiting selection and are never included in the browser's page or form.

After authorization, `/dashboard/accounts/google` lists accessible locations. Nothing is imported by the callback. The owner explicitly selects the locations for the active client. The POST verifies the state and active owner again, rereads available locations, then consumes the staged authorization in the same transaction that saves only the selection. Existing legacy location records are reused to preserve history. Other client workspaces are unchanged.

Pending authorizations expire after ten minutes; expired database attempts are purged when the next Google Business connection starts. Choosing Cancel removes that attempt immediately. Saving the selection consumes and removes staged credentials. Disconnect removes that workspace's stored Google Business access and refresh tokens and preserves posts/analytics history; it does not revoke the Google account's app-wide grant, which might serve other client workspaces. Users can revoke that grant from their Google Account connections page.

The build installs `prisma/google-business-oauth.sql` idempotently; the runtime also ensures the table exists to support an existing installation upgraded without a migration runner. No existing client data is deleted by the migration.

## Scope justification text (English)

### Calendar app-created calendars

Next Level Agency creates a dedicated secondary calendar named Next Level and synchronizes internal meetings, tasks and deadlines with that calendar. Users can create, view, update and delete synchronized events. Read-only access is insufficient for this two-way synchronization. The application does not need access to unrelated calendars.

### Google Analytics read-only

Workspace owners select a Google Analytics 4 property for their client. The application lists accessible properties and reads aggregated reports showing users, sessions, page views, key events and top pages in that client's Analytics dashboard. The application does not modify Analytics configuration. Read-only access is the narrowest scope supported by the required Analytics Admin and Data API methods.

### Search Console read-only

Workspace owners select a Search Console site for their client. The application lists accessible sites and reads search performance, including clicks, impressions, click-through rate, average position, top queries and top pages. It does not submit sitemaps or modify Search Console settings. Read-only access is sufficient and is the narrowest scope supported by these methods.

### Business Profile management

The application lists the Google Business Profile accounts and locations authorized by the user. The workspace owner explicitly selects locations belonging to the active client. The application publishes user-created scheduled business posts to those connected locations and reads daily profile performance including impressions, direction requests, call clicks and website clicks. These features appear in Connected Accounts, publishing and Analytics. The Business Profile methods used require business.manage; they do not offer a narrower read-only scope for these operations.

## Verification demonstration

Use a real recording with English explanation and an unlisted YouTube URL. Show the consent flow, correct app name and OAuth client ID in the address bar; demonstrate the feature provided by every requested scope. Include dedicated-calendar synchronization, explicit Business Profile location selection and its reports/publishing, GA4 property selection and reports, and Search Console site selection and reports. Demonstrate that switching clients preserves separate selections and data. A placeholder video or a URL without a real recording is not valid evidence.

Official guidance: [sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), [privacy policy requirements](https://support.google.com/cloud/answer/13806988?hl=en), [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth).

Focused validation: `node scripts/test-google-business-oauth.cjs` exercises real SQL with isolated in-memory Postgres, OAuth state tampering/expiry, PKCE, owner/client binding, concurrent nonce consumption, explicit location selection and pagination, preservation of legacy history, and disconnect/refresh concurrency.

## English submission packet — identity and public resources

Prepared: 17 December 2026. This packet and recording plan do not mean that Google has approved the application or that a video has been recorded, uploaded or submitted. The security implementation summary above is retained as part of this packet.

| Field | Value |
| --- | --- |
| Google Cloud project ID | `nextlevel-505906` |
| Google Cloud project number | `872528115956` |
| OAuth application name | Next Level Agency |
| Product name in the application | Signal, the Next Level Agency client dashboard |
| Operator | NEXTLEVEL AUTOMATION S.R.L., CUI 55476878, trade register J2026051349006 |
| Public support and data requests | `contact@nextlevel-agency.ro` |
| Homepage configured for review | https://nextlevel-agency.ro/ |
| Public product description | https://nextlevel-agency.ro/signal |
| Privacy policy | https://nextlevel-agency.ro/politica-de-confidentialitate |
| Terms | https://nextlevel-agency.ro/termeni-si-conditii |
| Sign-in | https://nextlevel-agency.ro/login |
| Existing Next Level brand mark | `public/brand/logo-mark.png`, served at https://nextlevel-agency.ro/brand/logo-mark.png |

The apex URL currently resolves through a redirect to the `www` deployment. A public HTTP check during this session reached final HTTP 200 for the homepage and privacy page. This observation does not prove that Google's crawler has accepted them. Recheck the deployed content and every final URL immediately before resubmission. Keep the Cloud homepage, privacy and terms entries consistent with the final accessible deployment and verified domain ownership.

### Current review status and remaining evidence

Live Cloud Console inspection in this session showed a saved scope justification in Data Access, with the demo-video field still blocking completion. Branding had previously been reviewed, while the Verification Center continued to display earlier noncompliance findings: homepage unresponsive, privacy disclosure insufficient, and logo not uniquely identifying the brand. Previous branding approval does not mean sensitive-scope approval or disappearance of the unverified-app warning.

The working tree contains a public Signal overview, a homepage explanation, and revised privacy/terms disclosures. Deploy and verify those exact pages before referring to them as live remediations. The disclosures explain Google data access, purposes, technical storage providers, token encryption, workspace access, retention/deletion requests, revocation, Limited Use, and the prohibition on selling Google data, advertising use and general AI-model training.

The owner has requested an actual demo video. Capture and upload are work to perform, not completed evidence. No video URL is supplied by this document. Do not mark the client inventory or recording complete until the actual footage exists and has been checked.

### Copy-ready application purpose

Next Level Agency provides Signal, a dashboard for authorized marketing operators to manage separate client workspaces. Users prepare and schedule content, organize internal calendar events, connect the client's Google Business Profile locations and select its Google Analytics 4 and Search Console properties. The dashboard reads marketing reports and supports user-requested Business Profile publishing. Google Calendar synchronization uses a calendar created by the application, rather than the user's primary or family calendar. Google connections are optional. Users select the resources for the active client, can disconnect integrations, and can request deletion through our public support address.

### Six-scope union for the review form

This is the union across the implemented integration flows, not a request for all six scopes in every flow. Calendar requests `openid`, `email` and `calendar.app.created`; Marketing requests the two reporting scopes; the current Business Profile flow requests `business.manage` and `webmasters.readonly` for its Business Profile and Search Console features. Verify the deployed consent requests against Cloud Data Access. Scope sensitivity classification comes from Google's current Console, not from assumptions in this document.

| Scope | Specific user-facing justification |
| --- | --- |
| `openid` | Associates the Google identity granted for Calendar with the authenticated Signal user and the application's calendar connection. It does not grant access to unrelated Google content. |
| `https://www.googleapis.com/auth/userinfo.email` | Requested as the `email` OpenID Connect scope by Calendar. Displays the connected account's email so the user can identify and manage the correct connection. No Gmail mailbox access is requested. |
| `https://www.googleapis.com/auth/calendar.app.created` | Creates the dedicated Next Level calendar and reads, creates, updates and deletes the application's events within app-created calendars. Two-way event synchronization needs writes; managing every calendar or all user events is unnecessary. |
| `https://www.googleapis.com/auth/business.manage` | Lists accessible Business Profile accounts/locations for explicit selection, publishes content requested by the user, and obtains performance metrics for connected locations. These are implemented publishing and reporting functions; describing them as reporting-only would omit required write behavior. |
| `https://www.googleapis.com/auth/analytics.readonly` | Lists accessible GA4 properties/streams and reads aggregate traffic, users, sessions, events, key events and page reports for the explicitly selected client property. It does not modify GA4 settings or install website tracking. |
| `https://www.googleapis.com/auth/webmasters.readonly` | Lists accessible Search Console properties and reads clicks, impressions, CTR, position, pages and queries for the selected client site. The legacy keyword collector also uses this scope with the Business Profile grant. It does not change ownership/settings or submit sitemaps. |

Code references: `lib/google-calendar.ts`, `lib/google-marketing-oauth.ts`, `lib/oauth/google.ts`, `lib/google-marketing.ts`, and their callback routes. The revised Calendar implementation does not need `calendar.events`. Do not add broad Calendar, Analytics edit, Search Console write, Gmail, Drive or advertising scopes for future features.

### Data-handling explanation for the review form

Signal uses Google data only for its visible connection, synchronization, publishing and reporting features. OAuth access/refresh tokens are encrypted server-side with AES-256-GCM. Database records and explicit GA4/Search Console selections belong to the relevant client workspace; authenticated membership and role checks control access. Calendar authorization is associated with the Signal user and its app-created calendar, while internal events carry workspace mappings. Do not describe this as a separate physical Google calendar for every client unless that behavior has actually been implemented and demonstrated.

Hosting uses Vercel, data storage uses Neon/PostgreSQL and uploaded files use Vercel Blob. Necessary content is sent to the platform selected by the user. Google data is not sold, used for personalized advertising, or transferred for training general AI/ML models. Disconnect stops future integration use; historical content/reports are not automatically deleted merely by disconnecting. Users can revoke access through their Google Account connections and request deletion of stored history at `contact@nextlevel-agency.ro`. Do not promise an unimplemented fixed deletion deadline or claim all application data is encrypted with the OAuth-token mechanism.

## Real demo recording runbook — English

Google's guidance requires the real OAuth grant screens and the features that use the requested scopes. Set the Google consent screen language to English and use English narration or captions. The application UI may retain its actual Romanian labels; explain their English meaning while showing the real UI. The sections below are a recording plan, not completed timestamps. Use genuine application behavior; never substitute generated UI, fabricated statistics or a simulated consent screen.

### Preparation and all OAuth client workflows

1. Use an account authorized for the demo client, its GA4/Search Console properties, and a Business Profile location. Keep unrelated client information and secrets out of the recording. Do not expose access/refresh tokens, client secrets, passwords or recovery details.
2. Show the Next Level homepage, Signal overview and privacy/terms links without logging in. State the actual application name and operator.
3. Inventory the OAuth clients present in the Cloud project: **Next Level Agency**, **BookEasy Business Profile**, and **Next Level Agency Web**. Match each to its actual authorized origins, redirect URIs, deployed integration and application branding. These client names alone do not prove that all three are currently used by Signal.
4. Record the end-to-end authorization for every client and distinct consent workflow genuinely in use in this submitted project. If a client is unused or serves another application, state that accurately in the review notes and resolve its inclusion with the owner/reviewer. Do not rename a recording to imitate another OAuth client or claim an unused client was demonstrated.
5. Reveal the complete consent screen using an appropriate clean authorized test session or reconnection of the specific integration. Do not casually revoke app-wide Google authorization; it can affect other client connections. Show permission details, not just an account chooser or success banner.

Complete this evidence ledger only from the actual recording:

| Cloud OAuth client name | Actual application/deployment and redirect URI | Recorded workflow and video timestamp | Status |
| --- | --- | --- | --- |
| Next Level Agency | Verify in Cloud and deployed runtime | Fill only after recording | Mapping/video pending |
| BookEasy Business Profile | Verify whether used by the submitted application | Fill after recording, or explain unused/separate application | Mapping/video pending |
| Next Level Agency Web | Verify whether used by the submitted application | Fill after recording, or explain unused/separate application | Mapping/video pending |

### A. GA4 and Search Console reporting

1. Sign in to Signal and select the intended client in the workspace switcher. Show its active name.
2. Open **Conturi conectate** (“Connected accounts”), then **Google Analytics 4 & Search Console**. Click **Conectează Google** (“Connect Google”).
3. Show the actual Google authorization, application name and English permission descriptions for read-only Analytics and Search Console access. Grant only the real requested permissions.
4. After the callback, show the accessible-property selectors. Choose the client's GA4 property and Search Console site explicitly, save, and show the displayed property ID and site URL.
5. Open **Analiză** (“Analytics”). Show data returned by the selected services, the source property/site and interval. If a property has no events or Search Console has no processed data, show and explain the actual empty state. Do not replace it with fabricated numbers.
6. Switch to another authorized client and show that the previous client's selections/reports do not appear in that workspace. Return to the demo workspace.
7. Show the workspace-specific disconnect option. If executed, demonstrate that connection/selections disappear only from that client. Restore it only through the actual flow if needed.

### B. Calendar synchronization

1. Open **Calendar intern** (“Internal calendar”), at `/dashboard/calendar`, and show its Google Calendar panel.
2. Click **Conectează Google Calendar** or **Reconectează**. Show the actual English consent details for account identity/email and management of calendars created by this application. A broad all-events scope would not match this packet.
3. Return to Signal and show the connected email and separate-calendar status. In Google Calendar, identify the application-created **Next Level** calendar.
4. Create an approved, clearly labelled demonstration event in Signal. Show it in the application's Google calendar. Edit its time/title and show the update. If demonstrating deletion, remove only that demo event and verify its removal.
5. Explain why the app-created-calendar scope supports this flow without using the primary/family calendar. Show disconnect/revocation controls and explain retained internal history truthfully.

### C. Google Business Profile location selection, publishing and performance

1. Select the intended client workspace, open **Conturi conectate**, and start Google Business connection.
2. Show the complete actual English OAuth grant, including `business.manage` and any Search Console permission requested by this flow. Explain why the publishing function needs Business Profile management access.
3. After the callback, show the real location-selection page (`/dashboard/accounts/google`). Select the authorized client's actual business location. Do not attach every resource administered by the operator to every client.
4. Show the selected location in connected accounts. Use already-approved content and a location the operator is authorized to publish to. Demonstrate the actual publish/schedule operation and resulting platform/API status. Only claim successful publication if the platform confirms it; otherwise show the error honestly. Avoid publishing test material to a real business without authorization.
5. Open **Analiză** and show performance for that connected location: available impressions, directions, call clicks and website clicks, or the real API/empty-state message. A disabled API or missing permission is not a successful demonstration.
6. Show workspace-specific disconnect and explain that local disconnect is distinct from deleting already-published Google content.

### Recording completion and actual submission

Watch the final video from a reviewer-accessible browser session. Confirm every requested scope and every genuinely used OAuth consent workflow is visible. Add real timestamps to the ledger. Put the actual accessible video URL in the Cloud demo field; follow the existing verification case's instructions if Google has already requested a response. An unlisted YouTube video is suitable when accessible to the reviewer; follow Google's permitted alternatives if needed. No invented video URL or upload success belongs in this packet.

A recording alone is not a submission: complete the Cloud review summary and submit, then record the actual resulting status and case/reference if supplied by Google. Do not update pending statuses until the corresponding action succeeds.

## Truthful response to earlier branding findings

Use the following only after deployment and public checks confirm the statements. Upload/select the genuine Next Level mark where appropriate and visually confirm Cloud's configured logo before saying it has been replaced. The file's existence does not prove the Cloud logo is correct or Google's uniqueness concern has been accepted.

> We have updated the public Next Level Agency application pages. The homepage now explains Signal's client-dashboard purpose and links directly to the dedicated product description, privacy policy and terms. Our privacy policy identifies NEXTLEVEL AUTOMATION S.R.L. and explains the specific Google data accessed, its use, storage providers, security, sharing, retention, revocation and deletion requests, including Limited Use and the prohibition on advertising use and general AI-model training. The public homepage and privacy URLs are reachable without signing in; our latest checks reached HTTP 200 after the site's canonical redirect. Please re-evaluate the earlier homepage and privacy findings against the current deployment. The application uses our Next Level brand identity; please review the actual logo currently attached to this submission together with the matching branding on our website.

Add the real deployment/check date and actual demo URL. If the logo was not updated or its status is uncertain, say so instead of claiming remediation. Do not assert that a historical crawler failure never occurred, that Google has accepted the new content, or that verification is complete.

## Focused deployment and public runtime checks

No additional automated suite is needed just for static disclosures. Existing type checking and public runtime checks provide reviewable evidence:

```powershell
npx tsc --noEmit
```

After deploying the intended commit, fetch each public URL without an authenticated session and follow redirects. Check the final response and visible body rather than interpreting a cached status code alone:

- Homepage: HTTP 200, readable Next Level identity, Signal purpose section, working product/privacy/terms links.
- `/signal`: HTTP 200, product identity, four actual Google integration descriptions, public support contact and privacy/terms links.
- Privacy: HTTP 200; mentions Signal, Google Calendar, Business Profile, GA4, Search Console, data uses, storage/sharing, security and retention/deletion controls; no old template disclaimer.
- Terms: HTTP 200; identifies the operator and Signal's actual authenticated service.
- `/brand/logo-mark.png`: HTTP 200 image; inspect that it is the real Next Level mark and compare it with Cloud's configured logo.
- OAuth: deployed requests and recorded consent screens match the six-scope union and their individual flows; no extra future-feature scopes.
- Real post-deploy smoke checks: run selected-client connect/disconnect and record any actual failure. Keep shared production credentials out of test artifacts.

Record final URLs, check time and deployed revision in submission notes. These checks do not replace Google review, a real demo or verified domain ownership.

## Top-Ofertare GA4 — existing property, not new creation

This inventory belongs to the separate Top-Ofertare task, not proof of completed OAuth verification.

| Field | Existing value confirmed in Google Analytics |
| --- | --- |
| Google account | `nextlevel.zalau@gmail.com` |
| Analytics account ID | `421399455` |
| Property | Top Ofertare, ID `570766134` |
| Web stream ID | `16569230678` |
| Measurement ID | `G-WSC4GYD94T` |
| Reporting timezone | Romania / `Europe/Bucharest` |
| Currency | RON |
| Events received | No events visible at the time checked; do not claim historical traffic or conversion data |

Public `https://top-ofertare.ro/` HTML already exposes `G-WSC4GYD94T` as its configured analytics ID. Its Cloudflare Worker is named `topofertare-ro`; source reads `GA4_MEASUREMENT_ID` in `D:\Documents\ChatGPT\Top-Ofertare.ro\current-live-recovery\source\src\market-pages.ts`. Reuse this property and stream instead of creating duplicate tracking.

Top's shipped client code loads GA only after explicit analytics opt-in, stored as `top-market-analytics-consent-v1=granted`. The server excludes authenticated users/admin sessions, pages with query strings and non-indexable/private contexts. An authenticated administrator repeatedly opening the site is therefore not a valid visitor-tracking test. The client sends sanitized route-group page views, disables Google signals/ad personalization, and supports withdrawal of consent. Do not install a second gtag/GTM layer merely because the owner sees an empty report.

To validate collection, visit a public eligible page anonymously, grant the real analytics choice in `/stocare`, and check the existing property's Realtime report. Report the observed outcome; do not invent a successful event. In Signal, explicitly select property `570766134` for the Top-Ofertare workspace. The reporting integration does not create website events or retrofit historical data.

## Additional official submission guidance

- [Application homepage](https://support.google.com/cloud/answer/13807376?hl=en)
- [Application privacy policy](https://support.google.com/cloud/answer/13806988?hl=en)
- [Demo video](https://support.google.com/cloud/answer/13804565?hl=en)
- [Requesting minimum scopes](https://support.google.com/cloud/answer/13807380?hl=en)
- [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)

Recheck live guidance and case-specific instructions before submission; this document does not override Google's review requirements.
