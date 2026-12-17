import { Document, Page, View, Text, StyleSheet, Font } from "@react-pdf/renderer";
import path from "node:path";

// The built-in PDF fonts do not cover Romanian characters.
Font.register({ family: "NextLevelReport", src: path.join(process.cwd(), "public/fonts/Geist-Regular.ttf") });

const styles = StyleSheet.create({
  page: { padding: 36, paddingBottom: 60, fontFamily: "NextLevelReport", fontSize: 10, color: "#12141A" },
  header: { marginBottom: 20, borderBottom: "2 solid #3B66F6", paddingBottom: 12 },
  brand: { fontSize: 16, fontWeight: 700, color: "#3B66F6" },
  title: { fontSize: 20, fontWeight: 700, marginTop: 8 },
  subtitle: { fontSize: 10, color: "#6B7280", marginTop: 2 },
  statsRow: { flexDirection: "row", gap: 12, marginBottom: 20 },
  statBox: { flex: 1, border: "1 solid #E5E7EB", borderRadius: 8, padding: 10 },
  statLabel: { fontSize: 8, color: "#6B7280", textTransform: "uppercase" },
  statValue: { fontSize: 16, fontWeight: 700, marginTop: 4, color: "#3B66F6" },
  sectionTitle: { fontSize: 12, fontWeight: 700, marginBottom: 8, marginTop: 16 },
  note: { fontSize: 9, lineHeight: 1.5, color: "#62728A", marginBottom: 10 },
  accountCard: { border: "1 solid #DAE3F3", borderRadius: 8, padding: 12, marginBottom: 12, backgroundColor: "#F6F8FD" },
  accountTitle: { fontSize: 11, fontWeight: 700, color: "#14253F", marginBottom: 3 },
  accountMetrics: { flexDirection: "row", flexWrap: "wrap", marginTop: 10 },
  accountMetric: { width: "25%", marginBottom: 8, paddingRight: 8 },
  accountValue: { fontSize: 13, color: "#265DF1", marginTop: 3 },
  clientLabel: { position: "absolute", top: 16, right: 36, fontSize: 8, color: "#62728A" },
  table: { border: "1 solid #E5E7EB", borderRadius: 6 },
  tableRow: { flexDirection: "row", borderBottom: "1 solid #E5E7EB", paddingVertical: 6, paddingHorizontal: 8 },
  tableHeaderRow: { flexDirection: "row", backgroundColor: "#F7F8FA", paddingVertical: 6, paddingHorizontal: 8 },
  colRank: { width: 24, fontSize: 8, color: "#6B7280" },
  colTitle: { flex: 1, fontSize: 9 },
  colPlatform: { width: 70, fontSize: 8, color: "#6B7280" },
  colNumber: { width: 70, fontSize: 9, textAlign: "right" },
  headerCell: { fontSize: 8, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 8, color: "#9CA3AF", textAlign: "center" },
});

export interface ReportData {
  clientName: string;
  periodLabel: string;
  totalImpressions: number;
  totalEngagement: number;
  totalClicks: number;
  engagementRate: string;
  postInsightsAvailable: boolean;
  pageStats: {
    name: string;
    platform: string;
    updatedAt: string;
    periodLabel: string;
    views: number | null;
    follows: number | null;
    visits: number | null;
    interactions: number | null;
    videoViews: number | null;
    unfollows: number | null;
  }[];
  platformBreakdown: { platform: string; engagement: number }[];
  topPosts: { title: string; platform: string; impressions: number; engagementRate: string }[];
  generatedAt: string;
}

