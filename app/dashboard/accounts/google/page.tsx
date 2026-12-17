import Link from "next/link";
import { cookies } from "next/headers";
import { PageHeader } from "@/app/components/ui/page-header";
import { googleBusinessSelectionOptions } from "@/lib/google-business-oauth-state";
import { readGoogleBusinessSelectionState, GOOGLE_BUSINESS_SELECTION_COOKIE } from "@/lib/oauth/google";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Alege locațiile Google Business | Signal", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function GoogleBusinessSelectionPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const state = readGoogleBusinessSelectionState((await cookies()).get(GOOGLE_BUSINESS_SELECTION_COOKIE)?.value);
  const { error } = await searchParams;
  let selection: Awaited<ReturnType<typeof googleBusinessSelectionOptions>> | null = null;
  try { if (state) selection = await googleBusinessSelectionOptions(state); } catch { /* No credentials or provider details reach the page. */ }

  return <div className="space-y-6">
    <PageHeader title="Alege locațiile Google Business" description={selection ? `Client activ · ${selection.workspaceName}` : "Conectează numai locațiile care aparțin clientului activ."} />
    {!selection || !state ? <div className="rounded-2xl border border-line bg-ink-800/60 p-6 space-y-4">
      <p role="alert" className="text-sm text-mist-300">Selecția a expirat, spațiul activ s-a schimbat sau locațiile nu au putut fi citite. Reia conectarea din Conturi conectate.</p>
      <Link href="/dashboard/accounts" className="inline-flex rounded-xl bg-signal px-4 py-2.5 text-sm font-medium text-white">Înapoi la conturi</Link>
    </div> : <form action="/api/accounts/connect/google/selection" method="post" className="rounded-2xl border border-line bg-ink-800/60 p-6 space-y-5">
      <input type="hidden" name="state" value={state.nonce} />
      <p className="text-sm text-mist-300">Alege locațiile pentru <strong className="text-mist-100">{selection.workspaceName}</strong>. Celelalte locații rămân neconectate în acest spațiu; conturile celorlalți clienți sunt păstrate.</p>
      {error && <p role="alert" className="text-sm text-state-error">Selecția nu a putut fi salvată. Alege o locație accesibilă sau reia conectarea dacă autorizarea a expirat.</p>}
      {!selection.locations.length && <p className="text-sm text-mist-300">Contul Google nu oferă acces la nicio locație Business Profile. Verifică drepturile contului și reia conectarea.</p>}
      <div className="space-y-3">{selection.locations.map(location => <label key={location.name} className="flex items-center gap-3 rounded-xl border border-line bg-ink-900/40 p-4 text-sm text-mist-100">
        <input type="checkbox" name="locations" value={location.name} className="h-4 w-4 accent-signal" />
        <span><span className="block font-medium">{location.title}</span><span className="block text-xs text-mist-400">{location.name}</span></span>
      </label>)}</div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={!selection.locations.length} className="rounded-xl bg-signal px-4 py-2.5 text-sm font-medium text-white hover:bg-signal-bright disabled:opacity-50">Conectează locațiile selectate</button>
        <button type="submit" name="action" value="cancel" className="rounded-xl border border-line px-4 py-2.5 text-sm text-mist-300 hover:text-mist-100">Renunță</button>
      </div>
    </form>}
  </div>;
}
