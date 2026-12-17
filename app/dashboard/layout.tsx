import { redirect } from "next/navigation";
import { Sidebar } from "@/app/components/ui/sidebar";
import { getCurrentUser, getActiveWorkspace, getUserWorkspaces, isSuperAdmin } from "@/lib/session";
import { ToastProvider } from "@/app/components/ui/toast";
import { PostPermissions } from "@/app/components/posts/delete-post-button";
import { prisma } from "@/lib/prisma";
import "@/app/dashboard-design.css";

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#081120" };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  await Promise.all([
    prisma.user.updateMany({ where: { username: "admin", name: { not: "Ionuț" } }, data: { name: "Ionuț" } }),
    prisma.user.updateMany({ where: { username: "cristina", name: { not: "Cristina" } }, data: { name: "Cristina" } }),
    prisma.workspace.updateMany({
      where: { name: { in: ["Ionut", "Ionuț"] } },
      data: { name: "Next Level Agency" },
    }),
  ]);
  const currentProfile = await prisma.user.findUnique({ where: { id: user.userId }, select: { name: true } });

  let workspaces, activeWorkspace, superAdmin;
  try {
    [workspaces, activeWorkspace, superAdmin] = await Promise.all([
      getUserWorkspaces(user.userId),
      getActiveWorkspace(),
      isSuperAdmin(user.userId),
    ]);
  } catch (err) {
    // Cel mai probabil: schema.prisma are un camp/tabel nou care nu exista
    // inca in baza de date reala (nu s-a rulat "npx prisma db push").
    console.error("Eroare la incarcarea workspace-ului in dashboard layout:", err);
    return (
      <div className="min-h-screen bg-ink-900 flex items-center justify-center px-6 text-mist-100">
        <div className="max-w-md text-center">
          <h1 className="font-display text-xl font-semibold mb-2">
            Baza de date nu e sincronizată cu ultima versiune a codului
          </h1>
          <p className="text-sm text-mist-500">
            Rulează <code className="rounded bg-ink-800 px-1.5 py-0.5">npx prisma db push</code> local
            (cu <code className="rounded bg-ink-800 px-1.5 py-0.5">DATABASE_URL</code> real în{" "}
            <code className="rounded bg-ink-800 px-1.5 py-0.5">.env</code>), sau adaugă manual coloana/tabelul
            lipsă direct din Neon SQL Editor, apoi reîncarcă pagina.
          </p>
        </div>
      </div>
    );
  }

  if (!activeWorkspace) redirect("/login");
  const activeRole = workspaces.find((w) => w.id === activeWorkspace.id)?.role;

  return (
    <ToastProvider>
    <PostPermissions canDelete={!!activeRole && activeRole !== "VIEWER"}>
    <div className="signal-dashboard min-h-screen bg-ink-900 relative overflow-hidden print:bg-white print:overflow-visible">
      <div className="print:hidden">
        <Sidebar
          workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role }))}
          activeWorkspaceId={activeWorkspace.id}
          userName={currentProfile?.name || user.name}
          isSuperAdmin={superAdmin}
        />
      </div>
      <div className="signal-dashboard-main min-w-0 pt-14 lg:pt-0 print:ml-0 print:pt-0">
        <div key={activeWorkspace.id} className="signal-workspace-content w-full min-w-0 px-3 py-5 sm:px-5 sm:py-6 lg:px-6 text-mist-100 print:max-w-none print:p-0 print:text-black">{children}</div>
      </div>
    </div>
    </PostPermissions>
    </ToastProvider>
  );
}
