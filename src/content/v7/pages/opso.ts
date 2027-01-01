/**
 * OpSo page (pillar 3, our own product: iPhone app in the App Store since 2026-11-05, Android public on Google Play since
 * 2026-11-09). Countries, checked 2026-12-31: the EU, Norway, Iceland, Switzerland and more on both stores; not the USA and
 * Turkey, and since 2026-11-30 not the UK. The page gives no number of countries, because a number goes out of date.
 * German is the source. This page keeps the owner-approved
 * "du" voice of the previous OpSo page (PR #53); the rest of the site uses "Sie". Only features that exist now.
 * Images: the app screens are captures of the iPhone app 1.6.0 in the simulator (invented people, no portraits), files at
 * twice the declared size; the QR code on the share screen is real and opens the example card of Felix Berger;
 * the four example cards are captures of our public sample cards (fictional profiles, no portraits since 2026-12-31;
 * the pictures on three of them are our own renders, not AI-generated), one set in German and one in English; the NFC
 * card render is our own 3D concept render (not AI-generated). The NFC card shows no price anywhere (owner decision 78, 2026-11-15).
 */
import type { L3, PageDef, PageSet } from "../types";

/** Public App Store listing. Reused by the Produkte page. */
export const APP_STORE = "https://apps.apple.com/app/id6826541629" as const;
/** Public Google Play listing (live since 2026-11-09). Reused by the Produkte page. */
export const PLAY = "https://play.google.com/store/apps/details?id=de.opsolid.verso" as const;

/** The product's own site. Its start page has an address of its own in German; the other one can be switched to Turkish. */
const PRODUCT_SITE = { de: "https://card.opsolid.de/de", en: "https://card.opsolid.de/" } as const;
/** How OpSo helps at a fair, in German only. */
const FAIR_GUIDE = "https://card.opsolid.de/de/messe" as const;

const APP = (loc: L3, n: string) => `/img/v7/opso/app/${loc}-${n}.webp`;
/** The ground is the paper of the app: a light screen must not flash dark while it loads. Only the share screen is dark. */
const SCREEN = { w: 328, h: 710, ground: "#f5f4ef" } as const;
const SHARE_GROUND = "#17130f";
/** The picture at the top: the home screen from the top to the empty band under its two buttons (960 x 1218 px). */
const HOME = { w: 480, h: 609, ground: "#f5f4ef" } as const;
const CARD = { w: 390, h: 847 } as const;
/** The home screen is the picture at the top of the page, so the row starts with what comes next: share, note, follow up. */
const SCREEN_KEYS = ["share", "contacts", "followup", "fairs", "chat", "design"] as const;
/** Felix first: his black card is the standard look of a new card (since 2026-12-29). */
const CARD_FILES = ["felix-berger", "clara-weber", "james-bennett", "maya-collins"] as const;
const CARD_GROUND = { "felix-berger": "#f5f4ef", "clara-weber": "#faf3e9", "james-bennett": "#111a26", "maya-collins": "#2a1a3d" } as const;

function screens(loc: L3, alts: string[], captions: string[]) {
  return SCREEN_KEYS.map((k, i) => ({ img: { src: APP(loc, k), ...SCREEN, ...(k === "share" ? { ground: SHARE_GROUND } : {}), alt: alts[i] }, caption: captions[i] }));
}
/** Each example card is a real published card (noindex, .example e-mail) at opso.cc/opso-demo-<name>; the link is the proof. */
function cards(lang: "de" | "en", alts: string[], captions: [string, string][], live: string) {
  return CARD_FILES.map((f, i) => ({
    img: { src: `/img/v7/opso/cards/${lang}-${f}.webp`, ...CARD, ground: CARD_GROUND[f], alt: alts[i] },
    caption: captions[i][0],
    sub: captions[i][1],
    link: { label: live, href: `https://opso.cc/opso-demo-${f}` as const },
  }));
}

