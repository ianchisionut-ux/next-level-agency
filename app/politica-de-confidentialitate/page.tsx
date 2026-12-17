import Link from "@/components/IntentLink";
import { pageMetadata } from "@/lib/seo";
import LegalPage from "@/components/LegalPage";
import { siteConfig } from "@/lib/data";

export const metadata = pageMetadata("Politica de Confidențialitate | Next Level Agency și Signal", "Datele prelucrate de Next Level Agency și aplicația Signal: integrări Google, utilizare, stocare, securitate, deconectare și ștergere.", "/politica-de-confidentialitate");

export default function PrivacyPolicyPage() {
  return (
    <LegalPage title="Politica de Confidențialitate" updated="17 decembrie 2026">
      <p>
        Această politică explică prelucrarea datelor pe site-ul Next Level Agency și în
        aplicația <Link href="/signal" className="text-blue underline">Signal</Link>,
        panoul nostru de gestionare a conținutului și rapoartelor de marketing pentru
        clienți. Se aplică vizitatorilor, utilizatorilor și datelor conturilor pe care
        aceștia le conectează, inclusiv prin serviciile Google.
      </p>

      <h2>1. Cine prelucrează datele</h2>
      <p>
        Site-ul și Signal sunt operate de <strong>{siteConfig.legalName}</strong>,
        cu sediul în {siteConfig.address}, CUI {siteConfig.cui}, înregistrată la
        Registrul Comerțului sub nr. {siteConfig.tradeRegistryNumber}.
        Pentru întrebări, solicitări de acces sau ștergere, scrie la{" "}
        <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a>.
      </p>
      <p>
        Pentru datele administrate în numele unui client, le prelucrăm potrivit
        serviciului solicitat și instrucțiunilor clientului. Persoana care conectează
        un cont trebuie să aibă dreptul de a-l administra și de a permite accesul
        membrilor spațiului de lucru.
      </p>

      <h2>2. Datele site-ului și ale contului Signal</h2>
      <ul>
        <li>Date de contact furnizate prin formulare, email sau WhatsApp: nume, email, telefon și mesajul trimis.</li>
        <li>Datele contului și ale spațiului de lucru: identitatea utilizatorului, apartenența și rolul său în spațiu.</li>
        <li>Conținut introdus în aplicație: texte, fișiere media, campanii, programări și notele postărilor.</li>
        <li>Date tehnice necesare funcționării și securității, precum sesiunea de autentificare și erorile aplicației. Cookie-urile opționale de analiză ale site-ului depind de alegerea ta.</li>
      </ul>

      <h2>3. Ce date Google accesează Signal</h2>
      <p>
        Integrarea Google este opțională. Accesăm datele numai după autorizarea ta,
        în limitele permisiunilor acordate și ale conturilor sau proprietăților
        selectate pentru spațiul de lucru:
      </p>
      <ul>
        <li><strong>Google Calendar:</strong> identificatorul calendarului creat de aplicație și evenimentele gestionate în acel calendar, cu titlu, descriere, interval și identificator de sincronizare. Folosim accesul <code>calendar.app.created</code> pentru calendarul propriu al aplicației.</li>
        <li><strong>Google Business Profile:</strong> conturile și locațiile de business la care ai acces, identificatorii și denumirile lor, postările gestionate și indicatorii de performanță disponibili, precum afișări, cereri de indicații, clickuri pe apel și pe site. Permisiunea <code>business.manage</code> permite funcțiile de publicare și raportare.</li>
        <li><strong>Google Analytics 4:</strong> lista proprietăților și fluxurilor de date accesibile, identificatorii lor și rapoarte agregate despre trafic, utilizatori, sesiuni și evenimente. Accesul <code>analytics.readonly</code> este doar pentru citire.</li>
        <li><strong>Google Search Console:</strong> proprietățile web accesibile și statisticile de căutare disponibile, inclusiv clickuri, afișări, poziție, pagini și interogări. Accesul <code>webmasters.readonly</code> este doar pentru citire.</li>
        <li><strong>Date de autorizare:</strong> tokenuri de acces și de reîmprospătare, permisiunile acordate și expirarea accesului, necesare menținerii integrării.</li>
      </ul>

      <h2>4. Cum folosim datele</h2>
      <p>
        Folosim datele pentru funcțiile pe care le soliciți: afișarea conturilor
        disponibile, conectarea lor la clientul potrivit, sincronizarea calendarului,
        publicarea conținutului programat, afișarea statisticilor și generarea
        rapoartelor, inclusiv PDF. Datele și rapoartele sunt asociate spațiului de
        lucru în care a fost configurată integrarea.
      </p>
      <p>
        Datele Google nu sunt vândute și nu sunt folosite pentru direcționarea sau
        personalizarea reclamelor. Nu folosim datele obținute prin API-urile Google
        Workspace pentru dezvoltarea, îmbunătățirea sau antrenarea modelelor generale
        de inteligență artificială ori învățare automată. Nu transmitem datele Google
        unor furnizori pentru antrenarea unor astfel de modele.
      </p>
      <p>
        Utilizarea și transferul informațiilor primite prin API-urile Google respectă{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-blue underline" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>,
        inclusiv cerințele Limited Use. Autorizarea unei integrări nu acordă acces
        celorlalte spații de lucru la datele clientului respectiv.
      </p>

      <h2>5. Temeiul și controlul prelucrării</h2>
      <p>
        Prelucrăm datele pentru furnizarea serviciului solicitat și executarea
        relației contractuale, pentru răspunsul la cererile tale, pentru securitatea
        aplicației și pentru obligațiile legale aplicabile. Integrările Google
        necesită autorizarea ta separată; cookie-urile opționale necesită
        consimțământul corespunzător. Poți folosi funcțiile care nu depind de o
        integrare fără să conectezi serviciul respectiv.
      </p>

      <h2>6. Stocare, securitate și acces</h2>
      <p>
        Datele aplicației sunt stocate în infrastructura folosită pentru furnizarea
        serviciului: Vercel pentru găzduire, Neon/PostgreSQL pentru baza de date și
        Vercel Blob pentru fișierele încărcate. Acești furnizori tehnici pot prelucra
        date în măsura necesară funcționării serviciului. Când publici sau sincronizezi,
        conținutul necesar este transmis platformei pe care ai ales-o.
      </p>
      <p>
        Tokenurile de autorizare sunt criptate pe server cu AES-256-GCM. Accesul în
        aplicație necesită autentificare și este controlat prin apartenența și rolul
        din spațiul de lucru. Membrii autorizați ai acelui spațiu pot vedea conținutul
        și rapoartele clientului potrivit drepturilor lor. Limităm accesul tehnic la
        date la ceea ce este necesar operării, asistenței și securității serviciului.
      </p>

      <h2>7. Păstrare, deconectare și ștergere</h2>
      <p>
        Păstrăm datele cât sunt necesare furnizării serviciului și istoricului solicitat
        de client, ori îndeplinirii obligațiilor legale. Poți opri o integrare din
        panoul Signal, în Conturi conectate, integrările de marketing sau setările
        Google Calendar, după caz. Deconectarea oprește sincronizările viitoare;
        nu șterge automat postările, campaniile, evenimentele sau rapoartele istorice
        deja salvate.
      </p>
      <p>
        Poți revoca separat accesul din{" "}
        <a href="https://myaccount.google.com/connections" className="text-blue underline" target="_blank" rel="noopener noreferrer">conexiunile Contului Google</a>.
        Pentru ștergerea datelor și a istoricului păstrat în Signal, contactează-ne la{" "}
        <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a>,
        indicând contul și spațiul de lucru. Verificăm dreptul de a solicita ștergerea
        și îți comunicăm dacă anumite date trebuie păstrate în baza unei obligații
        legale. Ștergerea din Signal nu elimină automat conținutul deja publicat pe
        platformele conectate.
      </p>

      <h2>8. Drepturile tale</h2>
      <p>
        În condițiile GDPR, poți solicita accesul, rectificarea, ștergerea,
        restricționarea sau portabilitatea datelor și poți formula opoziție față de
        prelucrare. Îți poți retrage consimțământul fără a afecta prelucrarea efectuată
        anterior retragerii. Trimite solicitarea la{" "}
        <a href={"mailto:" + siteConfig.email} className="text-blue underline">{siteConfig.email}</a>.
        Ai și dreptul de a depune o plângere la Autoritatea Națională de Supraveghere
        a Prelucrării Datelor cu Caracter Personal (ANSPDCP).
      </p>

      <h2>9. Actualizări și informații utile</h2>
      <p>
        Publicăm modificările acestei politici pe această pagină, cu data actualizării.
        Dacă se schimbă utilizarea datelor Google, actualizăm informațiile relevante
        și solicităm o nouă autorizare când este necesară. Citește și{" "}
        <Link href="/signal" className="text-blue underline">prezentarea Signal</Link>,{" "}
        <Link href="/termeni-si-conditii" className="text-blue underline">Termenii și Condițiile</Link> și{" "}
        <Link href="/politica-de-cookies" className="text-blue underline">politica de cookie-uri</Link>.
      </p>
    </LegalPage>
  );
}
