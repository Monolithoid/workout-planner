import { useCallback, useEffect, useState } from "react";
import { HeartRateChart } from "./HeartRateChart";
import { type DebugSet, fmtDuration, ApiError, api, type Device, type HistoryItem, type HrDetail, type Me, type Workout, type WorkoutSummary } from "./api";
import { Admin } from "./Admin";
import { Avatar } from "./Avatar";
import { TextEditor } from "./TextEditor";
import { Homes } from "./Homes";
import { DialogHost, confirmDialog } from "./Dialog";
import { Icon, IconButton, type IconName } from "./Icons";
import { Import, copy } from "./Import";
import { workoutToDoc, workoutToMarkdown } from "@workout/shared";
import { LiveScreen } from "./Live";
import { useLive } from "./live";
import { useWakeLock } from "./wakeLock";
import { WatchSimulator } from "./Watch";

type Tab = "workouts" | "homes" | "live" | "watch" | "history" | "devices" | "admin" | "import" | "settings";
const TABS: [Tab, string, IconName][] = [["live", "En direct", "live"], ["workouts", "Séances", "clip"], ["homes", "Maisons et matériel", "house"], ["import", "Importer", "import"], ["history", "Historique", "history"], ["devices", "Appareils", "watch"], ["watch", "Montre (simulateur)", "sim"], ["settings", "Réglages", "gear"], ["admin", "Administration", "shield"]];
/** Tabs only the administrator sees. */
const ADMIN_ONLY: Tab[] = ["watch", "admin"];

/** Signed-out screen, or the app once /api/me answers. */
export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useWakeLock();
  useEffect(() => {
    api.me().then(setMe).catch(() => setMe(null));
  }, []);
  if (me === undefined) return null;
  if (me === null) return <Login />;
  return <Shell me={me} onMe={setMe} onLogout={() => void api.logout().then(() => setMe(null))} />;
}

function Login() {
  const result = new URLSearchParams(location.search).get("login");
  return (
    <div className="login">
      <img src="/logo.png" alt="" width={112} height={112} />
      <h1>MonoLift</h1>
      <p>Accès sur invitation.</p>
      <a className="button" href="/auth/login">Se connecter avec Google</a>
      {result === "denied" && <p className="error">Cette adresse n'est pas invitée (ou a été désactivée). Demande à l'administrateur de t'ajouter.</p>}
      {result === "failed" && <p className="error">La connexion a échoué. Réessaie.</p>}
    </div>
  );
}

function Shell({ me, onMe, onLogout }: { me: Me; onMe: (m: Me) => void; onLogout: () => void }) {
  const tabs = TABS.filter(([id]) => !ADMIN_ONLY.includes(id) || me.role === "admin");
  const [tab, setTab] = useState<Tab>(() => tabs.find(([id]) => id === location.hash.slice(1))?.[0] ?? "workouts");
  const [menu, setMenu] = useState(false);
  const live = useLive();
  const active = live.view && live.view.phase !== "finished";
  const go = (t: Tab) => { setTab(t); setMenu(false); history.replaceState(null, "", `#${t}`); };
  return (
    <>
      <DialogHost />
      <header className="topbar">
        <button className="burger" aria-label={menu ? "Masquer le menu" : "Afficher le menu"} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <span /><span /><span />
        </button>
        <img src="/logo.png" alt="" width={32} height={32} />
        <strong>{tabs.find(([id]) => id === tab)?.[1]}</strong>
        {active && tab !== "live" && <button className="pill" onClick={() => go("live")}>● En direct</button>}
      </header>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <nav className={menu ? "drawer open" : "drawer"} aria-hidden={!menu}>
        <div className="brand"><img src="/logo.png" alt="" width={40} height={40} /><strong>MonoLift</strong></div>
        {tabs.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? "tab on" : "tab"} onClick={() => go(id)} tabIndex={menu ? 0 : -1}>
            <Icon name={icon} size={24} />
            {label}{id === "live" && active ? " ●" : ""}
          </button>
        ))}
        <a className="tab strong" href="/format" target="_blank" rel="noreferrer" tabIndex={menu ? 0 : -1}>
          <Icon name="format" size={24} />
          Format d'import
        </a>
        <a className="tab strong" href="/privacy" target="_blank" rel="noreferrer" tabIndex={menu ? 0 : -1}>
          <Icon name="lock" size={24} />
          Confidentialité
        </a>
        <div className="account">
          <span className="who">
            <Avatar picture={me.picture} label={me.nickname ?? me.name ?? me.email} />
            <span>{me.nickname ?? me.name ?? me.email}</span>
          </span>
          <button className="ghost" onClick={onLogout}>Se déconnecter</button>
        </div>
        <small>Suggestions générales, pas un avis médical.</small>
      </nav>
      <main className={tab === "live" ? "wide" : ""}>
        {tab === "workouts" && <Workouts onStarted={() => setTab("live")} />}
        {tab === "homes" && <Homes />}
        {tab === "import" && <Import />}
        {tab === "live" && <LiveScreen live={live} onClose={() => setTab("workouts")} />}
        {tab === "watch" && <WatchSimulator />}
        {tab === "history" && <History />}
        {tab === "devices" && <Devices />}
        {tab === "settings" && <Settings me={me} onMe={onMe} onDeleted={onLogout} />}
        {tab === "admin" && <Admin myEmail={me.email} />}
      </main>
    </>
  );
}

