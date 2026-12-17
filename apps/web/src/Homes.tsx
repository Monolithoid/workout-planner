import { useCallback, useEffect, useState } from "react";
import { equipmentCategories, equipmentToDoc, feasibleSideLoads, type Equipment, type EquipmentCategory } from "@workout/shared";
import { ApiError, api, type Home, type HomeSummary } from "./api";
import { promptDialog, confirmDialog } from "./Dialog";
import { copy } from "./Import";
import { IconButton } from "./Icons";

export const CATEGORY_LABEL: Record<EquipmentCategory, string> = {
  bench_support: "Bancs et supports",
  free_weights: "Charges libres",
  resistance: "Résistance et tirage",
  cardio: "Cardio",
  conditioning: "Conditionnement",
  mobility: "Yoga et mobilité",
  other: "Autre",
};

const kg = (n: number) => `${String(Math.round(n * 1000) / 1000).replace(".", ",")} kg`;

export function Homes() {
  const [list, setList] = useState<HomeSummary[] | null>(null);
  const [open, setOpen] = useState<Home | null>(null);
  const load = useCallback(() => void api.homes().then(setList), []);
  useEffect(load, [load]);

  if (open) return <HomeEditor home={open} onDone={() => { setOpen(null); load(); }} />;
  const create = () =>
    void promptDialog("Nom de la maison", "Chez moi", "Créer").then((name) => {
      if (name) void api.createHome({ name, equipment: { plates: [], items: [] } }).then(setOpen);
    });
  return (
    <>
      <div className="row"><h2>Maisons et matériel</h2><button onClick={create}>+ Nouvelle maison</button></div>
      <p className="hint">Le matériel appartient à une maison. Tu as la tienne et celles que d'autres partagent avec toi ; les membres peuvent modifier le matériel.</p>
      {list?.length === 0 && <p className="empty">Aucune maison pour l'instant.</p>}
      <ul className="cards">
        {list?.map((h) => (
          <li key={h.id}>
            <strong>{h.name}</strong>
            <span className="row">
              <span className="tag">{h.role === "owner" ? "à moi" : "partagée"}</span>
              <IconButton icon="gear" label="Ouvrir" onClick={() => void api.home(h.id).then(setOpen)} />
              {h.role === "owner" && <IconButton icon="trash" kind="danger" label="Supprimer" onClick={() => void confirmDialog(`Supprimer la maison « ${h.name} » ?`, { okLabel: "Supprimer", danger: true }).then((yes) => yes && api.deleteHome(h.id).then(load))} />}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function sideTotals(eq: Equipment): string {
  const totals = feasibleSideLoads(eq.plates).map((s) => Math.round(s * 2 * 1000) / 1000);
  if (totals.length < 2) return "Aucune charge à disques possible.";
  const steps = new Set(totals.slice(1).map((t, i) => Math.round((t - totals[i]!) * 1000) / 1000));
  if (steps.size === 1) return `de ${kg(totals[0]!)} à ${kg(totals.at(-1)!)}, par pas de ${kg([...steps][0]!)} (disques seuls, barre exclue).`;
  return `${totals.map((t) => String(t).replace(".", ",")).join(" · ")} kg (disques seuls, barre exclue).`;
}

function HomeEditor({ home, onDone }: { home: Home; onDone: () => void }) {
  const [name, setName] = useState(home.name);
  const [eq, setEq] = useState<Equipment>(home.equipment);
  const [members, setMembers] = useState(home.members);
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const owner = home.role === "owner";

  const save = async () => {
    setMsg("");
    try {
      await api.updateHome(home.id, { name: name.trim(), equipment: eq });
      onDone();
    } catch {
      setMsg("Enregistrement impossible : vérifie les valeurs.");
    }
  };
  const share = async () => {
    setMsg("");
    try {
      const h = await api.addMember(home.id, email.trim());
      setMembers(h.members);
      setEmail("");
    } catch (e) {
      setMsg(e instanceof ApiError && e.code === "unknown_user" ? "Cette personne n'a pas de compte : l'admin doit d'abord l'inviter." : "Partage impossible.");
    }
  };
  const num = (v: string) => (v === "" ? undefined : Number(v.replace(",", ".")));
  const setItem = (i: number, patch: Partial<Equipment["items"][number]>) =>
    setEq((e) => ({ ...e, items: e.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  return (
    <div className="editor">
      <label>Nom<input value={name} disabled={!owner} onChange={(e) => setName(e.target.value)} /></label>
      {!owner && <p className="hint">Maison de {home.ownerEmail} : tu peux modifier le matériel.</p>}

      <fieldset>
        <legend>Barre et disques</legend>
        <label>Poids de la barre (kg, vide si aucune)
          <input type="number" min={0} step={0.1} value={eq.barKg ?? ""} onChange={(e) => setEq((q) => { const { barKg: _d, ...rest } = q; const v = num(e.target.value); return v === undefined ? rest : { ...rest, barKg: v }; })} />
        </label>
        <table>
          <thead><tr><th>Poids (kg)</th><th>Nombre de disques (au total)</th><th /></tr></thead>
          <tbody>
            {eq.plates.map((p, i) => (
              <tr key={i}>
                <td><input type="number" min={0.25} step={0.25} value={p.kg} onChange={(e) => setEq((q) => ({ ...q, plates: q.plates.map((x, j) => (j === i ? { ...x, kg: Number(e.target.value) } : x)) }))} /></td>
                <td><input type="number" min={1} value={p.count} onChange={(e) => setEq((q) => ({ ...q, plates: q.plates.map((x, j) => (j === i ? { ...x, count: Number(e.target.value) } : x)) }))} /></td>
                <td><button className="ghost" onClick={() => setEq((q) => ({ ...q, plates: q.plates.filter((_, j) => j !== i) }))}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="ghost" onClick={() => setEq((q) => ({ ...q, plates: [...q.plates, { kg: 5, count: 2 }] }))}>+ disque</button>
        <p className="hint">
          Total des disques : {kg(eq.plates.reduce((n, p) => n + p.kg * p.count, 0))}. Charges réalisables : {sideTotals(eq)}
        </p>
      </fieldset>

      <datalist id="rooms">{[...new Set(eq.items.map((x) => x.room).filter(Boolean))].map((r) => <option key={r} value={r} />)}</datalist>
      {equipmentCategories.map((cat) => {
        const rows = eq.items.map((it, i) => ({ it, i })).filter((r) => r.it.category === cat);
        return (
          <fieldset key={cat}>
            <legend>{CATEGORY_LABEL[cat]}</legend>
            {rows.length > 0 && (
              <table>
                <thead><tr><th>Matériel</th><th>Qté</th><th>Poids (kg)</th><th>Pièce</th><th>Limites, détails</th><th /></tr></thead>
                <tbody>
                  {rows.map(({ it, i }) => (
                    <tr key={i}>
                      <td><input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} /></td>
                      <td><input type="number" min={1} value={it.quantity} onChange={(e) => setItem(i, { quantity: Number(e.target.value) })} /></td>
                      <td><input type="number" min={0} step={0.5} value={it.weightKg ?? ""} onChange={(e) => { const v = num(e.target.value); setEq((q) => ({ ...q, items: q.items.map((x, j) => { if (j !== i) return x; const { weightKg: _d, ...rest } = x; return v === undefined ? rest : { ...rest, weightKg: v }; }) })); }} /></td>
                      <td><input list="rooms" value={it.room ?? ""} onChange={(e) => { const v = e.target.value; setEq((q) => ({ ...q, items: q.items.map((x, j) => { if (j !== i) return x; const { room: _d, ...rest } = x; return v === "" ? rest : { ...rest, room: v }; }) })); }} /></td>
                      <td><input value={it.note ?? ""} onChange={(e) => { const v = e.target.value; setEq((q) => ({ ...q, items: q.items.map((x, j) => { if (j !== i) return x; const { note: _d, ...rest } = x; return v === "" ? rest : { ...rest, note: v }; }) })); }} /></td>
                      <td><button className="ghost" onClick={() => setEq((q) => ({ ...q, items: q.items.filter((_, j) => j !== i) }))}>×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button className="ghost" onClick={() => setEq((q) => ({ ...q, items: [...q.items, { name: "", category: cat, quantity: 1 }] }))}>+ ajouter</button>
          </fieldset>
        );
      })}

      <fieldset>
        <legend>Partage</legend>
        <ul className="cards">
          <li><span>{home.ownerEmail}</span><span className="tag">propriétaire</span></li>
          {members.map((m) => (
            <li key={m.userId}>
              <span>{m.email}</span>
              {owner && <button className="ghost danger" onClick={() => void api.removeMember(home.id, m.userId).then(() => setMembers((ms) => ms.filter((x) => x.userId !== m.userId)))}>Retirer</button>}
            </li>
          ))}
        </ul>
        {owner && (
          <div className="row">
            <input type="email" value={email} placeholder="adresse e-mail" onChange={(e) => setEmail(e.target.value)} />
            <button className="ghost" disabled={!email.includes("@")} onClick={share}>Partager</button>
          </div>
        )}
      </fieldset>

      {msg && <p className="error">{msg}</p>}
      <div className="row">
        <button onClick={save} disabled={!name.trim() || eq.items.some((i) => !i.name.trim())}>Enregistrer</button>
        <button className="ghost" onClick={() => void copy(JSON.stringify(equipmentToDoc(eq), null, 2)).then((ok) => setMsg(ok ? "Matériel copié en JSON." : "Copie impossible."))}>Copier le matériel (JSON)</button>
        <button className="ghost" onClick={onDone}>Retour</button>
        {owner && <button className="ghost danger" onClick={() => void confirmDialog(`Supprimer la maison « ${home.name} » ?`, { okLabel: "Supprimer", danger: true }).then((yes) => {
            if (yes) void api.deleteHome(home.id).then(onDone);
          })}>Supprimer la maison</button>}
      </div>
    </div>
  );
}
