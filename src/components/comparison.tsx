import Image from "next/image";
import { useRef, useState } from "react";
import { Axe, Circle, Crown, Footprints, Flame, Gem, Hand, HeartPulse, Shield, Shirt, Torus, Zap, ArrowLeft, Pencil, ExternalLink } from "lucide-react";
import type { BuildMetrics, CandidateEvaluation, EquipmentSlot, Item, OptimizationResult, TradeItem } from "@/models";
import { getItemArtworkCandidates } from "@/lib/item-art";
import { formatNumber } from "@/lib/metrics";

export const slotLabels: Record<EquipmentSlot, string> = {
  weapon: "Weapon", offhand: "Offhand", helmet: "Helmet", bodyArmour: "Body Armour",
  gloves: "Gloves", boots: "Boots", amulet: "Amulet", ring1: "Ring 1", ring2: "Ring 2", belt: "Belt",
};
export const icons = { weapon: Axe, offhand: Shield, helmet: Crown, bodyArmour: Shirt, gloves: Hand,
  boots: Footprints, amulet: Gem, ring1: Torus, ring2: Torus, belt: Circle };
export const listingPrice = (item: TradeItem) => item.price.amount > 0
  ? `${item.price.amount} ${item.price.currency}` : "Price unknown";

export function ItemMark({ item, slot }: { item: Item; slot: EquipmentSlot }) {
  const Icon = icons[slot];
  const local = getItemArtworkCandidates(item).find(url => url.startsWith("/items/"));
  const art = local ?? (slot === "ring1" || slot === "ring2" ? "/workshop-ring.svg" : undefined);
  return <span className="mark" aria-hidden="true">{art && !item.id.startsWith("empty-")
    ? <Image unoptimized src={art} alt="" width={54} height={54}/> : <Icon/>}</span>;
}

export function Stats({ metrics: m, dps, source }: { metrics: BuildMetrics; dps: string; source: string }) {
  const fields = [
    [Zap, dps, formatNumber(m.totalDps), source],
    [HeartPulse, "Effective hit pool", formatNumber(m.effectiveHitPool), source],
    [Shield, "Physical max hit", formatNumber(m.physicalMaxHit), source],
    [Flame, "Fire / cold / lightning", `${m.fireResistance} / ${m.coldResistance} / ${m.lightningResistance}%`, `Chaos resistance ${m.chaosResistance}%`],
  ] as const;
  return <div className="metrics">{fields.map(([Icon, label, value, detail]) =>
    <div className="metric" key={label}><small className="line"><Icon size={17}/>{label}</small><b>{value}</b><small>{detail}</small></div>)}</div>;
}

const verdicts = { upgrade: "Upgrade", mixed: "Mixed trade-off", downgrade: "Downgrade", unchanged: "No measurable change" };
const signed = (v: number) => v.toLocaleString("en-US", { signDisplay: "exceptZero", maximumFractionDigits: 3 });
const tone = (v: number) => v > 0 ? "up" : v < 0 ? "down" : "unchanged";
const identity = (entry: CandidateEvaluation | OptimizationResult["recommendations"][number]) => entry.slot + ":" + entry.item.id;

function deltaFor(entry: CandidateEvaluation, baseline: BuildMetrics, key: keyof BuildMetrics) {
  return entry.changes?.[key] ?? entry.metrics[key] - baseline[key];
}

function Change({ before, delta, compact }: { before: number; delta: number; compact?: boolean }) {
  const percent = before ? signed(delta * 100 / before) + "%" : "N/A";
  return <span className={tone(delta)}><b>{compact && !before ? signed(delta) : percent}</b>
    {!compact && <span>{signed(delta)}</span>}</span>;
}