const de: PageDef = {
  key: "opso",
  meta: {
    title: "OpSo: Karte, Kontakte und Follow-up an einem Ort",
    description:
      "OpSo: kostenlose digitale Visitenkarte mit Kontaktliste und Follow-up. iPhone: App Store. Android: Google Play. Empfänger brauchen keine App. Von OpSolid.",
  },
  crumbs: ["produkte"],
  crumb: "OpSo",
  hero: {
    eyebrow: "OpSo · by OpSolid",
    h1: ["Karte, Kontakte, Follow-up.", "Wen du triffst, vergisst du nicht", ""],
    lede: "OpSo ist die digitale Visitenkarte mit Kontaktliste. Du teilst deine Karte per QR-Code, NFC oder Link, notierst, wo ihr euch getroffen habt, und fasst rechtzeitig nach.",
    primary: { label: "Im App Store laden", href: APP_STORE },
    secondary: { label: "Auf Google Play laden", href: PLAY },
    facts: ["iPhone: App Store. Android: Google Play", "Heute kostenlos, ohne Werbung", "Empfänger brauchen keine App", "Stand: 31.12.2026"],
    media: {
      kind: "image",
      img: { src: APP("de", "home"), ...HOME, alt: "Startbildschirm von OpSo: schwarze Karte von Felix Berger mit Link, darunter Teilen und Bearbeiten (Demodaten)" },
      frame: "phone",
      cut: true,
      caption: "Startbildschirm der iPhone-App, Demodaten",
      fig: "0.1",
    },
  },
  blocks: [
    {
      t: "gallery",
      id: "beispielkarten",
      label: "Beispielkarten",
      h: "Deine Webkarte, in deinem Stil",
      lede: "Vier Beispiele. Schwarz wie bei Felix ist der Standard für neue Karten; andere Layouts und Farben wählst du im Karteneditor der App. Du trägst deine Angaben ein, ein Foto ist freiwillig. Jedes Beispiel ist live und öffnet sich im Browser, so wie beim Empfänger.",
      frame: "phone",
      tag: "Beispiel · Musterkarten, Namen erfunden, eigene 3D-Bilder",
      items: cards(
        "de",
        [
          "Beispielkarte Felix Berger, Produktdesigner: schwarze Visitenkarte mit kupferfarbenem Namen auf hellem Grund",
          "Beispielkarte Clara Weber, Architektin, in hellen Steintönen, darauf ein Architekturmodell",
          "Beispielkarte James Bennett, Unternehmensberater, in klassischem Navy, darauf Gewichte auf einer Waage",
          "Beispielkarte Maya Collins, Markendesignerin, in Koralle und Violett, darauf ein Farbfächer",
        ],
        [
          ["Felix Berger, Produktdesigner", "Schwarz & Kupfer"],
          ["Clara Weber, Architektin", "Helle Steintöne"],
          ["James Bennett, Unternehmensberater", "Klassisches Navy"],
          ["Maya Collins, Markendesignerin", "Koralle & Violett"],
        ],
        "Live-Karte ansehen",
      ),
      cta: { label: "Mehr zu OpSo auf card.opsolid.de", href: PRODUCT_SITE.de },
    },
    {
      t: "situations",
      id: "zielgruppe",
      label: "Zielgruppe",
      note: "Für den Handschlag gebaut.",
      h: "Für wen OpSo gemacht ist",
      lede: "Für Menschen, die vom persönlichen Gespräch leben und es danach in Ruhe weiterführen wollen. Wer überwiegend online Kontakte knüpft, ist in einem Business-Netzwerk besser aufgehoben.",
      items: [
        { h: "Messebesucher", p: "Viele Gespräche an einem Tag, und später weißt du noch, wer was wollte." },
        { h: "Kleine Aussteller", p: "Karte teilen, Kontakt festhalten, nach der Messe nachfassen." },
        { h: "Freiberufler und Berater", p: "Eine Karte, die du überall zeigst, und eine Liste, die mitwächst." },
        { h: "Selbstständige, Dienstleister und lokale Betriebe", p: "Ein Link und ein QR-Code statt Stapel von Papierkarten." },
        { h: "Veranstalter und Community-Organisatoren", p: "Wer vieles organisiert, trifft viele und braucht einen Ort für alle Kontakte." },
      ],
      cta: { label: "Anleitung: OpSo auf der Messe", href: FAIR_GUIDE },
    },
    {
      t: "steps",
      id: "ablauf",
      label: "Ablauf",
      note: "Drei Schritte, die am Stand oder beim Händeschütteln passieren.",
      h: "Treffen. Merken. Nachfassen",
      items: [
        {
          h: "Karte teilen",
          p: "QR-Code zeigen, Handys aneinanderhalten (Android), NFC-Tag nutzen oder den Link senden. Deine Karte öffnet sich im Browser des Gegenübers.",
        },
        {
          h: "Festhalten, wen du wo getroffen hast",
          p: "Jeder Kontakt behält den Ort des Treffens, Notizen und einen Lead-Status. Eine Papier-Visitenkarte scannst du ein, und sie landet in derselben Liste.",
        },
        {
          h: "Rechtzeitig nachfassen",
          p: "Setze eine Erinnerung und sende eine fertige Follow-up-Nachricht, damit ein gutes Gespräch nicht am Stand endet.",
        },
      ],
    },
    {
      t: "gallery",
      id: "bildschirme",
      label: "Bildschirme",
      h: "Die App, Bildschirm für Bildschirm",
      lede: "Das sind echte Bildschirme der iPhone-App. Die gezeigten Personen und Firmen sind fiktive Demodaten.",
      frame: "phone",
      tag: "App-Screens · unbearbeitet, Demodaten",
      items: screens(
        "de",
        [
          "Teilen-Bildschirm mit QR-Code, Link und den Reitern QR und NFC-Karte",
          "Kontaktliste mit Firma, Rolle, Lead-Status und dem Ort des Treffens",
          "Kontakt mit dem Bereich Nachfassen: kennengelernt bei der ORGATEC, Erinnerung am 7. Januar 2027, Follow-up senden",
          "Messekalender mit Terminen und der Schaltfläche Ich gehe hin",
          "Ein Chat mit einem verbundenen Kontakt, mit Text, Foto und einer weitergegebenen Karte",
          "Karteneditor, Reiter Design, mit Vorschaubildern für den Seitenaufbau",
        ],
        [
          "Teilen per QR-Code, Link oder NFC-Karte",
          "Kontakte mit Lead-Status",
          "Erinnerung und Follow-up",
          "Messekalender",
          "Chat mit verbundenem Kontakt",
          "Karteneditor: Seitenaufbau wählen",
        ],
      ),
    },
    {
      t: "rows",
      id: "funktionen",
      label: "Funktionen",
      h: "Was OpSo heute schon kann",
      lede: "Nur Funktionen, die es in der App jetzt gibt. Nichts davon ist ein Versprechen für später.",
      items: [
        { tag: "Teilen", h: "Webkarte ohne App", p: "Deine Karte liegt unter opso.cc/deinname und öffnet sich in jedem Browser." },
        { tag: "Teilen", h: "QR, NFC-Tag und Antippen", p: "Teile per QR-Code, mit einem kompatiblen NFC-Tag oder auf Android durch Aneinanderhalten der Handys. NFC setzt ein kompatibles Smartphone voraus." },
        { tag: "Erfassen", h: "Visitenkarten-Scan", p: "Fotografiere eine Papierkarte und füge die Person deinen Kontakten hinzu." },
        {
          tag: "Kontakte",
          h: "„Wo wir uns trafen“",
          p: "Notizen, Lead-Status (heiß, warm, kalt, VIP) und der Ort des Treffens in einer durchsuchbaren Liste.",
        },
        { tag: "Nachfassen", h: "Follow-up-Erinnerungen", p: "Eine Erinnerung pro Kontakt und eine fertige Follow-up-Nachricht zum Anpassen und Senden." },
        {
          tag: "Messen",
          h: "Messekalender",
          p: "Eine kuratierte Liste von Messen. Tippe auf „Ich gehe hin“, neue Kontakte werden der Messe zugeordnet.",
        },
        { tag: "Austausch", h: "1:1-Nachrichten", p: "Schreibe mit verbundenen Personen, mit Text, Fotos und Dateien." },
        {
          tag: "Export",
          h: "Aufs Handy speichern",
          p: "Speichere einen Kontakt direkt im Adressbuch deines Handys oder exportiere deine Kontakte als CSV oder vCard.",
        },
      ],
    },
    {
      t: "product",
      id: "nfc-karte",
      ground: "char",
      label: "NFC-Karte",
      note: "Noch nicht bestellbar.",
      h: "Die physische NFC-Karte: ein Konzept",
      lede: "Eine Karte, die dein OpSo-Profil per Berührung öffnet.",
      name: "Physische NFC-Karte",
      chip: { kind: "plan", text: "in Vorbereitung" },
      status:
        "Konzept. Druckausführung und Verfügbarkeit werden nach dem Produktionstest bestätigt.",
      p: "Die geplante mattschwarze Karte öffnet dein OpSo-Profil per Berührung. Ein gedruckter QR-Code ist als Alternative vorgesehen.",
      points: [
        "Mattschwarze Karte im Standardformat",
      ],
      href: { label: "NFC-Karte gestalten", to: "opsoKarte" },
      media: {
        kind: "image",
        img: {
          src: "/img/v7/opso/render-hero.webp",
          w: 1600,
          h: 1200,
          alt: "Konzept-Render einer mattschwarzen NFC-Visitenkarte mit kupferfarbener Folienprägung, vorne das Logo, hinten QR-Code und Beispielname",
        },
        caption: "Render · Konzept, die endgültige Karte kann abweichen",
        fig: "6.1",
      },
    },
    {
      t: "principles",
      id: "daten",
      label: "Kosten und Daten",
      h: "Heute kostenlos, ohne Werbung",
      lede: "Es gibt keinen Checkout, keine Zahlungsdaten und keine Werbung.",
      cta: { label: "Zur Datenschutzerklärung", to: "privacy" },
      items: [
        {
          h: "Kostenlos",
          p: "Es wird nichts berechnet. Sollte sich das ändern, steht es vor jeder Berechnung auf dieser Seite.",
        },
        { h: "Du bestimmst, was öffentlich ist", p: "Auf deiner Karte erscheint nur, was du dafür freigibst." },
        { h: "Export jederzeit", p: "Deine Kontakte exportierst du als CSV oder vCard, deine Daten in der App." },
        { h: "Konto löschen jederzeit", p: "Das geht in der App. Details stehen in der Datenschutzerklärung." },
      ],
    },
    {
      t: "spec",
      id: "verfuegbarkeit",
      label: "Verfügbarkeit",
      footnote: "Stand: 31.12.2026.",
      h: "Wo es OpSo gibt",
      lede: "OpSo gibt es für das iPhone im App Store und für Android bei Google Play. Kostenlos.",
      cta: { label: "Im App Store laden", href: APP_STORE },
      cta2: { label: "Auf Google Play laden", href: PLAY },
      rows: [
        ["Erhältlich", "In der EU, in Norwegen, Island, der Schweiz und weiteren Ländern."],
        ["Noch nicht", "In den USA, in Großbritannien, der Türkei und einigen anderen Ländern."],
        ["Im Browser", "Jede veröffentlichte Karte öffnet sich im Browser, auch ohne App."],
        ["Eigene Domain", "Noch nicht. Karten werden unter opso.cc veröffentlicht."],
      ],
    },
    {
      t: "text",
      id: "von-opsolid",
      label: "Von OpSolid",
      note: "Unser eigenes Produkt, getrennt von der Beratung.",
      h: "OpSo ist ein Produkt von OpSolid",
      lede: "Wir entwickeln und betreiben OpSo selbst, von der ersten Skizze bis zum Betrieb.",
      paras: [
        "Dieselbe Arbeitsweise bringen wir in die KI-Beratung für Unternehmen: erst klären, was gebraucht wird, dann bauen, was im Alltag läuft.",
      ],
      cta: { label: "KI-Beratung für Unternehmen", to: "beratung" },
    },
  ],
  faq: {
    label: "Häufige Fragen",
    h: "Vor dem Start",
    items: [
      {
        q: "Braucht das Gegenüber die App?",
        a: "Nein. Deine veröffentlichte Karte öffnet sich im Browser. QR-Codes und kompatible NFC-Tags führen zu ihrem öffentlichen Link.",
      },
      {
        q: "Was kostet OpSo?",
        a: "Aktuell nichts: OpSo ist kostenlos und ohne Werbung.",
      },
      {
        q: "Gibt es OpSo fürs iPhone?",
        a: "Ja. OpSo ist kostenlos im App Store, in der EU, in Norwegen, Island, der Schweiz und weiteren Ländern (Stand: 31.12.2026), noch nicht in den USA, in Großbritannien und der Türkei. Deine Karte öffnet jeder mit iPhone auch ohne App im Browser.",
      },
      {
        q: "Was passiert mit meinen Daten?",
        a: "Du bestimmst, was auf deiner Karte öffentlich ist. Datenexport und Konto löschen sind jederzeit in der App möglich. Details stehen in der Datenschutzerklärung.",
      },
    ],
  },
  cta: {
    label: "OpSo",
    h: "Probier OpSo aus",
    p: "Fürs iPhone lädst du OpSo im App Store, für Android bei Google Play. Kostenlos. Noch nicht in den USA, in Großbritannien und der Türkei.",
    primary: { label: "Im App Store laden", href: APP_STORE },
    secondary: { label: "Auf Google Play laden", href: PLAY },
  },
  schema: {
    software: {
      name: "OpSo",
      description: "Digitale Visitenkarte mit Kontaktliste und Follow-up. Karte teilen per QR-Code, NFC oder Link; Empfänger brauchen keine App. iPhone-App im App Store, Android-App bei Google Play.",
      os: ["iOS", "Android"],
      installUrl: [APP_STORE, PLAY],
      category: "BusinessApplication",
    },
  },
};

