import Link from "@/components/IntentLink";
import { pageMetadata } from "@/lib/seo";
import LegalPage from "@/components/LegalPage";
import { siteConfig } from "@/lib/data";

export const metadata = pageMetadata("Termeni și Condiții | Next Level Agency și Signal", "Condițiile de utilizare a site-ului Next Level Agency și a aplicației Signal pentru clienți, integrări și publicarea conținutului.", "/termeni-si-conditii");

export default function TermsPage() {
  return (
    <LegalPage title="Termeni și Condiții" updated="17 decembrie 2026">
      <p>
        Acești termeni se aplică site-ului Next Level Agency și aplicației{" "}
        <Link href="/signal" className="text-blue underline">Signal</Link>, folosită
        pentru gestionarea conținutului, campaniilor și rapoartelor de marketing.
        Utilizarea funcțiilor autentificate presupune acceptarea acestor condiții.
      </p>

      <h2>1. Operatorul serviciului</h2>
      <p>
        Site-ul și Signal sunt operate de <strong>{siteConfig.legalName}</strong>,
        cu sediul în {siteConfig.address}, CUI {siteConfig.cui}, înregistrată la
        Registrul Comerțului sub nr. {siteConfig.tradeRegistryNumber}.
        Ne poți contacta la{" "}
        <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a>.
      </p>

      <h2>2. Serviciile oferite</h2>
      <p>
        Site-ul prezintă serviciile de marketing digital, branding, dezvoltare web,
        SEO și automatizări. Signal oferă spații de lucru pentru clienți, pregătirea
        și programarea conținutului, calendar, integrări cu platforme externe și
        rapoarte. Funcțiile disponibile depind de configurarea spațiului, rolul
        utilizatorului și accesul acordat de platformele conectate. Condițiile
        comerciale ale unei colaborări sunt stabilite separat.
      </p>

      <h2>3. Conturi și spații de lucru</h2>
      <p>
        Protejează datele de autentificare și acordă acces numai persoanelor
        autorizate. La comutarea între clienți, verifică spațiul activ și conturile
        selectate înainte de publicare sau programare. Administratorul spațiului
        răspunde de membrii invitați și de drepturile acordate acestora.
      </p>

      <h2>4. Integrări Google și alte platforme</h2>
      <p>
        Conectează numai conturi pe care ai dreptul să le administrezi. Google
        Calendar sincronizează evenimentele aplicației într-un calendar creat de
        aceasta; Google Business Profile permite gestionarea postărilor și citirea
        performanței. Integrările Google Analytics 4 și Google Search Console sunt
        folosite pentru citirea rapoartelor proprietăților selectate, fără drepturi
        de modificare prin aceste permisiuni.
      </p>
      <p>
        Poți deconecta o integrare din aplicație și poți revoca accesul din contul
        furnizorului. Platformele externe au propriile condiții, permisiuni, limite
        și perioade de disponibilitate a datelor. Detaliile despre datele accesate,
        stocare și ștergere sunt în{" "}
        <Link href="/politica-de-confidentialitate" className="text-blue underline">Politica de Confidențialitate</Link>.
      </p>

      <h2>5. Conținut și publicare</h2>
      <p>
        Păstrezi drepturile asupra conținutului introdus și ne permiți să îl stocăm,
        procesăm și transmitem platformelor alese pentru executarea instrucțiunilor
        tale. Trebuie să ai drepturile asupra textelor, imaginilor și materialelor
        încărcate. Verifică informațiile, conturile destinatare și ora programării.
        Publicarea depinde și de aprobările și regulile platformei respective;
        un statut programat nu garantează acceptarea ulterioară de către aceasta.
      </p>

      <h2>6. Utilizare acceptabilă și proprietate intelectuală</h2>
      <p>
        Nu utiliza serviciul pentru conținut ilegal, acces neautorizat, încălcarea
        drepturilor altor persoane sau afectarea securității. Identitatea vizuală,
        codul și conținutul propriu Next Level sunt protejate de drepturile
        aplicabile. Mărcile și materialele terților aparțin titularilor lor.
      </p>

      <h2>7. Disponibilitate și rapoarte</h2>
      <p>
        Menținem serviciul și remediem problemele identificate, însă pot exista
        întreruperi, întârzieri de sincronizare sau schimbări ale API-urilor externe.
        Rapoartele reflectă datele și intervalele furnizate de platformele conectate;
        acestea pot avea întârzieri, praguri sau definiții diferite. Nu garantăm un
        anumit număr de clienți, vânzări sau rezultate ale campaniilor.
      </p>

      <h2>8. Oprirea integrărilor și solicitări privind datele</h2>
      <p>
        Deconectarea oprește utilizarea viitoare a integrării, dar nu șterge automat
        istoricul din Signal sau conținutul publicat pe platforma externă. Pentru
        închiderea accesului ori ștergerea datelor păstrate, scrie la{" "}
        <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a>.
        Solicitările sunt tratate potrivit drepturilor solicitantului și obligațiilor
        legale aplicabile, conform politicii de confidențialitate.
      </p>

      <h2>9. Modificări, lege aplicabilă și contact</h2>
      <p>
        Publicăm aici modificările termenilor, cu data actualizării. Se aplică
        legislația română, fără a limita drepturile obligatorii prevăzute de lege.
        Pentru clarificări sau o soluționare amiabilă a unei probleme, contactează-ne
        la <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a> sau {siteConfig.phone}.
      </p>
    </LegalPage>
  );
}