export function Comparison({ result, context, edit, dps, restored }: {
  result: OptimizationResult; context: string; restored: boolean; edit: () => void; dps: string;
}) {
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("rank");
  const [chosen, choose] = useState("");
  const proof = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const baseline = result.baselineMetrics;
  const verified = result.verification === "pob";
  const basis = verified ? "Verified baseline" : "Estimated baseline";
  const stats = <Stats metrics={baseline} dps={dps} source={basis}/>;
  const rows = (result.candidateEvaluations ?? []).map(entry => {
    const rank = result.recommendations.findIndex(pick => identity(pick) === identity(entry)) + 1;
    return { entry, rank, id: identity(entry), price: entry.item.price.amount > 0 ? entry.priceInChaos : Infinity };
  });
  const visible = rows.filter(({ entry }) => filter === "all" || entry.verdict === filter || (filter === "selected" && entry.qualified));
  visible.sort((a, b) => {
    if (sort === "price") return a.price - b.price;
    if (sort === "dps") return b.entry.metrics.totalDps - a.entry.metrics.totalDps;
    if (sort === "ehp") return b.entry.metrics.effectiveHitPool - a.entry.metrics.effectiveHitPool;
    return (a.rank || Infinity) - (b.rank || Infinity);
  });
  const selected = visible.find(row => row.id === chosen) ?? visible[0];
  const active = selected?.entry;
  const columns = [["totalDps", dps], ["effectiveHitPool", "EHP"], ["physicalMaxHit", "Phys. hit"],
    ["elementalMaxHit", "Elem. hit"], ["chaosMaxHit", "Chaos hit"]] as const;
  return <section id="results" tabIndex={-1} data-wl-motion="reveal">
    <div className="title bar"><div><div className="cap">03　 /　 Comparison</div>
      <h1>Individual upgrades</h1><p>{context} · {result.budgetInChaos} chaos budget</p></div>
      <button onClick={edit}><Pencil size={16}/>{restored ? "Import a build" : "Edit shortlist"}</button>
    </div>
    <div className="bar capsule" role="status">
      <b>{verified ? "Verified in PoB" : "Estimate · not verified"} · {result.evaluatedCandidates} checked</b>
      <span>{result.engineVersion} · {dps} · One swap at a time</span>
    </div>
    <div className="desktop">{stats}</div>
    <details className="narrow baseline"><summary>{basis} · {formatNumber(baseline.totalDps)} {dps}</summary>{stats}</details>
    {!rows.length ? <p className="notice">No item evaluations returned. Check your shortlist before comparing again.</p> :
    <div className="compare">
      <section className="panel">
        <div className="pair"><h2>Checked items</h2><span className="tag up">{result.recommendations.length} selected for goal</span></div>
        {!result.recommendations.length && <p>No items qualified for this goal and budget. Check the reasons for each swap.</p>}
        <div className="line">
          <label className="field">Show<select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All</option><option value="selected">Selected</option>
            {Object.entries(verdicts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="field">Sort by<select value={sort} onChange={e => setSort(e.target.value)}>
            <option value="rank">Rank</option><option value="dps">DPS</option><option value="ehp">EHP</option><option value="price">Price</option>
          </select></label>
        </div>
        <small role="status">{visible.length} shown · Rank applies to selected picks only.</small>
        {!visible.length && <button onClick={() => setFilter("all")}>No matches · Show all</button>}
        {visible.map(({ entry: e, rank, id }) => <button className="pick" key={id} aria-pressed={selected.id === id}
          onClick={event => {
            trigger.current = event.currentTarget;
            choose(id);
            if (window.matchMedia("(max-width:990px)").matches) requestAnimationFrame(() => proof.current?.focus());
          }}>
          <ItemMark item={e.item} slot={e.slot}/>
          <span><strong className={rank && rank <= 6 ? "gold" : ""}>{rank ? `#${rank} · ` : ""}{e.item.name}</strong>
            <small>{slotLabels[e.slot]} · {listingPrice(e.item)}</small>
            <span className={`tag ${e.verdict === "upgrade" ? "up" : e.verdict === "downgrade" ? "down" : "gold"}`}>{verdicts[e.verdict]}</span>
            <small>{e.qualified ? "Selected" : "Not selected"}{e.verification !== "pob" && " · Estimate"}</small>
          </span>
          <span className="delta"><Change compact before={baseline.totalDps} delta={deltaFor(e, baseline, "totalDps")}/><small>{dps}</small>
            <Change compact before={baseline.effectiveHitPool} delta={deltaFor(e, baseline, "effectiveHitPool")}/> EHP</span>
        </button>)}
      </section>
      {active && <aside className="panel" ref={proof} tabIndex={-1} aria-labelledby="swap-name" key={selected.id} data-wl-motion="swap">
        <div className="pair"><span className="cap">{slotLabels[active.slot]}　/　{listingPrice(active.item)}</span>
          <span className={active.qualified ? "tag up" : "tag"}>{active.qualified ? "Selected for goal" : "Not selected"}</span></div>
        <div className="proof">
          <button className="link" aria-haspopup="dialog" aria-label={`View all stats for ${active.item.name}`} onClick={() => dialog.current?.showModal()}><ItemMark item={active.item} slot={active.slot}/></button>
          <div><h2 id="swap-name">{active.item.name}</h2><small>{active.item.baseType} · Replaces {active.currentItem.name}</small></div>
        </div>
        <div className="pair"><b>{verdicts[active.verdict]}</b><b>Goal score　{active.score.toFixed(2)}</b></div>
        {active.verdict === "unchanged" && <p>Check the active item set, skill and build configuration before trying another swap.</p>}
        {active.verification !== "pob" && <p className="notice">This swap is an estimate. PoB verification is unavailable.</p>}
        {selected.rank > 0 && <p>{result.recommendations[selected.rank - 1].explanation}</p>}
        {active.rejectionReasons.map(reason => <p key={reason}>{reason}</p>)}
        <table aria-label="Single item comparison"><thead><tr><th>Metric</th><th>Equipped</th><th>Candidate</th><th>Change</th></tr></thead>
          <tbody>{columns.map(([key, label]) => <tr key={key}>
            <th scope="row">{label}</th><td>{formatNumber(baseline[key])}</td><td>{formatNumber(active.metrics[key])}</td>
            <td><Change before={baseline[key]} delta={deltaFor(active, baseline, key)}/></td></tr>)}</tbody>
        </table>
        <small>Effective hit pool (EHP) and maximum hits use the same build settings. N/A means the starting value was zero.</small>
        <details><summary>Item modifiers &amp; calculation basis</summary>
          <pre>{active.item.rawText || active.item.modifiers.map(m => m.label).join("\n")}</pre>
          <p>{context} · {dps} · {active.verification === "pob" ? "PoB" : "Estimate"}. Budget conversion uses 180 chaos per divine.</p>
        </details>
        <dialog ref={dialog} aria-labelledby="item-title" data-wl-motion="overlay">
          <div className="bar"><h2 id="item-title">{active.item.name}</h2><button onClick={() => dialog.current?.close()}>Close</button></div>
          <pre>{active.item.rawText || active.item.modifiers.map(m => m.label).join("\n")}</pre>
          <p>{listingPrice(active.item)}</p>
        </dialog>
        <div className="pair">
          {active.item.tradeUrl && <a className="trade-link" href={active.item.tradeUrl} target="_blank" rel="noopener noreferrer">Open trade <ExternalLink size={16}/></a>}
          <button className="link" onClick={() => (trigger.current?.getAttribute("aria-pressed") === "true" && trigger.current.isConnected ? trigger.current : document.querySelector<HTMLButtonElement>(".pick[aria-pressed=true]"))?.focus()}><ArrowLeft size={16}/>Back to items</button>
        </div>
        <small>Availability and prices may change. Check the listing on trade.</small>
      </aside>}
    </div>}
  </section>;
}