const en: PageDef = {
  key: "opso",
  meta: {
    title: "OpSo: your card, contacts and follow-up",
    description:
      "OpSo is the free digital business card with contacts and follow-up. iPhone: App Store. Android: Google Play. Recipients need no app. By OpSolid.",
  },
  crumbs: ["produkte"],
  crumb: "OpSo",
  hero: {
    eyebrow: "OpSo · by OpSolid",
    h1: ["Card, contacts, follow-up.", "You won’t forget who you met", ""],
    lede: "OpSo is the digital business card with a contact list. You share your card by QR code, NFC or link, note where you met, and follow up in time.",
    primary: { label: "Download on the App Store", href: APP_STORE },
    secondary: { label: "Get it on Google Play", href: PLAY },
    facts: ["Free today, no ads", "Recipients need no app", "Not yet in the USA or the UK", "As of 31 Dec 2026"],
    media: {
      kind: "image",
      img: { src: APP("en", "home"), ...HOME, alt: "OpSo home screen: the black card of Felix Berger with its link, and the buttons Share and Edit (demo data)" },
      frame: "phone",
      cut: true,
      caption: "Home screen of the iPhone app, demo data",
      fig: "0.1",
    },
  },
  blocks: [
    {
      t: "gallery",
      id: "beispielkarten",
      label: "Example cards",
      h: "Your web card, in your own style",
      lede: "Four examples. Black, like Felix’s, is the default for new cards; other layouts and colours are yours to pick in the app’s card editor. You fill in your details; a photo is optional. Each example is live and opens in the browser, just as it does for a recipient.",
      frame: "phone",
      tag: "Example · sample cards, invented names, our own 3D pictures",
      items: cards(
        "en",
        [
          "Example card of Felix Berger, product designer: a black business card with the name in copper on a light ground",
          "Example card of Clara Weber, architect, in light stone tones, showing an architectural model",
          "Example card of James Bennett, business consultant, in classic navy, showing weights on a balance",
          "Example card of Maya Collins, brand designer, in coral and violet, showing a colour fan",
        ],
        [
          ["Felix Berger, product designer", "Black & copper"],
          ["Clara Weber, architect", "Light stone"],
          ["James Bennett, business consultant", "Corporate navy"],
          ["Maya Collins, brand designer", "Coral & violet"],
        ],
        "View the live card",
      ),
      cta: { label: "More about OpSo at card.opsolid.de", href: PRODUCT_SITE.en },
    },
    {
      t: "situations",
      id: "zielgruppe",
      label: "Audience",
      note: "Built for the handshake.",
      h: "Who OpSo is for",
      lede: "For people who live on conversations in person and want to follow them up calmly afterwards. If you mostly meet people online, a business network suits you better.",
      items: [
        { h: "Trade fair visitors", p: "Many conversations in one day, and later you still know who wanted what." },
        { h: "Small exhibitors", p: "Share your card, keep the contact, follow up after the fair." },
        { h: "Freelancers and consultants", p: "One card you can show anywhere, and a list that grows with you." },
        { h: "Self-employed people, service providers and local businesses", p: "A link and a QR code instead of stacks of paper cards." },
        { h: "Community and event organisers", p: "If you organise a lot, you meet a lot, and need one place for all contacts." },
      ],
    },
    {
      t: "steps",
      id: "ablauf",
      label: "How it works",
      note: "Three steps that happen at a stand or a handshake.",
      h: "Meet. Remember. Follow up",
      items: [
        {
          h: "Share your card",
          p: "Show a QR code, tap phones together (Android), use an NFC tag or send the link. Your card opens in the other person’s browser.",
        },
        {
          h: "Note who you met and where",
          p: "Every contact keeps the place you met, notes and a lead status. Scan a paper business card and it lands in the same list.",
        },
        {
          h: "Follow up in time",
          p: "Set a reminder and send a ready-made follow-up message, so a good conversation does not end at the stand.",
        },
      ],
    },
    {
      t: "gallery",
      id: "bildschirme",
      label: "Screens",
      h: "The app, screen by screen",
      lede: "These are real screens from the iPhone app. The people and companies shown are fictional demo data.",
      frame: "phone",
      tag: "App screens · unedited, demo data",
      items: screens(
        "en",
        [
          "Share screen with QR code, link and the tabs QR and NFC card",
          "Contacts list with company, role, lead status and where you met",
          "Contact with the follow-up section: met at ORGATEC, reminder on 7 January 2027, send follow-up",
          "Trade fair calendar with dates and an I’m going button",
          "A chat with a connected contact, with text, a photo and a card passed on",
          "Card editor, Design tab, with previews of the page structure",
        ],
        [
          "Share by QR code, link or NFC card",
          "Contacts with lead status",
          "Reminder and follow-up",
          "Trade fair calendar",
          "Chat with a connected contact",
          "Card editor: choose the structure",
        ],
      ),
    },
    {
      t: "rows",
      id: "funktionen",
      label: "Features",
      h: "What OpSo already does today",
      lede: "Only features that exist in the app now. Nothing here is a promise for later.",
      items: [
        { tag: "Sharing", h: "Web card, no app needed", p: "Your card lives at opso.cc/yourname and opens in any browser." },
        { tag: "Sharing", h: "QR, NFC tag and tap", p: "Share with a QR code, a compatible NFC tag or, on Android, by tapping phones together. NFC requires a compatible phone." },
        { tag: "Capture", h: "Business card scan", p: "Photograph a paper card and add the person to your contacts." },
        {
          tag: "Contacts",
          h: "“Where we met”",
          p: "Notes, lead status (hot, warm, cold, VIP) and the place you met, in one searchable list.",
        },
        { tag: "Follow-up", h: "Follow-up reminders", p: "A reminder per contact and a ready follow-up message to adapt and send." },
        {
          tag: "Fairs",
          h: "Trade fair calendar",
          p: "A curated list of fairs. Tap “I’m going” and new contacts are filed under the fair.",
        },
        { tag: "Messages", h: "1:1 messages", p: "Chat with people you are connected to, with text, photos and files." },
        {
          tag: "Export",
          h: "Save to your phone",
          p: "Save a contact straight into your phone’s address book, or export your contacts as CSV or vCard.",
        },
      ],
    },
    {
      t: "product",
      id: "nfc-karte",
      ground: "char",
      label: "NFC card",
      note: "Cannot be ordered yet.",
      h: "The physical NFC card: a concept",
      lede: "A card that opens your OpSo profile with a tap.",
      name: "Physical NFC card",
      chip: { kind: "plan", text: "in preparation" },
      status:
        "Concept. Print finish and availability will be confirmed after the production trial.",
      p: "The planned matte-black card opens your OpSo profile with a tap. A printed QR code is intended as a fallback.",
      points: [
        "Matte-black, standard-size card",
      ],
      href: { label: "Design your NFC card", to: "opsoKarte" },
      media: {
        kind: "image",
        img: {
          src: "/img/v7/opso/render-hero.webp",
          w: 1600,
          h: 1200,
          alt: "Concept render of a matte-black NFC business card with copper foil, logo on the front, QR code and sample name on the back",
        },
        caption: "Render · concept, the final card may differ",
        fig: "6.1",
      },
    },
    {
      t: "principles",
      id: "daten",
      label: "Cost and data",
      h: "Free today, no ads",
      lede: "There is no checkout, no payment details and no advertising.",
      cta: { label: "Read the privacy policy", to: "privacy" },
      items: [
        { h: "Free", p: "Nothing is charged. If that ever changes, it will be announced on this page before any charge." },
        { h: "You decide what is public", p: "Only what you release appears on your card." },
        { h: "Export any time", p: "Export your contacts as CSV or vCard, and your data from the app." },
        { h: "Delete your account any time", p: "You can do it in the app. Details are in the privacy policy." },
      ],
    },
    {
      t: "spec",
      id: "verfuegbarkeit",
      label: "Availability",
      footnote: "As of 31 Dec 2026.",
      h: "Where to get OpSo",
      lede: "OpSo is in the App Store for iPhone and on Google Play for Android. Free.",
      cta: { label: "Download on the App Store", href: APP_STORE },
      cta2: { label: "Get it on Google Play", href: PLAY },
      rows: [
        ["Available", "In the EU, Norway, Iceland, Switzerland and more countries."],
        ["Not yet", "In the USA, the UK, Turkey and some other countries."],
        ["In the browser", "Any published card opens in a browser, no app needed."],
        ["Own domain", "Not yet. Cards are published at opso.cc."],
      ],
    },
    {
      t: "text",
      id: "von-opsolid",
      label: "By OpSolid",
      note: "Our own product, separate from the consulting.",
      h: "OpSo is a product of OpSolid",
      lede: "We develop and run OpSo ourselves, from the first sketch to operation.",
      paras: [
        "We bring the same way of working to our AI consulting for companies: first clarify what is needed, then build what runs in daily work.",
      ],
      cta: { label: "AI consulting for companies", to: "beratung" },
    },
  ],
  faq: {
    label: "Frequently asked questions",
    h: "Before you get started",
    items: [
      {
        q: "Does the other person need the app?",
        a: "No. Your published card opens in a browser. QR codes and compatible NFC tags point to its public link.",
      },
      {
        q: "What does OpSo cost?",
        a: "Nothing at the moment: OpSo is free and has no ads.",
      },
      {
        q: "Can I get OpSo on my iPhone?",
        a: "Yes. OpSo is free in the App Store in the EU, Norway, Iceland, Switzerland and more countries (as of 31 Dec 2026), not yet in the USA, the UK and Turkey. Anyone with an iPhone can also open your card in the browser without the app.",
      },
      {
        q: "What happens to my data?",
        a: "You decide what is public on your card. You can export your data and delete your account in the app at any time. Details are in the privacy policy.",
      },
    ],
  },
  cta: {
    label: "OpSo",
    h: "Try OpSo",
    p: "On iPhone, get OpSo from the App Store; on Android, from Google Play. Free. Not yet in the USA, the UK and Turkey.",
    primary: { label: "Download on the App Store", href: APP_STORE },
    secondary: { label: "Get it on Google Play", href: PLAY },
  },
  schema: {
    software: {
      name: "OpSo",
      description: "Digital business card with a contact list and follow-up. Share your card by QR code, NFC or link; recipients need no app. iPhone app in the App Store, Android app on Google Play.",
      os: ["iOS", "Android"],
      installUrl: [APP_STORE, PLAY],
      category: "BusinessApplication",
    },
  },
};

