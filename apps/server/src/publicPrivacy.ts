import type { FastifyInstance } from "fastify";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface PrivacyOptions {
  /** Name of the person or organisation responsible for the site. Shown as is. */
  controller?: string;
  /** How to reach them (an e-mail address). Shown as is. */
  contact?: string;
}

export type Lang = "fr" | "en";

/** `?lang=` wins; otherwise the first supported language of Accept-Language; otherwise French. */
export function pickLang(query: string | undefined, acceptLanguage: string | undefined): Lang {
  if (query === "fr" || query === "en") return query;
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part, i) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = Number(params.find((p) => p.trim().startsWith("q="))?.split("=")[1] ?? 1);
      return { lang: tag.trim().toLowerCase().split("-")[0], q: Number.isNaN(q) ? 0 : q, i };
    })
    .filter((x) => (x.lang === "fr" || x.lang === "en") && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return (ranked[0]?.lang as Lang | undefined) ?? "fr";
}

interface Text {
  title: string;
  updated: string;
  switchLabel: string;
  controllerFallback: string;
  contactFallback: string;
  body: (controller: string, contact: string) => string;
}

const fr: Text = {
  title: "Politique de confidentialité",
  updated: "Dernière mise à jour : décembre 2026. Cette page s'applique au site workout planner et à son application de montre Garmin (MonoLift).",
  switchLabel: "Langue",
  controllerFallback: "l'administrateur du site",
  contactFallback: "l'administrateur du site, qui t'a invité",
  body: (controller, contact) => `
<h2>Qui est responsable de tes données ?</h2>
<p>${controller}. Pour toute question ou demande sur tes données : ${contact}.</p>

<h2>À quoi ça sert</h2>
<p>Composer des séances de musculation et les suivre en direct depuis une montre. L'accès se fait sur invitation uniquement.
Tes données ne servent à rien d'autre : pas de publicité, pas de profilage, pas de revente, pas de statistiques d'audience.</p>

<h2>Les données collectées</h2>
<table>
<tr><th>Donnée</th><th>Pourquoi</th><th>Base légale</th></tr>
<tr><td>Adresse e-mail, nom et photo de ton compte Google</td><td>Te connecter et t'afficher dans le site</td><td>Exécution du service demandé</td></tr>
<tr><td>Tes séances (modèles), tes maisons et leur matériel, les personnes avec qui tu partages une maison</td><td>Fournir le service</td><td>Exécution du service demandé</td></tr>
<tr><td>Le déroulé de tes séances : exercices, séries, répétitions, charges, temps de repos, dates</td><td>Suivre et afficher la séance, garder l'historique</td><td>Exécution du service demandé</td></tr>
<tr><td>Ta fréquence cardiaque pendant une séance, lue par la montre</td><td>L'afficher en direct et dans l'historique de la séance</td><td>Ton consentement (donnée de santé) : elle n'est envoyée que si tu utilises l'application de montre</td></tr>
<tr><td>Le nom de ta montre appairée et sa dernière activité</td><td>Relier la montre à ton compte et pouvoir la révoquer</td><td>Exécution du service demandé</td></tr>
<tr><td>Cookies techniques (voir plus bas)</td><td>Rester connecté</td><td>Strictement nécessaires au service</td></tr>
</table>
<p>Le comptage des répétitions utilise l'accéléromètre de la montre. En temps normal, les mesures brutes restent sur la montre : seul le nombre de répétitions est envoyé.
Si un administrateur active le mode débogage sur son propre compte, sa montre envoie aussi ces mesures de mouvement au serveur pour régler le comptage ; il peut les télécharger et les effacer depuis les Réglages.</p>

<h2>Cookies</h2>
<p>Deux cookies techniques, nécessaires au fonctionnement, donc sans bandeau de consentement : un cookie de session (30 jours, supprimé quand tu te déconnectes)
et un cookie temporaire (10 minutes) pendant la connexion avec Google. Aucun cookie de mesure d'audience ni de publicité.</p>

<h2>Qui reçoit tes données</h2>
<ul>
<li><strong>Google</strong>, pour la connexion (« Se connecter avec Google »), selon sa propre politique de confidentialité.</li>
<li><strong>Garmin</strong> : l'application de montre échange avec le serveur par l'intermédiaire de l'application Garmin Connect de ton téléphone, qui relève de la politique de Garmin.</li>
<li>Les personnes avec qui tu partages une maison voient le nom de cette maison, son matériel et ton nom.</li>
<li>L'hébergeur du serveur, qui peut conserver des journaux techniques (par exemple ton adresse IP). Le site lui-même ne tient pas de journal d'activité.</li>
</ul>
<p>Tes données ne sont ni vendues ni transmises à d'autres tiers.</p>

<h2>Combien de temps</h2>
<p>Tant que ton compte existe. Tu peux supprimer une séance de l'historique à tout moment.
Quand tu supprimes ton compte, toutes tes données (séances, historique, fréquence cardiaque, maisons, montres) sont effacées immédiatement du serveur.
Un compte désactivé ou une invitation non utilisée ne garde que l'adresse e-mail.</p>

<h2>Tes droits</h2>
<p>Tu peux accéder à tes données, les faire corriger, les supprimer, t'opposer à leur traitement, demander leur portabilité et retirer ton consentement à tout moment
(il suffit de ne plus utiliser l'application de montre, ou de supprimer ton compte). Tu peux supprimer ton compte toi-même depuis le site (« Supprimer mon compte »).
Pour le reste, écris à ${contact}. Si tu estimes que tes droits ne sont pas respectés, tu peux saisir la CNIL (cnil.fr).</p>

<h2>Sécurité</h2>
<p>Connexion en HTTPS, sessions par cookie illisible par les scripts de la page, jeton de montre stocké sous forme d'empreinte, accès réservé aux personnes invitées.</p>

<h2>Santé</h2>
<p>Le contenu est une suggestion générale d'entraînement, pas un avis médical. Consulte un professionnel avant de commencer un nouveau programme.</p>

<h2>Modifications</h2>
<p>Cette page peut évoluer. La date de mise à jour est indiquée en haut.</p>`,
};

