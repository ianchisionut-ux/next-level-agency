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