const tr: PageDef = {
  key: "opso",
  meta: {
    title: "OpSo: kartın, kişilerin ve takibin tek yerde",
    description:
      "OpSo, kişi listesi ve takip özelliği olan ücretsiz dijital kartvizit. iPhone: App Store. Android: Google Play. Karşı tarafın uygulaması gerekmez.",
  },
  crumbs: ["produkte"],
  crumb: "OpSo",
  hero: {
    eyebrow: "OpSo · OpSolid’den",
    h1: ["Kart, kişiler, takip.", "Tanıştığın insanı unutmazsın", ""],
    lede: "OpSo, kişi listesi olan dijital kartvizit. Kartını karekod, NFC ya da bağlantıyla paylaşırsın, nerede tanıştığını not edersin ve zamanında takip edersin.",
    primary: { label: "App Store’dan indir", href: APP_STORE },
    secondary: { label: "Google Play’den indir", href: PLAY },
    facts: ["Bugün ücretsiz, reklamsız", "Karşı tarafın uygulaması gerekmez", "Türkiye’de henüz yok", "Güncelleme: 31.12.2026"],
    media: {
      kind: "image",
      img: { src: APP("tr", "home"), ...HOME, alt: "OpSo ana ekranı: Felix Berger’in bağlantılı siyah kartı, altında Paylaş ve Düzenle düğmeleri (demo veri)" },
      frame: "phone",
      cut: true,
      caption: "Ana ekran (iPhone), demo veri",
      fig: "0.1",
    },
  },
  blocks: [
    {
      t: "gallery",
      id: "beispielkarten",
      label: "Örnek kartlar",
      h: "Web kartın, kendi tarzında",
      lede: "Dört örnek. Yeni kartların standart görünümü Felix’inki gibi siyah; başka düzen ve renkleri uygulamanın kart düzenleyicisinde seçersin. Bilgilerini sen girersin, fotoğraf isteğe bağlı. Her örnek canlı; alıcıda olduğu gibi tarayıcıda açılır.",
      frame: "phone",
      tag: "Örnek · tanıtım kartları, isimler kurgusal, kendi 3B görsellerimiz",
      items: cards(
        "en",
        [
          "Ürün tasarımcısı Felix Berger’in örnek kartı: açık zeminde, adı bakır renginde yazılmış siyah kartvizit",
          "Mimar Clara Weber’in açık taş tonlarındaki örnek kartı, üzerinde bir mimari maket",
          "Danışman James Bennett’in klasik lacivert örnek kartı, üzerinde terazide duran ağırlıklar",
          "Marka tasarımcısı Maya Collins’in mercan ve mor örnek kartı, üzerinde bir renk yelpazesi",
        ],
        [
          ["Felix Berger, ürün tasarımcısı", "Siyah ve bakır"],
          ["Clara Weber, mimar", "Açık taş tonları"],
          ["James Bennett, danışman", "Klasik lacivert"],
          ["Maya Collins, marka tasarımcısı", "Mercan ve mor"],
        ],
        "Canlı kartı aç",
      ),
      cta: { label: "OpSo hakkında daha fazlası: card.opsolid.de", href: PRODUCT_SITE.en },
    },
    {
      t: "situations",
      id: "zielgruppe",
      label: "Kimler için",
      note: "El sıkışma için tasarlandı.",
      h: "OpSo kimler için",
      lede: "İşini yüz yüze sohbetlerle yürüten ve sonrasını rahatça takip etmek isteyenler için. Bağlantılarını çoğunlukla çevrimiçi kuruyorsan, bir iş ağı sana daha uygun.",
      items: [
        { h: "Fuar ziyaretçileri", p: "Bir günde çok sohbet edersin; sonra kimin ne istediğini hâlâ bilirsin." },
        { h: "Küçük fuar katılımcıları", p: "Kartını paylaş, kişiyi kaydet, fuardan sonra takip et." },
        { h: "Serbest çalışanlar ve danışmanlar", p: "Her yerde gösterebileceğin tek bir kart ve seninle büyüyen bir liste." },
        { h: "Kendi işini yapanlar, hizmet verenler ve yerel işletmeler", p: "Kâğıt kart destelerinin yerine bir bağlantı ve bir karekod." },
        { h: "Topluluk ve etkinlik organizatörleri", p: "Çok şey organize eden çok insanla tanışır; tüm kişiler için tek bir yer gerekir." },
      ],
    },
    {
      t: "steps",
      id: "ablauf",
      label: "Nasıl çalışır",
      note: "Standda ya da el sıkışırken gerçekleşen üç adım.",
      h: "Tanış. Hatırla. Takip et",
      items: [
        {
          h: "Kartını paylaş",
          p: "Karekodu göster, telefonları dokundur (Android), NFC etiketi kullan ya da bağlantıyı gönder. Kartın karşı tarafın tarayıcısında açılır.",
        },
        {
          h: "Kiminle nerede tanıştığını kaydet",
          p: "Her kişi, tanıştığınız yeri, notları ve bir durum etiketini taşır. Kâğıt kartviziti taratırsan aynı listeye eklenir.",
        },
        {
          h: "Zamanında takip et",
          p: "Bir hatırlatıcı kur ve hazır bir takip mesajı gönder; güzel bir sohbet stantta kalmasın.",
        },
      ],
    },
    {
      t: "gallery",
      id: "bildschirme",
      label: "Ekranlar",
      h: "Uygulama, ekran ekran",
      lede: "Bunlar iPhone uygulamasından gerçek ekranlar. Görünen kişiler ve şirketler kurgusal demo verisidir.",
      frame: "phone",
      tag: "Uygulama ekranları · düzenlenmemiş, demo veri",
      items: screens(
        "tr",
        [
          "Karekod, bağlantı ve QR ile NFC kart sekmelerini gösteren paylaşma ekranı",
          "Şirket, unvan, durum etiketi ve tanışılan yeri gösteren kişi listesi",
          "Kişinin Takip bölümü: tanışılan yer ORGATEC, 7 Ocak 2027 için hatırlatma, takip mesajı gönder",
          "Tarihler ve Gidiyorum düğmesiyle fuar takvimi",
          "Bağlantıdaki bir kişiyle yazı, fotoğraf ve iletilen bir kart içeren sohbet",
          "Kart editörünün Tasarım sekmesi, sayfa yapısı önizlemeleriyle",
        ],
        [
          "Karekod, bağlantı ya da NFC kartla paylaş",
          "Durum etiketli kişiler",
          "Hatırlatma ve takip",
          "Fuar takvimi",
          "Bağlantıda olduğun kişiyle sohbet",
          "Kart editörü: sayfa yapısını seç",
        ],
      ),
    },
    {
      t: "rows",
      id: "funktionen",
      label: "Özellikler",
      h: "OpSo bugün neler yapıyor",
      lede: "Yalnızca uygulamada şu anda var olan özellikler. Hiçbiri sonraya verilmiş bir söz değil.",
      items: [
        { tag: "Paylaşma", h: "Uygulamasız web kartı", p: "Kartın opso.cc/adin adresinde durur ve her tarayıcıda açılır." },
        {
          tag: "Paylaşma",
          h: "Karekod, NFC etiketi ve dokun",
          p: "Karekodla, uyumlu bir NFC etiketiyle ya da Android’de telefonları dokundurarak paylaş. NFC için uyumlu bir telefon gerekir.",
        },
        { tag: "Kaydetme", h: "Kartvizit tarama", p: "Kâğıt kartı fotoğrafla, kişiyi listene ekle." },
        {
          tag: "Kişiler",
          h: "“Nerede tanıştık”",
          p: "Notlar, durum etiketi (sıcak, ılık, soğuk, VIP) ve tanışılan yer; aranabilir tek bir listede.",
        },
        { tag: "Takip", h: "Takip hatırlatıcıları", p: "Kişi başına bir hatırlatıcı ve uyarlayıp gönderebileceğin hazır bir takip mesajı." },
        {
          tag: "Fuarlar",
          h: "Fuar takvimi",
          p: "Seçilmiş fuarların listesi. “Gidiyorum”a dokun, yeni kişiler o fuara eklenir.",
        },
        { tag: "Mesajlar", h: "Birebir mesajlaşma", p: "Bağlantıda olduğun kişilerle yazı, fotoğraf ve dosya ile mesajlaş." },
        {
          tag: "Dışa aktarma",
          h: "Telefonuna kaydet",
          p: "Bir kişiyi doğrudan telefonunun rehberine kaydet ya da kişilerini CSV veya vCard olarak dışa aktar.",
        },
      ],
    },
    {
      t: "product",
      id: "nfc-karte",
      ground: "char",
      label: "NFC kart",
      note: "Henüz sipariş verilemiyor.",
      h: "Fiziksel NFC kart: bir konsept",
      lede: "Tek dokunuşla OpSo profilini açan bir kart.",
      name: "Fiziksel NFC kart",
      chip: { kind: "plan", text: "hazırlanıyor" },
      status:
        "Konsept. Baskı özellikleri ve satış tarihi üretim denemesinden sonra kesinleşecek.",
      p: "Planlanan mat siyah kart, tek dokunuşla OpSo profilini açacak. Basılı karekodun alternatif olarak kullanılması planlanıyor.",
      points: [
        "Standart ölçülerde mat siyah kart",
      ],
      href: { label: "NFC kartını tasarla", to: "opsoKarte" },
      media: {
        kind: "image",
        img: {
          src: "/img/v7/opso/render-hero.webp",
          w: 1600,
          h: 1200,
          alt: "Bakır folyolu mat siyah bir NFC kartvizitin konsept görseli: önde logo, arkada karekod ve örnek ad",
        },
        caption: "Render · konsept, nihai kart farklılık gösterebilir",
        fig: "6.1",
      },
    },
    {
      t: "principles",
      id: "daten",
      label: "Maliyet ve veri",
      h: "Bugün ücretsiz, reklamsız",
      lede: "Ödeme adımı, ödeme bilgisi ve reklam yok.",
      cta: { label: "Gizlilik politikasına git", to: "privacy" },
      items: [
        { h: "Ücretsiz", p: "Hiçbir ücret alınmıyor. Bu değişirse, herhangi bir ücretten önce bu sayfada duyurulur." },
        { h: "Neyin herkese açık olduğuna sen karar verirsin", p: "Kartında yalnızca senin açtığın bilgiler görünür." },
        { h: "İstediğin an dışa aktar", p: "Kişilerini CSV veya vCard olarak, verilerini uygulamadan dışa aktarabilirsin." },
        { h: "İstediğin an hesabını sil", p: "Bunu uygulamadan yaparsın. Ayrıntılar gizlilik politikasında." },
      ],
    },
    {
      t: "spec",
      id: "verfuegbarkeit",
      label: "Uygulama durumu",
      footnote: "Güncelleme: 31.12.2026.",
      h: "OpSo’yu nereden alırsın",
      lede: "OpSo, iPhone için App Store’da, Android için Google Play’de. Ücretsiz.",
      cta: { label: "App Store’dan indir", href: APP_STORE },
      cta2: { label: "Google Play’den indir", href: PLAY },
      rows: [
        ["İndirilebilir", "AB, Norveç, İzlanda, İsviçre ve başka ülkelerde."],
        ["Henüz yok", "ABD, Birleşik Krallık, Türkiye ve bazı başka ülkelerde."],
        ["Tarayıcıda", "Yayınlanmış her kart tarayıcıda açılır, uygulama gerekmez."],
        ["Kendi alan adın", "Henüz değil. Kartlar opso.cc altında yayınlanır."],
      ],
    },
    {
      t: "text",
      id: "von-opsolid",
      label: "OpSolid’den",
      note: "Kendi ürünümüz, danışmanlıktan ayrı.",
      h: "OpSo, OpSolid’in bir ürünü",
      lede: "OpSo’yu ilk taslaktan işletmeye kadar kendimiz geliştirir ve işletiriz.",
      paras: [
        "Aynı çalışma biçimini şirketlere yönelik yapay zeka danışmanlığımıza da taşırız: önce neyin gerektiğini netleştirmek, sonra günlük işte çalışanı kurmak.",
      ],
      cta: { label: "Şirketler için yapay zeka danışmanlığı", to: "beratung" },
    },
  ],
  faq: {
    label: "Sık sorulan sorular",
    h: "Başlamadan önce",
    items: [
      {
        q: "Karşı tarafın uygulamaya ihtiyacı var mı?",
        a: "Hayır. Yayınladığın kart tarayıcıda açılır. Karekodlar ve uyumlu NFC etiketleri kartın herkese açık bağlantısına gider.",
      },
      {
        q: "OpSo ne kadar?",
        a: "Şu anda hiçbir şey: OpSo ücretsiz ve reklamsız.",
      },
      {
        q: "OpSo’yu iPhone’umda kullanabilir miyim?",
        a: "Evet. OpSo App Store’da ücretsiz: AB, Norveç, İzlanda, İsviçre ve başka ülkelerde (durum: 31.12.2026); ABD, Birleşik Krallık ve Türkiye’de henüz yok. iPhone’u olan herkes kartını uygulama olmadan tarayıcıda da açabilir.",
      },
      {
        q: "Verilerime ne olur?",
        a: "Kartında neyin herkese açık olduğuna sen karar verirsin. Verilerini istediğin an dışa aktarabilir, hesabını uygulamadan silebilirsin. Ayrıntılar gizlilik politikasında.",
      },
    ],
  },
  cta: {
    label: "OpSo",
    h: "OpSo’yu dene",
    p: "iPhone için OpSo’yu App Store’dan, Android için Google Play’den indir. Ücretsiz. ABD, Birleşik Krallık ve Türkiye’de henüz yok.",
    primary: { label: "App Store’dan indir", href: APP_STORE },
    secondary: { label: "Google Play’den indir", href: PLAY },
  },
  schema: {
    software: {
      name: "OpSo",
      description: "Kişi listesi ve takip özelliği olan dijital kartvizit. Kartını karekod, NFC ya da bağlantıyla paylaş; karşı tarafın uygulaması gerekmez. iPhone uygulaması App Store’da, Android uygulaması Google Play’de.",
      os: ["iOS", "Android"],
      installUrl: [APP_STORE, PLAY],
      category: "BusinessApplication",
    },
  },
};

export const page: PageSet = { de, en, tr };

type Software = NonNullable<NonNullable<PageDef["schema"]>["software"]>;
function software(d: PageDef): Software {
  if (!d.schema?.software) throw new Error("opso: schema.software missing");
  return d.schema.software;
}
/** The OpSo SoftwareApplication markup per locale, reused on the Produkte page (PLAN 6.4). */
export const OPSO_SOFTWARE: Record<L3, Software> = { de: software(de), en: software(en), tr: software(tr) };
