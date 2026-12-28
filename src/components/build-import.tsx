import Image from "next/image";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";

export function linkIssue(input: string) {
  const raw = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw);
    if (!["pobb.in", "www.pobb.in"].includes(url.hostname) || !/^https?:$/.test(url.protocol)) {
      return "Unsupported link. Paste a pobb.in link or copy the export code from Path of Building.";
    }
    const id = url.pathname.split("/").filter(Boolean)[0];
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return "This link needs a build ID. Copy the full pobb.in link.";
  } catch {
    return "This link is incomplete. Copy the full pobb.in link or paste an export code.";
  }
  return "";
}

export function BuildImport({ code, capture, edit, submit, busy, error, market, source, replacing }: {
  code: string; capture: (node: HTMLTextAreaElement | null) => void; edit: (value: string) => void;
  submit: () => void; busy: boolean; error: string; market: ReactNode; source: string; replacing: boolean;
}) {
  const problem = linkIssue(code) || error;
  const ring = <Image src="/workshop-ring.svg" alt="" width={400} height={400} unoptimized priority />;
  return <section className="hero" data-wl-motion="reveal">
    <div className="form">
      <div className="cap">Path of Exile 1　 /　 Build workshop</div>
      <h1 id="import" tabIndex={-1}>Test an upgrade<br/><em>before you trade.</em></h1>
      <p>Compare real trade items against your build, one swap at a time, with Path of Building.</p>
      {replacing && <p className="notice">A successful import replaces your gear, shortlist, results and custom weights. Return to Gear &amp; items to keep your current build.</p>}
      <label htmlFor="pob">Path of Building code or pobb.in link</label>
      <Textarea id="pob" ref={capture} defaultValue={code} disabled={busy} spellCheck={false}
        placeholder="Paste code or pobb.in link" aria-invalid={!!problem}
        aria-describedby={problem ? "pob-help pob-error" : "pob-help"}
        onChange={event => edit(event.target.value)} />
      <small id="pob-help">Full export code (eNrt…) or https://pobb.in/demo-only</small>
      {problem && <div role="alert" className="notice" id="pob-error">
        <strong>Import failed</strong><br/>{problem}
      </div>}
      <div className="actions">
        <div className="line"><label htmlFor="league-select">League</label>{market}</div>
        <button className="primary" data-wl-motion="lift" onClick={submit} disabled={busy || !code.trim() || !!linkIssue(code)}>
          {busy ? "Reading your build…" : "Import my build"} <ArrowRight size={18}/>
        </button>
      </div>
      <small>{source}</small>
      <details className="rule">
        <summary>How to export a build</summary>
        <p>In Path of Building Community for PoE 1, open your build and choose <b>Import/Export Build</b>. Select <b>Generate</b>, then <b>Copy</b>. Paste the full code above.</p>
        <p>For a public link, choose <b>pobb.in</b>, select <b>Share</b> and copy the generated link. Use the code if you prefer to avoid publishing a link.</p>
      </details>
    </div>
    <div className="narrow">{ring}</div>
    <div className="art">{ring}<div className="cap">Amethyst ring　 /　 Single swap</div>
      <h2>What changes if I equip this?</h2>
      <p>Compare damage, effective hit pool and the largest physical hit you can survive.</p>
    </div>
  </section>;
}
