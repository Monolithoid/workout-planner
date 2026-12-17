import { useState } from "react";

/** Google picture, or the initial when there is none (or it fails to load). */
export function Avatar({ picture, label }: { picture: string | null; label: string }) {
  const [broken, setBroken] = useState(false);
  if (picture && !broken) return <img className="avatar" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return <span className="avatar" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>;
}
