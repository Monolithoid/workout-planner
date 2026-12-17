import { useEffect, useState } from "react";

/** In-site replacements for confirm() and prompt(): no browser popups. Mount <DialogHost /> once. */
interface Request {
  message: string;
  okLabel: string;
  danger: boolean;
  input: { value: string } | null;
  resolve: (value: string | boolean | null) => void;
}

let current: Request | null = null;
let listener: ((r: Request | null) => void) | null = null;
const show = (r: Request | null) => {
  current = r;
  listener?.(r);
};

export function confirmDialog(message: string, opts: { okLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => show({ message, okLabel: opts.okLabel ?? "Confirmer", danger: opts.danger ?? false, input: null, resolve: (v) => resolve(v === true) }));
}

/** Resolves to the trimmed text, or null when cancelled or empty (with `allowEmpty`, an empty text gives ""). */
export function promptDialog(message: string, value = "", okLabel = "OK", allowEmpty = false): Promise<string | null> {
  return new Promise((resolve) =>
    show({ message, okLabel, danger: false, input: { value }, resolve: (v) => resolve(typeof v === "string" && (allowEmpty || v.trim()) ? v.trim() : null) }),
  );
}

export function DialogHost() {
  const [req, setReq] = useState<Request | null>(current);
  const [text, setText] = useState("");
  useEffect(() => {
    listener = setReq;
    return () => {
      listener = null;
    };
  }, []);
  useEffect(() => {
    if (req?.input) setText(req.input.value);
  }, [req]);
  if (!req) return null;
  const done = (v: string | boolean | null) => {
    req.resolve(v);
    show(null);
  };
  const accept = () => done(req.input ? text : true);
  return (
    <div className="sheet dialog-wrap" role="dialog" aria-modal="true" aria-label={req.message} onKeyDown={(e) => e.key === "Escape" && done(req.input ? null : false)}>
      <div className="dialog">
        <p>{req.message}</p>
        {req.input && <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && accept()} />}
        <div className="dialog-actions">
          <button className="ghost" onClick={() => done(req.input ? null : false)}>Annuler</button>
          <button autoFocus={!req.input} className={req.danger ? "danger-fill" : ""} onClick={accept}>{req.okLabel}</button>
        </div>
      </div>
    </div>
  );
}