const en: Text = {
  title: "Privacy policy",
  updated: "Last updated: December 2026. This page applies to the workout planner site and its Garmin watch app (MonoLift).",
  switchLabel: "Language",
  controllerFallback: "the site administrator",
  contactFallback: "the site administrator, who invited you",
  body: (controller, contact) => `
<h2>Who is responsible for your data?</h2>
<p>${controller}. For any question or request about your data: ${contact}.</p>

<h2>What it is for</h2>
<p>Composing strength workouts and following them live from a watch. Access is by invitation only.
Your data is used for nothing else: no advertising, no profiling, no resale, no audience statistics.</p>

<h2>Data collected</h2>
<table>
<tr><th>Data</th><th>Why</th><th>Legal basis</th></tr>
<tr><td>E-mail address, name and picture of your Google account</td><td>Sign you in and show you on the site</td><td>Providing the service you asked for</td></tr>
<tr><td>Your workouts (templates), your homes and their equipment, the people you share a home with</td><td>Provide the service</td><td>Providing the service you asked for</td></tr>
<tr><td>How your sessions went: exercises, sets, reps, loads, rest times, dates</td><td>Follow and display the session, keep the history</td><td>Providing the service you asked for</td></tr>
<tr><td>Your heart rate during a session, read by the watch</td><td>Show it live and in the session history</td><td>Your consent (health data): it is only sent if you use the watch app</td></tr>
<tr><td>The name of your paired watch and its last activity</td><td>Link the watch to your account and let you revoke it</td><td>Providing the service you asked for</td></tr>
<tr><td>Technical cookies (see below)</td><td>Keep you signed in</td><td>Strictly necessary for the service</td></tr>
</table>
<p>Rep counting uses the watch's accelerometer. Normally the raw measurements stay on the watch: only the number of reps is sent.
If an administrator turns on the debug mode for their own account, their watch also sends these motion measurements to the server to tune the counting; they can download and erase them from the settings page.</p>

<h2>Cookies</h2>
<p>Two technical cookies, needed for the site to work, so no consent banner: a session cookie (30 days, removed when you sign out)
and a temporary cookie (10 minutes) while you sign in with Google. No audience-measurement or advertising cookies.</p>

<h2>Who receives your data</h2>
<ul>
<li><strong>Google</strong>, for sign-in ("Sign in with Google"), under its own privacy policy.</li>
<li><strong>Garmin</strong>: the watch app talks to the server through the Garmin Connect app on your phone, which is covered by Garmin's policy.</li>
<li>People you share a home with see that home's name, its equipment and your name.</li>
<li>The server's host, which may keep technical logs (for example your IP address). The site itself keeps no activity log.</li>
</ul>
<p>Your data is neither sold nor passed on to any other third party.</p>

<h2>How long</h2>
<p>As long as your account exists. You can delete a session from the history at any time.
When you delete your account, all your data (sessions, history, heart rate, homes, watches) is erased from the server immediately.
A deactivated account or an unused invitation keeps only the e-mail address.</p>

<h2>Your rights</h2>
<p>You can access your data, have it corrected or erased, object to its processing, ask for its portability and withdraw your consent at any time
(just stop using the watch app, or delete your account). You can delete your account yourself from the site ("Supprimer mon compte").
For anything else, write to ${contact}. If you think your rights are not respected, you can lodge a complaint with your data protection authority
(in France, the CNIL: cnil.fr).</p>

<h2>Security</h2>
<p>HTTPS connection, session cookie that page scripts cannot read, watch token stored as a hash, access limited to invited people.</p>

<h2>Health</h2>
<p>The content is a general training suggestion, not medical advice. Check with a professional before starting a new training program.</p>

<h2>Changes</h2>
<p>This page may change. The update date is shown at the top.</p>`,
};