export function MonthlyReportDocument({ data }: { data: ReportData }) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text fixed style={styles.clientLabel}>{data.clientName}</Text>
        <View style={styles.header}>
          <Text style={styles.brand}>NEXT LEVEL - Raport de performanță</Text>
          <Text style={styles.title}>{data.clientName}</Text>
          <Text style={styles.subtitle}>{data.periodLabel}</Text>
        </View>

        <Text style={styles.sectionTitle}>Statistici pagină / cont</Text>
        <Text style={styles.note}>
          Ultimul instantaneu colectat pentru fiecare cont activ. Vizualizările, vizitele și interacțiunile
          acoperă cele 28 de zile asociate colectării. Urmăririle reprezintă totalul raportat la colectare.
          Simbolul — indică o metrică indisponibilă; valoarea 0 indică zero raportat.
        </Text>
        {data.pageStats.length === 0 ? (
          <Text style={styles.note}>Încă nu au fost colectate statistici la nivel de pagină pentru conturile active ale acestui client.</Text>
        ) : data.pageStats.map((account, index) => (
          <View key={index} style={styles.accountCard} wrap={false}>
            <Text style={styles.accountTitle}>{account.name} · {account.platform}</Text>
            <Text style={styles.subtitle}>Perioadă: {account.periodLabel}</Text>
            <Text style={styles.subtitle}>Actualizat: {account.updatedAt}</Text>
            <View style={styles.accountMetrics}>
              {[
                { label: "Vizualizări", value: account.views },
                { label: "Urmăriri", value: account.follows },
                { label: "Vizite", value: account.visits },
                { label: "Interacțiuni", value: account.interactions },
                ...(account.videoViews !== null ? [{ label: "Vizionări video", value: account.videoViews }] : []),
                ...(account.unfollows !== null ? [{ label: "Dezabonări", value: account.unfollows }] : []),
              ].map(metric => (
                <View key={metric.label} style={styles.accountMetric}>
                  <Text style={styles.statLabel}>{metric.label}</Text>
                  <Text style={styles.accountValue}>{metric.value === null ? "—" : metric.value.toLocaleString("ro-RO")}</Text>
                </View>
              ))}
            </View>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Performanța postărilor</Text>
        <Text style={styles.note}>
          {data.postInsightsAvailable
            ? "Statisticile postărilor colectate în ultimele 30 de zile. Pentru fiecare postare este folosită o singură dată cea mai recentă valoare cumulată."
            : "Nu sunt încă disponibile statistici pentru postările acestui client în ultimele 30 de zile. Statisticile paginilor sunt afișate separat mai sus."}
        </Text>
        {data.postInsightsAvailable && <>
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Afișări totale</Text>
            <Text style={styles.statValue}>{data.totalImpressions.toLocaleString("ro-RO")}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Interacțiuni</Text>
            <Text style={styles.statValue}>{data.totalEngagement.toLocaleString("ro-RO")}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Click-uri</Text>
            <Text style={styles.statValue}>{data.totalClicks.toLocaleString("ro-RO")}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Rată interacțiune</Text>
            <Text style={styles.statValue}>{data.engagementRate}%</Text>
          </View>
        </View>

        <View wrap={false}>
        <Text style={styles.sectionTitle}>Distribuție pe canale</Text>
        <View style={styles.table}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.headerCell, { flex: 1 }]}>Platformă</Text>
            <Text style={[styles.headerCell, styles.colNumber]}>Interacțiuni</Text>
          </View>
          {data.platformBreakdown.map((p) => (
            <View key={p.platform} style={styles.tableRow}>
              <Text style={{ flex: 1, fontSize: 9 }}>{p.platform}</Text>
              <Text style={styles.colNumber}>{p.engagement.toLocaleString("ro-RO")}</Text>
            </View>
          ))}
        </View>
        </View>

        <View wrap={false}>
        <Text style={styles.sectionTitle}>Top postări</Text>
        <View style={styles.table}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.headerCell, styles.colRank]}>#</Text>
            <Text style={[styles.headerCell, styles.colTitle]}>Postare</Text>
            <Text style={[styles.headerCell, styles.colPlatform]}>Canal</Text>
            <Text style={[styles.headerCell, styles.colNumber]}>Afișări</Text>
            <Text style={[styles.headerCell, styles.colNumber]}>Rată</Text>
          </View>
          {data.topPosts.map((p, idx) => (
            <View key={idx} style={styles.tableRow}>
              <Text style={styles.colRank}>{idx + 1}</Text>
              <Text style={styles.colTitle}>{p.title}</Text>
              <Text style={styles.colPlatform}>{p.platform}</Text>
              <Text style={styles.colNumber}>{p.impressions.toLocaleString("ro-RO")}</Text>
              <Text style={styles.colNumber}>{p.engagementRate}%</Text>
            </View>
          ))}
        </View>
        </View>
        </>}

        <Text fixed style={styles.footer} render={({ pageNumber, totalPages }) =>
          `${data.clientName} · Next Level Advertising Agency · ${data.generatedAt} · ${pageNumber}/${totalPages}`
        } />
      </Page>
    </Document>
  );
}
