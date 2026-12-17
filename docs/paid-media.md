# Reclame și monetizare

În „Conturi conectate” → „Publicitate”, proprietarul spațiului autorizează fiecare furnizor separat și alege contul sau site-ul clientului. Raportul din „Reclame” citește rezultatele pentru spațiul curent. Nu creează reclame și nu modifică bugete. Accesul pentru postări, Analytics și Search Console rămâne separat.

## Configurarea aplicațiilor

- **Google Ads** folosește clientul OAuth Google existent și permisiunea `adwords`. În Google Cloud verifică accesul pentru Google Ads API. [Înregistrarea și accesul API](https://developers.google.com/google-ads/api/docs/api-policy/developer-token).
- **AdSense** folosește același client OAuth, AdSense Management API și permisiunea `adsense.readonly`. Alege site-ul din contul de publisher pentru a limita venitul la acel site.
- Pentru ambele servicii Google, ruta de revenire este `/api/integrations/google-marketing/callback` pe domeniul autorizat pentru Google Marketing. Fiecare integrare stochează separat autorizarea sa.
- **Facebook Ads** folosește aplicația Meta existentă, cu permisiunea `ads_read` pentru Marketing API și ruta `/api/accounts/connect/meta/callback`. Verifică accesul pentru administrarea conturilor clienților.
- **TikTok Ads** necesită o aplicație TikTok for Business cu Marketing API și acces la rapoarte. Configurează în Vercel `TIKTOK_ADS_APP_ID`, `TIKTOK_ADS_APP_SECRET` și `TIKTOK_ADS_REDIRECT_URI`. În aplicația TikTok și în Vercel folosește aceeași adresă de revenire, `https://www.nextlevel-agency.ro/api/integrations/paid-media/callback`. Păstrează secretele exclusiv pe server.

## Interpretarea raportului

Perioadele de 7, 28 sau 90 de zile se încheie ieri după ora Bucureștiului. Fiecare platformă agregă datele în fusul orar al contului. Cheltuielile se grupează după monedă și se afișează separat de venitul estimat AdSense. Lipsa autorizării sau o eroare a furnizorului este afișată distinct de valorile măsurate.

Tabela `WorkspacePaidMedia` se creează prin `prisma/paid-media.sql` la build. Testele `scripts/test-paid-media-*.cjs` folosesc date locale simulate.