const texts: Record<Lang, Text> = { fr, en };

/**
 * Privacy notice (GDPR), public: no sign-in, no user data. Static text in French and English; the
 * language follows `?lang=`, then the browser's Accept-Language, and a switch is always shown.
 * The only variable parts are the controller and the contact, set by the operator in the environment.
 */
export function registerPublicPrivacy(app: FastifyInstance, opts: PrivacyOptions = {}) {
  app.get<{ Querystring: { lang?: string } }>("/privacy", async (req, reply) => {
    const lang = pickLang(req.query.lang, req.headers["accept-language"]);
    const t = texts[lang];
    const controller = opts.controller ? esc(opts.controller) : t.controllerFallback;
    const contact = opts.contact ? `<a href="mailto:${esc(opts.contact)}">${esc(opts.contact)}</a>` : t.contactFallback;
    const link = (l: Lang, label: string) =>
      l === lang ? `<strong aria-current="true">${label}</strong>` : `<a href="/privacy?lang=${l}" hreflang="${l}" lang="${l}">${label}</a>`;
    const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title} — workout planner</title>
<link rel="icon" type="image/png" href="/favicon-32.png">
<style>
 body{font-family:system-ui,sans-serif;background:#0f1115;color:#eef1f6;max-width:50rem;margin:0 auto;padding:1rem;line-height:1.55}
 a{color:#4cc38a} h1,h2{line-height:1.2} h2{margin-top:2rem}
 nav{text-align:right} nav a,nav strong{padding:.3rem .5rem}
 table{border-collapse:collapse;width:100%} th,td{border:1px solid #2a2f3a;padding:.5rem;text-align:left;vertical-align:top}
 th{background:#1a1d24}
</style></head><body>
<nav aria-label="${t.switchLabel}">${link("fr", "Français")} | ${link("en", "English")}</nav>
<h1>${t.title}</h1>
<p>${t.updated}</p>
${t.body(controller, contact)}
</body></html>`;
    return reply
      .headers({ "cache-control": "public, max-age=300", vary: "Accept-Language", "x-content-type-options": "nosniff" })
      .type("text/html; charset=utf-8")
      .send(html);
  });
}
