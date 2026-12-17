import { useCallback, useEffect, useState } from "react";
import { ApiError, api, type AdminUser } from "./api";
import { Avatar } from "./Avatar";

const when = (t: number | null) => (t ? new Date(t).toLocaleString("fr-FR") : "jamais");

/** Guest list: nobody signs in unless they are added here. */
export function Admin({ myEmail }: { myEmail: string }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [msg, setMsg] = useState("");
  const load = useCallback(() => void api.users().then(setUsers), []);
  useEffect(load, [load]);

  const run = (p: Promise<unknown>, fallback: string) =>
    p.then(() => { setMsg(""); load(); }).catch((e) => {
      const code = e instanceof ApiError ? e.code : "";
      setMsg(
        code === "already_invited" ? "Cette adresse est déjà dans la liste."
        : code === "cannot_modify_self" ? "Tu ne peux pas modifier ton propre compte."
        : code === "has_signed_in" ? "Cette personne s'est déjà connectée : désactive-la plutôt."
        : code === "has_data" ? "Cette personne possède une maison : désactive-la plutôt."
        : fallback,
      );
    });

  return (
    <>
      <h2>Personnes invitées</h2>
      <p className="hint">Seules les personnes de cette liste peuvent se connecter avec Google. Désactiver coupe tout de suite leurs sessions et leur montre.</p>
      <div className="row">
        <input type="email" value={email} placeholder="adresse Google de la personne" onChange={(e) => setEmail(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value as "user" | "admin")}>
          <option value="user">utilisateur</option>
          <option value="admin">administrateur</option>
        </select>
        <button disabled={!email.includes("@")} onClick={() => run(api.invite(email.trim(), role).then(() => setEmail("")), "Invitation impossible.")}>Inviter</button>
      </div>
      {msg && <p className="error">{msg}</p>}
      <ul className="cards">
        {users?.map((u) => (
          <li key={u.id} className={u.active ? "" : "off"}>
            <span>
              <span className="who"><Avatar picture={u.picture} label={u.nickname ?? u.name ?? u.email} /><strong>{u.email}</strong></span>
              <br />
              <small className="hint">{[u.nickname, u.name].filter(Boolean).join(" · ")}{u.nickname || u.name ? " · " : ""}dernière connexion : {when(u.lastLoginAt)}</small>
            </span>
            <span className="row">
              <span className="tag">{u.role === "admin" ? "admin" : "utilisateur"}</span>
              {!u.active && <span className="tag off">désactivé</span>}
              {u.email === myEmail ? (
                <span className="tag">toi</span>
              ) : (
                <>
                  <button className="ghost" onClick={() => run(api.patchUser(u.id, { role: u.role === "admin" ? "user" : "admin" }), "Changement impossible.")}>
                    {u.role === "admin" ? "Rendre utilisateur" : "Rendre admin"}
                  </button>
                  <button className="ghost" onClick={() => run(api.patchUser(u.id, { active: !u.active }), "Changement impossible.")}>{u.active ? "Désactiver" : "Réactiver"}</button>
                  {u.lastLoginAt === null && <button className="ghost danger" onClick={() => run(api.removeUser(u.id), "Suppression impossible.")}>Retirer</button>}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