function Workouts({ onStarted }: { onStarted: () => void }) {
  const [list, setList] = useState<WorkoutSummary[] | null>(null);
  const [editing, setEditing] = useState<Workout | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(() => void api.workouts().then(setList).catch(() => setError("Impossible de charger les séances.")), []);
  useEffect(load, [load]);

  if (editing) return <TextEditor initial={editing} onDone={() => { setEditing(null); load(); }} />;
  const start = (id: string) => api.start(id).then(onStarted).catch((e: Error) => setError(e.message === "session_already_active" ? "Une séance est déjà en cours." : "Démarrage impossible."));
  return (
    <>
      <h2>Mes séances</h2>
      {error && <p className="error">{error}</p>}
      {note && <p className="ok">{note}</p>}
      {list?.length === 0 && <p className="empty">Aucune séance pour l'instant. Importe-en une depuis « Importer ».</p>}
      <ul className="cards">
        {list?.map((w) => (
          <li key={w.id}>
            <strong>{w.name}</strong>
            <span className="row">
              <IconButton icon="play" kind="main" label="Lancer" onClick={() => start(w.id)} />
              <IconButton icon="gear" label="Modifier" onClick={() => void api.workout(w.id).then(setEditing)} />
              <IconButton icon="copy" label="Dupliquer" onClick={() => void api.duplicate(w.id).then(load)} />
              <IconButton icon="json" label="Copier en JSON" onClick={() => void api.workout(w.id).then((x) => copy(JSON.stringify(workoutToDoc(x.name, x.workout), null, 2))).then((ok) => setNote(ok ? `« ${w.name} » copiée en JSON.` : "Copie impossible."))} />
              <IconButton icon="markdown" label="Copier en Markdown" onClick={() => void api.workout(w.id).then((x) => copy(workoutToMarkdown(x.name, x.workout))).then((ok) => setNote(ok ? `« ${w.name} » copiée en Markdown.` : "Copie impossible."))} />
              <IconButton icon="trash" kind="danger" label="Supprimer" onClick={() => void confirmDialog(`Supprimer « ${w.name} » ?`, { okLabel: "Supprimer", danger: true }).then((yes) => yes && api.remove(w.id).then(load))} />
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Loads really used, per completed set. Typed on the site; the watch never asks for them. */
function LoadsEditor({ item, onSaved }: { item: HistoryItem; onSaved: () => void }) {
  const key = (s: { exerciseIndex: number; setIndex: number }) => `${s.exerciseIndex}.${s.setIndex}`;
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(item.completedSets.map((s) => [key(s), s.loadKg === undefined ? "" : String(s.loadKg)])));
  const [saved, setSaved] = useState(false);
  const save = () => {
    const sets = item.completedSets.map((s) => {
      const n = Number(vals[key(s)]?.replace(",", "."));
      return { exerciseIndex: s.exerciseIndex, setIndex: s.setIndex, loadKg: vals[key(s)] === "" || !Number.isFinite(n) ? null : Math.min(1000, Math.max(0, n)) };
    });
    void api.setLoads(item.id, sets).then(() => { setSaved(true); onSaved(); });
  };
  return (
    <div className="loads">
      <table>
        <thead><tr><th>Exercice</th><th>Série</th><th>Reps</th><th>Charge (kg)</th></tr></thead>
        <tbody>
          {item.completedSets.map((s) => (
            <tr key={key(s)}>
              <td>{item.exercises[s.exerciseIndex]}</td>
              <td>{s.setIndex + 1}</td>
              <td>{s.reps}</td>
              <td><input type="number" inputMode="decimal" min={0} max={1000} step={0.5} value={vals[key(s)] ?? ""} onChange={(e) => { setSaved(false); setVals({ ...vals, [key(s)]: e.target.value }); }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={save}>Enregistrer les charges</button>
      {saved && <span className="hint"> Enregistré.</span>}
    </div>
  );
}

function History() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<HrDetail | null>(null);
  const [loadsFor, setLoadsFor] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pick = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
  const toggle = (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setDetail(null);
    void api.heartRate(id).then(setDetail).catch(() => setOpen(null));
  };
  const load = useCallback(() => void api.history().then(setItems), []);
  useEffect(load, [load]);
  if (!items) return null;
  if (items.length === 0) return <p className="empty">Aucune séance terminée pour l'instant.</p>;
  const chosen = items.filter((h) => picked.has(h.id));
  const removeChosen = () =>
    void confirmDialog(`Supprimer ${chosen.length} séance${chosen.length > 1 ? "s" : ""} de l'historique ?`, { okLabel: "Supprimer", danger: true }).then((yes) => {
      if (!yes) return;
      void Promise.allSettled(chosen.map((h) => api.deleteSession(h.id))).then(() => { setPicked(new Set()); load(); });
    });
  return (
    <>
    <div className="row">
      <label><input type="checkbox" checked={chosen.length === items.length} onChange={() => setPicked(chosen.length === items.length ? new Set() : new Set(items.map((h) => h.id)))} /> Tout sélectionner</label>
      {chosen.length > 0 && <button className="ghost danger" onClick={removeChosen}>Supprimer la sélection ({chosen.length})</button>}
    </div>
    <ul className="cards">
      {items.map((h) => (
        <li key={h.id}>
          <label className="pick"><input type="checkbox" checked={picked.has(h.id)} onChange={() => pick(h.id)} aria-label={`Sélectionner ${h.workoutName}`} /> <strong>{h.workoutName}</strong></label>
          <span>
            {h.endedAt ? new Date(h.endedAt).toLocaleString("fr-FR") : ""} · {h.endedAt ? `durée ${fmtDuration(Math.round((h.endedAt - h.startedAt) / 1000))} · ` : ""}{h.completedSets.length} {h.completedSets.length > 1 ? "séries" : "série"} · {h.completedSets.reduce((n, s) => n + s.reps, 0)} reps
            {h.heartRateAvg ? ` · ♥ moy. ${h.heartRateAvg}, max ${h.heartRateMax}` : ""}
          </span>
          {h.heartRateAvg ? <IconButton icon="pulse" label={open === h.id ? "Masquer la courbe" : "Courbe"} onClick={() => toggle(h.id)} /> : null}
          <IconButton
            icon="trash"
            kind="danger"
            label="Supprimer"
            onClick={() =>
              void confirmDialog(`Supprimer « ${h.workoutName} » de l'historique ?`, { okLabel: "Supprimer", danger: true }).then((yes) => {
                if (yes) void api.deleteSession(h.id).then(load);
              })
            }
          />
          <IconButton icon="weight" label={loadsFor === h.id ? "Masquer les poids" : "Poids"} onClick={() => setLoadsFor(loadsFor === h.id ? null : h.id)} />
          {loadsFor === h.id && <LoadsEditor item={h} onSaved={load} />}
          {open === h.id && (detail?.id === h.id ? <HeartRateChart d={detail} /> : <p className="hint">Chargement…</p>)}
        </li>
      ))}
    </ul>
    </>
  );
}

function Settings({ me, onMe, onDeleted }: { me: Me; onMe: (m: Me) => void; onDeleted: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [nick, setNick] = useState(me.nickname ?? "");
  const [saved, setSaved] = useState(false);
  const save = () => void api.setNickname(nick.trim() || null).then((m) => { onMe(m); setNick(m.nickname ?? ""); setSaved(true); });
  return (
    <>
      <h2>Réglages</h2>
      <label className="sens">
        Surnom
        <span className="who">
          <Avatar picture={me.picture} label={me.nickname ?? me.name ?? me.email} />
          <input value={nick} maxLength={40} placeholder={me.name ?? me.email} onChange={(e) => { setNick(e.target.value); setSaved(false); }} onKeyDown={(e) => e.key === "Enter" && save()} />
          <button disabled={nick.trim() === (me.nickname ?? "")} onClick={save}>Enregistrer</button>
        </span>
        <small>Affiché dans le menu à la place de ton nom Google. Vide : ton nom Google.{saved && " Enregistré."}</small>
      </label>
      {me.role === "admin" && <DetectionDebug />}
      <h3>Supprimer mon compte</h3>
      <p className="hint">Efface définitivement tes séances, ton historique, tes maisons, tes montres et ton accès. Pour revenir, il faudra être réinvité.</p>
      {error && <p className="error">{error}</p>}
      <button className="ghost danger" onClick={() => void confirmDialog("Supprimer définitivement ton compte et toutes tes données ?", { okLabel: "Supprimer mon compte", danger: true }).then((yes) => {
        if (yes) api.deleteAccount().then(onDeleted).catch((e: unknown) => setError(e instanceof ApiError && e.code === "last_admin" ? "Tu es le dernier administrateur actif : nomme-en un autre d'abord." : "Suppression impossible."));
      })}>Supprimer mon compte</button>
    </>
  );
}

/** Admins only: record what the watch's accelerometer reads during each set, to tune the rep detection. */
function DetectionDebug() {
  const [on, setOn] = useState(false);
  const [sets, setSets] = useState<DebugSet[]>([]);
  const load = useCallback(() => void api.debugSets().then(setSets), []);
  useEffect(load, [load]);
  useEffect(() => void api.settings().then((r) => setOn(r.detectDebug)), []);
  return (
    <>
      <h3>Débogage de la détection</h3>
      <label className="pick">
        <input type="checkbox" checked={on} onChange={(e) => { const v = e.target.checked; setOn(v); void api.saveSettings({ detectDebug: v }).catch(() => setOn(!v)); }} />
        Enregistrer les mesures de la montre
      </label>
      <p className="hint">La montre envoie les mesures de son accéléromètre pendant chaque série : sa batterie baisse beaucoup plus vite. Valide le nombre de reps à la fin de chaque série, sur la montre, pour garder l'erreur de détection.</p>
      <div className="row">
        <strong>{sets.length} série{sets.length > 1 ? "s" : ""} enregistrée{sets.length > 1 ? "s" : ""}</strong>
        <button className="ghost small" onClick={load}>Actualiser</button>
      </div>
      {sets.length > 0 && (
        <>
          <ul className="cards">
            {[...sets].reverse().map((x) => {
              const real = x.confirmed ?? x.recorded;
              return (
                <li key={x.key}>
                  <span><strong>{x.exerciseName ?? "Séance supprimée"}</strong>, série {x.setNumber}<br /><small>{new Date(x.receivedAt).toLocaleString("fr-FR")}{x.complete ? "" : " · incomplet"}</small></span>
                  <span>détecté {x.detected}{real === null ? "" : ` · validé ${real} · écart ${x.detected - real > 0 ? "+" : ""}${x.detected - real}`}</span>
                </li>
              );
            })}
          </ul>
          <div className="row">
            <a className="button" href="/api/debug/detection/export" download>Télécharger (JSON)</a>
            <button className="ghost danger" onClick={() => void confirmDialog("Effacer toutes les mesures enregistrées ?", { okLabel: "Effacer", danger: true }).then((yes) => yes && api.clearDebug().then(load))}>Effacer</button>
          </div>
        </>
      )}
    </>
  );
}

function Devices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [code, setCode] = useState<{ code: string; expiresInSec: number } | null>(null);
  const load = useCallback(() => void api.devices().then(setDevices), []);
  useEffect(load, [load]);
  const [sens, setSens] = useState(5);
  const [gap, setGap] = useState(12);
  const [peaks, setPeaks] = useState(2);
  useEffect(() => void api.settings().then((r) => { setSens(r.repSensitivity); setGap(r.repGap); setPeaks(r.repPeaks); }), []);
  return (
    <>
      <div className="row"><h2>Appareils</h2><button onClick={() => void api.pairingCode().then(setCode)}>Appairer une montre</button></div>
      {code && <p className="pair">Code : <strong>{code.code}</strong> (valable {code.expiresInSec / 60} min, usage unique). Saisis-le sur la montre ou dans le simulateur.</p>}
      <label className="sens">
        Sensibilité du comptage des répétitions : {sens}/9
        <input type="range" min={1} max={9} value={sens} onChange={(e) => setSens(Number(e.target.value))} onPointerUp={() => void api.saveSettings({ repSensitivity: sens })} onKeyUp={() => void api.saveSettings({ repSensitivity: sens })} />
        <small>Plus haut = détecte les mouvements plus doux (risque de reps en trop). Plus bas = ignore les petits mouvements. La montre le lit à chaque séance ; tu corriges toujours le total à la fin de chaque série.</small>
      </label>
      <label className="sens">
        Délai minimum entre deux répétitions : {(gap / 10).toFixed(1)} s
        <input type="range" min={3} max={30} value={gap} onChange={(e) => setGap(Number(e.target.value))} onPointerUp={() => void api.saveSettings({ repGap: gap })} onKeyUp={() => void api.saveSettings({ repGap: gap })} />
        <small>Plus court = compte des répétitions rapides (risque de doubles comptages). Plus long = ignore les mouvements parasites entre deux répétitions.</small>
      </label>
      <label className="sens">
        Mouvements comptés pour une répétition
        <select value={peaks} onChange={(e) => { const v = Number(e.target.value); setPeaks(v); void api.saveSettings({ repPeaks: v }); }}>
          <option value={2}>2 : l'aller et le retour se voient (la montre compte un sur deux)</option>
          <option value={1}>1 : un seul mouvement par répétition</option>
        </select>
        <small>Si la montre compte deux fois chaque répétition, garde 2.</small>
      </label>
      <ul className="cards">
        {devices.map((d) => (
          <li key={d.id}>
            <strong>{d.name}</strong>
            <span className="row">
              {d.revoked ? "révoqué" : d.lastSeenAt ? `vu ${new Date(d.lastSeenAt).toLocaleString("fr-FR")}` : "jamais vu"}
              {!d.revoked && <button className="ghost danger" onClick={() => void api.revoke(d.id).then(load)}>Révoquer</button>}
              {d.revoked && (
                <IconButton
            icon="trash"
            kind="danger"
            label="Supprimer"
                  onClick={() =>
                    void confirmDialog(`Supprimer « ${d.name} » de la liste ?`, { okLabel: "Supprimer", danger: true }).then((yes) => {
                      if (yes) void api.forgetDevice(d.id).then(load);
                    })
            }
          />
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
