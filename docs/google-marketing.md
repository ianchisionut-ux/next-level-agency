# Google Analytics 4 and Search Console per client

Each client workspace owns its encrypted Google credentials and its explicit GA4 property and Search Console site selection. A Google operator can connect the same identity in multiple workspaces and select a different property in each. Reports never fall back to a global property, site environment variable, Google Business account, or another workspace's credentials.

## Deployment

1. Apply `prisma/google-marketing.sql` using the existing database migration workflow. It is idempotent and only creates `WorkspaceGoogleMarketingConnection`.
2. Generate Prisma Client. The model is in `prisma/schema.prisma`.
3. Reuse `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ENCRYPTION_KEY`. Register an authorized Google OAuth redirect ending `/api/integrations/google-marketing/callback` on the canonical deployment origin. `GOOGLE_MARKETING_REDIRECT_URI` can specify the exact URI; otherwise it is derived from the origin of the existing `GOOGLE_REDIRECT_URI`.
4. Enable **Google Analytics Admin API** (`analyticsadmin.googleapis.com`), **Google Analytics Data API** (`analyticsdata.googleapis.com`) and **Google Search Console API** (`searchconsole.googleapis.com`) in that OAuth application's Google Cloud project.
5. Add the read-only OAuth scopes `https://www.googleapis.com/auth/analytics.readonly` and `https://www.googleapis.com/auth/webmasters.readonly` to the consent configuration. Complete the app's required Google verification/test-user setup.
6. Each workspace owner connects Google in **Conturi conectate**, then explicitly selects the client's property/site. Connecting a new identity clears the previous property selection. Access to Google Business or Calendar is not requested by this flow.

The site must already send genuine tracking events to GA4. This integration reads reports; it does not install tracking on client websites. GA4's `keyEvents` are shown as **Evenimente cheie**, exactly as measured by GA4, with guidance to configure lead/signup events separately. No inferred conversion count is generated.

## Components and API

- `GoogleMarketingIntegration({ workspaceId, workspaceName, canManage })`: accounts card. Use `key={workspaceId}`. The callback query `googleMarketing=select` opens selection automatically.
- `GoogleMarketingProvider({ workspaceId, workspaceName, children })` shares a single report request between `GoogleMarketingPanel` and `SearchConsoleKeywords`. Use `key={workspaceId}` so changing clients clears the report and its filters. The keyword table uses the selected Search Console site directly and no longer reads legacy snapshots collected through Google Business.
- `GET /api/integrations/google-marketing/connect?workspaceId=...`: active workspace owner only.
- `GET /api/integrations/google-marketing/callback`: PKCE, encrypted 10-minute cookie, matching session/workspace/owner and one-time database nonce.
- `GET /api/integrations/google-marketing/selection?workspaceId=...`: connection summary, available to workspace members. Add `discover=1` to list accessible properties/sites (owner only).
- `POST /api/integrations/google-marketing/selection`: owner, JSON `{workspaceId, revision, ga4PropertyId, searchConsoleSiteUrl}`; either selected ID may be `null`. At least one must be selected. IDs are checked against Google's accessible resources. Revision guards reject stale tabs.
- `GET /api/integrations/google-marketing/reports?workspaceId=...&days=28` accepts 7, 28 (default) or 90 completed days for active workspace members. The response includes GA4 totals and top pages, Search Console totals, up to 100 queries by click count and the top ten pages. Keyword filtering and pagination run locally on this response.
- `POST /api/integrations/google-marketing/disconnect`: owner, JSON `{workspaceId, revision}`. Removes only this workspace's stored credentials and selected resources. It does not revoke the operator's app-wide Google authorization, which can serve other clients.

All JSON responses are `private, no-store`; no access/refresh tokens are returned. The client cancels in-flight reads when workspace changes. Reports discard data if the configuration revision changes while Google requests are running. Token refresh uses conditional updates, so concurrent disconnection/reconnection cannot restore stale credentials. Disabled API and insufficient-access errors are shown separately for each service with safe actionable messages.

GA4's relative dates use the property timezone. Search Console dates use Pacific time and `dataState: final`; recent processing delays can leave incomplete days. The source property/site is always shown in the card. Search Console anonymized queries may be absent from top results.

## Validation

```text
node scripts/test-google-marketing-isolation.cjs
node scripts/test-search-console-keywords.cjs
node scripts/test-google-marketing-schema.cjs
npx tsc --noEmit --incremental false
```

The focused tests use mocked Google requests and isolated in-memory Postgres. They cover workspace switching, owner/viewer access, explicit property validation, credential-free output, independent disabled API errors, stale report rejection, one-use concurrent OAuth callbacks and refresh/disconnect races.

## Official API references

- [GA4 property discovery](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list)
- [GA4 reporting](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport) and [metric schema](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema)
- [Search Console sites](https://developers.google.com/webmaster-tools/v1/sites/list) and [search reports](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
- [Google OAuth server flow](https://developers.google.com/identity/protocols/oauth2/web-server)
