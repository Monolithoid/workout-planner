import type { FastifyInstance } from "fastify";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface PrivacyOptions {
  /** Name of the person or organisation responsible for the site. Shown as is. */
  controller?: string;
  /** How to reach them (an e-mail address). Shown as is. */
  contact?: string;
}

/**
 * Privacy notice (GDPR), public: no sign-in, no user data. Static text; the only variable parts are
 * the controller and the contact, set by the operator in the environment.
 */
export function registerPublicPrivacy(app: FastifyInstance, opts: PrivacyOptions = {}) {
  const controller = opts.controller ? esc(opts.controller) : "l'administrateur du site";
  const contact = opts.contact
    ? `<a href="mailto:${esc(opts.contact)}">${esc(opts.contact)}</a>`
    : "l'administrateur du site, qui t'a invité";

  app.get("/privacy", async (_req, reply) => {
    const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Politique de confidentialité — workout planner</title>
<link rel="icon" type="image/png" href="/favicon-32.png">
<style>
 body{font-family:system-ui,sans-serif;background:#0f1115;color:#eef1f6;max-width:50rem;margin:0 auto;padding:1rem;line-height:1.55}
 a{color:#4cc38a} h1,h2{line-height:1.2} h2{margin-top:2rem}
 table{border-collapse:collapse;width:100%} th,td{border:1px solid #2a2f3a;padding:.5rem;text-align:left;vertical-align:top}
 th{background:#1a1d24}
</style></head><body>
<h1>Politique de confidentialité</h1>
<p>Dernière mise à jour : décembre 2026. Cette page s'applique au site workout planner et à son application de montre Garmin (MonoLift).</p>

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
<p>Le comptage des répétitions utilise l'accéléromètre de la montre. Les mesures brutes restent sur la montre : seul le nombre de répétitions est envoyé.</p>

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
<p>Cette page peut évoluer. La date de mise à jour est indiquée en haut.</p>
</body></html>`;
    return reply
      .headers({ "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" })
      .type("text/html; charset=utf-8")
      .send(html);
  });
}
