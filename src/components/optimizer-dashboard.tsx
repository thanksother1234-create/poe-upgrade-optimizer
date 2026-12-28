"use client";

import { Label } from "@/components/ui/label";
import { BuildImport, linkIssue } from "./build-import";
import { Comparison, ItemMark, Stats, icons, listingPrice, slotLabels } from "./comparison";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Calculator, Check, ClipboardPaste, Copy, ExternalLink, Loader2, Plus, RotateCcw,
  Search, Shield, SlidersHorizontal, Trash2,
} from "lucide-react";
import { Build, CurrencyAmount, DpsMetric, EQUIPMENT_SLOTS, EquipmentSlot, LeagueResponse, OptimizationGoal, OptimizationResult, PoeLeague, TradeItem } from "@/models";
import { MvpPobCalculationService } from "@/services/pob/pob-calculation-service";
import { isPermanentLeague } from "@/services/league/league-service";
import { formatNumber } from "@/lib/metrics";
import { isManualCandidateCompatible, parseCopiedTradeItem } from "@/services/trade/manual-trade-market-service";
import { createEncodedTradeSearchUrl } from "@/services/trade/trade-search-service";
import { applyPobCalculatedWeights, createWeightedTradeSearch, customizeWeightedTradeSearch, type WeightedTradeOption, type WeightedTradeSearchCustomization, type WeightedTradeSearchDraft } from "@/services/trade/weighted-search-service";
import { currentItemStatValue, getManualTradeAffixes, getManualWeightedStats, WEIGHT_PRESETS, type WeightPreset } from "@/services/trade/weighted-stat-catalog";
import { type PobCalculatedWeightResult } from "@/services/pob/pob-weight-calculation-service";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EquippedInventory } from "@/components/equipped-inventory";
import { PortfolioNavigation } from "@/components/portfolio-navigation";

const pobService = new MvpPobCalculationService();
const fixedTradeClassLabels: Partial<Record<EquipmentSlot, string>> = { helmet: "Helmets", bodyArmour: "Body Armours", gloves: "Gloves", boots: "Boots", amulet: "Amulets", ring1: "Rings", ring2: "Rings", belt: "Belts" };
const tradeCategoryLabels: Record<string, string> = {
  "weapon.wand": "Wands", "weapon.bow": "Bows", "weapon.claw": "Claws", "weapon.dagger": "Daggers",
  "weapon.runedagger": "Rune Daggers", "weapon.oneaxe": "One Hand Axes", "weapon.onemace": "One Hand Maces",
  "weapon.onesword": "One Hand Swords", "weapon.rapier": "Thrusting One Hand Swords", "weapon.sceptre": "Sceptres",
  "weapon.staff": "Staves", "weapon.warstaff": "Warstaves", "weapon.twoaxe": "Two Hand Axes",
  "weapon.twomace": "Two Hand Maces", "weapon.twosword": "Two Hand Swords", "weapon.rod": "Fishing Rods",
  "armour.shield": "Shields", "accessory.quiver": "Quivers", "armour.helmet": "Helmets", "armour.chest": "Body Armours",
  "armour.gloves": "Gloves", "armour.boots": "Boots", "accessory.amulet": "Amulets", "accessory.ring": "Rings",
  "accessory.belt": "Belts",
};
const defaultSlots: EquipmentSlot[] = ["weapon", "boots", "amulet", "ring1", "ring2"];
const fallbackLeague: PoeLeague = { id: "Standard", name: "Standard", realm: "pc", startAt: "2013-01-23T21:00:00Z", endAt: null };
const dpsMetricLabels: Record<DpsMetric, string> = {
  FullDPS: "Full DPS",
  CombinedDPS: "Combined DPS",
  MinionCombinedDPS: "Minion combined DPS",
  TotalDPS: "Total DPS",
};
const dpsMetricLabel = (metric: DpsMetric | undefined) => dpsMetricLabels[metric ?? "CombinedDPS"];

function scrollToSection(id: string) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.focus({ preventScroll: true });
  document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth" });
}

interface ManualCandidate {
  id: string;
  slot: EquipmentSlot;
  rawText: string;
  price: CurrencyAmount;
  item: TradeItem;
}

interface OptimizationJobStatus {
  jobId: string;
  state: "queued" | "running" | "completed" | "failed" | "cancelled";
  position: number;
  queued: number;
  active: number;
  league: string;
  pollAfterMs: number;
  createdAt?: string;
  startedAt?: string;
  completedAt?: string;
  result?: OptimizationResult;
  error?: string;
}

interface QueueDisplayStatus {
  state: "connecting" | "queued" | "running";
  position: number;
  queued: number;
  active: number;
  startedAt?: string;
}

interface QueueStatusUpdate {
  state: "queued" | "running";
  position?: number;
  queued?: number;
  active?: number;
  startedAt?: string;
}

const queueClientKey = "poe-optimizer-queue-client";
const activeJobKey = "poe-optimizer-active-job";

function queueClientId() {
  const existing = window.localStorage.getItem(queueClientKey);
  if (existing) return existing;
  const created = crypto.randomUUID();
  window.localStorage.setItem(queueClientKey, created);
  return created;
}

function waitForNextPoll(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Polling was cancelled.", "AbortError"));
      return;
    }
    const abort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Polling was cancelled.", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

class QueueUnavailableError extends Error {}

async function pollOptimizationJob(
  jobId: string,
  clientId: string,
  onStatus: (status: OptimizationJobStatus) => void,
  signal: AbortSignal,
) {
  let retriedUnavailable = false;
  while (!signal.aborted) {
    const response = await fetch(`/api/optimize/jobs/${encodeURIComponent(jobId)}`, {
      headers: { "x-poe-client-id": clientId },
      cache: "no-store",
      signal,
    });
    signal.throwIfAborted();
    // Retry only the status read, never the comparison submission.
    if (response.status === 503) {
      if (retriedUnavailable) throw new QueueUnavailableError("The optimization queue is temporarily unavailable. Please try again later.");
      retriedUnavailable = true;
      await waitForNextPoll(2_000, signal);
      continue;
    }
    const status = await response.json() as OptimizationJobStatus & { error?: string };
    if (!response.ok) throw new Error(status.error ?? "The saved comparison could not be loaded.");
    signal.throwIfAborted();
    if (status.jobId !== jobId) throw new Error("The comparison status did not match the requested job.");
    onStatus(status);
    if (status.state === "completed") {
      if (!status.result) throw new Error("The comparison completed without returning ranked results.");
      return status;
    }
    if (status.state === "failed" || status.state === "cancelled") throw new Error(status.error ?? `The comparison ${status.state}.`);
    await waitForNextPoll(status.pollAfterMs || 3_000, signal);
  }
  throw new DOMException("Polling was cancelled.", "AbortError");
}

async function copyText(value: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall back to a temporary selection for browsers that deny Clipboard API access.
    }
  }

  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.select();
  textArea.setSelectionRange(0, textArea.value.length);
  const copied = document.execCommand("copy");
  document.body.removeChild(textArea);
  if (!copied) throw new Error("Clipboard access was denied.");
}

function LeagueSelect({ leagues, value, currentLeague, loading, onChange }: { leagues: PoeLeague[]; value: string; currentLeague: string; loading: boolean; onChange: (value: string) => void }) {
  const challenge = leagues.filter((league) => !isPermanentLeague(league));
  const permanent = leagues.filter(isPermanentLeague);
  if (loading) return <Skeleton className="h-9 w-full" />;
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger id="league-select" className="h-10 w-full bg-background/60"><SelectValue placeholder="Select league" /></SelectTrigger>
    <SelectContent position="popper" className="max-h-80">
      {challenge.length > 0 && <SelectGroup><SelectLabel>{currentLeague ? "Current challenge leagues" : "Saved challenge leagues"}</SelectLabel>{challenge.map((league) => <SelectItem key={league.id} value={league.id}>{league.name}{league.id === currentLeague ? " (Current)" : ""}</SelectItem>)}</SelectGroup>}
      {challenge.length > 0 && permanent.length > 0 && <SelectSeparator />}
      <SelectGroup><SelectLabel>Permanent leagues</SelectLabel>{permanent.map((league) => <SelectItem key={league.id} value={league.id}>{league.name}</SelectItem>)}</SelectGroup>
    </SelectContent>
  </Select>;
}

function WeightedSearchEditor({
  slot,
  draft,
  itemClass,
  league,
  copied,
  availableOptions,
  onWeightChange,
  onToggle,
  onAdd,
  onReset,
  onCopy,
  onDone,
}: {
  slot: EquipmentSlot;
  draft: WeightedTradeSearchDraft;
  itemClass: string;
  league: string;
  copied: boolean;
  availableOptions: WeightedTradeOption[];
  onWeightChange: (id: string, weight: number) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onAdd: (option: WeightedTradeOption, weight: number) => void;
  onReset: () => void;
  onCopy: () => void;
  onDone: () => void;
}) {
  const [statSearch, setStatSearch] = useState("");
  const [statSearchOpen, setStatSearchOpen] = useState(false);
  const [highlightedStat, setHighlightedStat] = useState(0);
  const [addedWeight, setAddedWeight] = useState(1);
  const tradeUrl = createEncodedTradeSearchUrl(league, draft.request);
  const minimumScore = draft.request.query.stats[0].value.min;
  const activeOptions = draft.options.filter((option) => option.weight !== 0).length;
  const normalizedStatSearch = statSearch.trim().toLocaleLowerCase();
  const filteredStatOptions = availableOptions
    .filter((option) => !normalizedStatSearch || `${option.label} ${option.reason}`.toLocaleLowerCase().includes(normalizedStatSearch))
    .slice(0, 8);
  const selectedOption = availableOptions.find((option) => option.label.toLocaleLowerCase() === normalizedStatSearch);
  const chooseStat = (option: WeightedTradeOption) => {
    setStatSearch(option.label);
    setStatSearchOpen(false);
    setHighlightedStat(0);
  };

  return <Card className="weights gap-0 overflow-hidden border-primary/25 bg-background/55 py-0 shadow-inner sm:col-span-2">
    <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border/70 px-5 py-4">
      <div className="min-w-0"><CardDescription className="text-xs font-medium text-primary">{slotLabels[slot]} weighted sum</CardDescription><CardTitle className="mt-1 font-heading text-xl">Tune the stat multipliers</CardTitle><p className="mt-1 text-xs leading-5 text-muted-foreground">These suggestions come from your build and selected goal. Set a stat to 0 to leave it out, or use a negative value to penalize it.</p><p className="mt-2 truncate text-xs"><span className="text-muted-foreground">Item class:</span> {itemClass}</p></div>
      <Badge variant="secondary" className="shrink-0">{activeOptions} active</Badge>
    </CardHeader>
    <CardContent className="space-y-4 p-5">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/55 p-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-sm font-medium">Current-item score threshold</p><p className="mt-1 text-xs text-muted-foreground">Calculated from the equipped item and active weights. This updates when the multipliers change.</p></div>
        <Input disabled readOnly value={minimumScore} aria-label="Calculated minimum weighted score" className="h-10 w-full bg-background/70 font-mono disabled:cursor-default disabled:opacity-80 sm:w-32" />
      </div>
      <div className="space-y-3 rounded-xl border border-dashed border-primary/30 bg-primary/[0.04] p-4">
        <div><p className="text-sm font-medium">Add another trade stat</p><p className="mt-1 text-xs text-muted-foreground">Only stats compatible with this item class are available.</p></div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              role="combobox"
              aria-label="Search trade stats"
              aria-autocomplete="list"
              aria-expanded={statSearchOpen}
              aria-activedescendant={statSearchOpen && filteredStatOptions[highlightedStat] ? `stat-${slot}-${highlightedStat}` : undefined}
              aria-controls={statSearchOpen ? `stat-options-${slot}` : undefined}
              value={statSearch}
              placeholder="Search trade stats..."
              autoComplete="off"
              className="h-10 bg-background/70 pl-9"
              onFocus={() => setStatSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setStatSearchOpen(false), 100)}
              onChange={(event) => { setStatSearch(event.target.value); setStatSearchOpen(true); setHighlightedStat(0); }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") { event.preventDefault(); setStatSearchOpen(true); setHighlightedStat((current) => Math.min(current + 1, filteredStatOptions.length - 1)); }
                if (event.key === "ArrowUp") { event.preventDefault(); setHighlightedStat((current) => Math.max(current - 1, 0)); }
                if (event.key === "Escape") setStatSearchOpen(false);
                if (event.key === "Enter" && statSearchOpen && filteredStatOptions[highlightedStat]) { event.preventDefault(); chooseStat(filteredStatOptions[highlightedStat]); }
              }}
            />
            {statSearchOpen && <div id={`stat-options-${slot}`} role="listbox" aria-label="Matching trade stats" className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl">
              {filteredStatOptions.length ? filteredStatOptions.map((option, index) => <button
                key={option.id}
                type="button"
                role="option" id={`stat-${slot}-${index}`}
                aria-selected={selectedOption?.id === option.id}
                className={cn("block w-full rounded-md px-3 py-2 text-left", index === highlightedStat ? "bg-accent text-accent-foreground" : "hover:bg-accent/60")}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setHighlightedStat(index)}
                onClick={() => chooseStat(option)}
              ><span className="block text-xs font-medium">{option.label}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{option.reason}</span></button>) : <p className="px-3 py-4 text-center text-xs text-muted-foreground">No compatible stats match “{statSearch}”.</p>}
            </div>}
          </div>
          <Input type="number" step="0.01" value={addedWeight} onChange={(event) => setAddedWeight(Number(event.target.value) || 0)} aria-label="New stat weight" className="h-10 bg-background/70 text-right font-mono" />
          <Button variant="outline" disabled={!selectedOption} onClick={() => { if (!selectedOption) return; onAdd(selectedOption, addedWeight); setStatSearch(""); }}><Plus />Add stat</Button>
        </div>
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/35">
        {draft.options.map((option) => <div key={option.id} className="weight-row grid grid-cols-[auto_minmax(0,1fr)_6.5rem] items-center gap-3 p-3 sm:gap-4 sm:px-4">
          <Checkbox checked={option.weight !== 0} onCheckedChange={(checked) => onToggle(option.id, checked === true)} aria-label={`${option.weight !== 0 ? "Disable" : "Enable"} ${option.label}`} />
          <div className="min-w-0"><p className={cn("text-sm font-medium", option.weight === 0 && "text-muted-foreground line-through")}>{option.label}</p><p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{option.reason}</p></div>
          <div className="relative"><span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">×</span><Input type="number" step="0.01" value={option.weight} onChange={(event) => onWeightChange(option.id, Number(event.target.value) || 0)} aria-label={`Weight for ${option.label}`} className="h-9 bg-background/70 pl-6 text-right font-mono" /></div>
        </div>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" className="min-w-0" onClick={onReset}><RotateCcw />Reset</Button>
        <Button variant="outline" className="min-w-0" onClick={onCopy}>{copied ? <Check /> : <Copy />}{copied ? "Link copied" : "Copy link"}</Button>
        <Button variant="outline" className="min-w-0" onClick={onDone}>Done</Button>
        <Button className="min-w-0" asChild><a href={tradeUrl} target="_blank" rel="noopener noreferrer">Open search<ExternalLink /></a></Button>
      </div>
    </CardContent>
  </Card>;
}

export default function OptimizerDashboard() {
  const [screen, setScreen] = useState<"import" | "items" | "results">("import");
  const [trade, setTrade] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [runContext, setRunContext] = useState("");
  const [restoredLeague, setRestoredLeague] = useState("");
  const inventory = useRef<HTMLDialogElement>(null);
  const [pobCode, setPobCode] = useState("");
  // The server-rendered field accepts pastes before React attaches its change handler.
  const captureInitialExport = useCallback((field: HTMLTextAreaElement | null) => {
    if (field?.value) setPobCode(field.value);
  }, []);
  const [build, setBuild] = useState<Build | null>(null);
  const [budget, setBudget] = useState(5);
  const [currency, setCurrency] = useState<"chaos" | "divine">("divine");
  const [goal, setGoal] = useState<OptimizationGoal>("balanced");
  const [slots, setSlots] = useState<EquipmentSlot[]>(defaultSlots);
  const [result, setResult] = useState<OptimizationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [queueStatus, setQueueStatus] = useState<QueueDisplayStatus>({ state: "connecting", position: 0, queued: 0, active: 0 });
  const [processingClock, setProcessingClock] = useState(() => Date.now());
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [optimizationError, setOptimizationError] = useState("");
  const [leagues, setLeagues] = useState<PoeLeague[]>([fallbackLeague]);
  const [league, setLeague] = useState("Standard");
  const [currentLeague, setCurrentLeague] = useState("Standard");
  const [leagueLoading, setLeagueLoading] = useState(true);
  const [leagueSource, setLeagueSource] = useState<LeagueResponse["source"]>("fallback");
  const [candidates, setCandidates] = useState<ManualCandidate[]>([]);
  const [candidateSlot, setCandidateSlot] = useState<EquipmentSlot>(defaultSlots[0]);
  const [candidateText, setCandidateText] = useState("");
  const [candidateError, setCandidateError] = useState("");
  const [copiedWeightedSlot, setCopiedWeightedSlot] = useState<EquipmentSlot | null>(null);
  const [weightedSearchError, setWeightedSearchError] = useState("");
  const [weightEditorSlot, setWeightEditorSlot] = useState<EquipmentSlot | null>(null);
  const [weightPreset, setWeightPreset] = useState<WeightPreset>("auto");
  const [pobCalculatedWeights, setPobCalculatedWeights] = useState<Partial<Record<EquipmentSlot, PobCalculatedWeightResult>>>({});
  const [calculatingWeightSlot, setCalculatingWeightSlot] = useState<EquipmentSlot | null>(null);
  const [weightedCustomizations, setWeightedCustomizations] = useState<Partial<Record<EquipmentSlot, WeightedTradeSearchCustomization>>>({});

  const applyQueueStatus = useCallback((status: QueueStatusUpdate) => {
    setProcessingClock(Date.now());
    setQueueStatus((current) => ({
      state: status.state,
      position: Number(status.position) || 0,
      queued: Number(status.queued) || 0,
      active: Number(status.active) || 0,
      startedAt: status.state === "running"
        ? status.startedAt ?? (current.state === "running" ? current.startedAt : undefined) ?? new Date().toISOString()
        : undefined,
    }));
  }, []);

  useEffect(() => {
    if (!loading || queueStatus.state !== "running") return;
    const timer = window.setInterval(() => setProcessingClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [loading, queueStatus.state]);

  const processingStartedAt = Date.parse(queueStatus.startedAt ?? "");
  const processingSeconds = queueStatus.state === "running" && Number.isFinite(processingStartedAt)
    ? Math.max(0, Math.floor((processingClock - processingStartedAt) / 1_000))
    : 0;

  useEffect(() => {
    let active = true;
    fetch("/api/leagues").then(async (response) => {
      if (!response.ok) throw new Error("League discovery failed");
      return await response.json() as LeagueResponse;
    }).then((data) => {
      if (!active) return;
      setLeagues(data.leagues); setCurrentLeague(data.currentLeague); setLeague(data.currentLeague); setLeagueSource(data.source);
    }).catch(() => { if (active) setLeagueSource("fallback"); }).finally(() => { if (active) setLeagueLoading(false); });
    return () => { active = false; };
  }, []);

  const activePoll = useRef<{ jobId: string; controller: AbortController } | null>(null);

  const finishJob = useCallback((jobId: string, keepSaved = false) => {
    if (activePoll.current?.jobId !== jobId) return;
    activePoll.current = null;
    if (!keepSaved && window.localStorage.getItem(activeJobKey) === jobId) window.localStorage.removeItem(activeJobKey);
    setActiveJobId(null);
    setLoading(false);
  }, []);

  const watchJob = useCallback((jobId: string, clientId: string) => {
    activePoll.current?.controller.abort();
    const poll = { jobId, controller: new AbortController() };
    activePoll.current = poll;
    const { signal } = poll.controller;
    const current = () => activePoll.current === poll && !signal.aborted;
    void pollOptimizationJob(jobId, clientId, (status) => {
      if (!current()) return;
      setRestoredLeague(status.league);
      if (status.state === "queued" || status.state === "running") applyQueueStatus({ ...status, state: status.state });
    }, signal).then((status) => {
      if (!current()) return;
      setOptimizationError("");
      setResult(status.result ?? null);
      setScreen("results");
      finishJob(jobId);
      window.setTimeout(() => {
        if (!activePoll.current) scrollToSection("results");
      }, 20);
    }).catch((caught) => {
      if (!current()) return;
      finishJob(jobId, caught instanceof QueueUnavailableError);
      setOptimizationError(caught instanceof Error ? caught.message : "The saved comparison could not be resumed.");
    });
  }, [applyQueueStatus, finishJob]);

  useEffect(() => {
    const jobId = window.localStorage.getItem(activeJobKey);
    let disposed = false;
    if (jobId) queueMicrotask(() => {
      if (disposed) return;
      setActiveJobId(jobId);
      setLoading(true);
      setQueueStatus({ state: "connecting", position: 0, queued: 0, active: 0 });
      watchJob(jobId, queueClientId());
    });
    return () => {
      disposed = true;
      activePoll.current?.controller.abort();
      activePoll.current = null;
    };
  }, [watchJob]);

  const baseWeightedSearches = useMemo<Partial<Record<EquipmentSlot, WeightedTradeSearchDraft>>>(() => {
    if (!build) return {};
    return Object.fromEntries(slots.map((slot) => [
      slot,
      createWeightedTradeSearch(build, slot, goal, { amount: budget, currency }, weightPreset),
    ]));
  }, [budget, build, currency, goal, slots, weightPreset]);
  const weightedSearches = useMemo<Partial<Record<EquipmentSlot, WeightedTradeSearchDraft>>>(() => Object.fromEntries(
    slots.flatMap((slot) => {
      const draft = baseWeightedSearches[slot];
      if (!draft) return [];
      const measured = pobCalculatedWeights[slot];
      const weightedDraft = measured ? applyPobCalculatedWeights(draft, measured.options, measured.resolvedPreset, measured.engineVersion) : draft;
      return [[slot, customizeWeightedTradeSearch(weightedDraft, weightedCustomizations[slot])]];
    }),
  ), [baseWeightedSearches, pobCalculatedWeights, slots, weightedCustomizations]);

  // A frame can run before React mounts the destination or re-enables the field.
  // Each action gets a fresh request, even when a retry targets the same field.
  type FocusTarget = typeof screen | "pob" | "candidate-text" | "shortlist";
  const [focusRequest, requestFocus] = useState<{ id: FocusTarget } | null>(null);
  useLayoutEffect(() => {
    if (!focusRequest) return;
    const { id } = focusRequest;
    if (id === "pob" || id === "candidate-text") document.getElementById(id)?.focus();
    else scrollToSection(id);
  }, [focusRequest]);

  const navigate = (view: typeof screen) => {
    setScreen(view);
    requestFocus({ id: view });
  };
  const importBuild = async () => {
    if (importing || loading || linkIssue(pobCode)) return;
    try {
      setImporting(true); setError(""); setOptimizationError("");
      const imported = await pobService.importBuild(pobCode);
      if (/<PathOfBuilding2[\s>]/.test(imported.sourceXml ?? "")) throw new Error("This is a PoE 2 export. Use Path of Building Community for PoE 1.");
      setCopiedWeightedSlot(null); setRestoredLeague(""); setBuild(imported); setTrade(false); setCandidateText(""); navigate("items"); setResult(null); setCandidates([]); setCandidateError("");
      setWeightEditorSlot(null); setPobCalculatedWeights({}); setWeightedCustomizations({}); setWeightedSearchError("");
    } catch (caught) {
      requestFocus({ id: "pob" });
      const message = caught instanceof Error ? caught.message : "";
      if (/^https?:\/\//i.test(pobCode.trim()) && !message.includes("PoB export") && !message.includes("PoE 2")) {
        setError(message.includes("404") ? "This build link was not found. Check the ID or generate a new link."
          : "Could not retrieve the build. Check the link, try later or paste the export code directly.");
      } else setError(message || "Paste a fresh export from Path of Building Community for PoE 1.");
    } finally { setImporting(false); }
  };

  const addCandidate = () => {
    if (!build) return;
    try {
      setCandidateError("");
      if (candidates.length >= 20) throw new Error("A maximum of 20 candidates can be evaluated at once.");
      if (!slots.includes(candidateSlot)) throw new Error("Choose one of the selected equipment slots.");
      const id = `manual-${Date.now()}-${candidates.length + 1}`;
      const item = parseCopiedTradeItem({ id, slot: candidateSlot, rawText: candidateText, league });
      if (!isManualCandidateCompatible(build, item)) throw new Error(`${item.name} is not compatible with ${slotLabels[candidateSlot]}.`);
      if (candidates.some((candidate) => candidate.slot === candidateSlot && candidate.rawText === item.rawText)) throw new Error("That candidate has already been added for this slot.");
      setOptimizationError(""); setResult(null);
      setCandidates((current) => [...current, { id, slot: candidateSlot, rawText: item.rawText ?? candidateText, price: item.price, item }]);
      setCandidateText("");
      requestFocus({ id: window.innerWidth <= 990 ? "shortlist" : "candidate-text" });
    } catch (caught) {
      setCandidateError(caught instanceof Error ? caught.message : "The copied item could not be added.");
    }
  };

  const run = async () => {
    if (loading || !build?.sourceXml || !slots.length || !candidates.length) return;
    setRunContext(`${build.character.name} · ${league} · ${goal === "dps" ? "Damage" : goal === "balanced" ? "Balanced" : "Survivability"} · ${budget} ${currency}`);
    requestAnimationFrame(() => scrollToSection("progress"));
    try {
      setLoading(true); setQueueStatus({ state: "connecting", position: 0, queued: 0, active: 0 }); setOptimizationError(""); setResult(null);
      const clientId = queueClientId();
      const response = await fetch("/api/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-poe-client-id": clientId },
        body: JSON.stringify({
          buildXml: build.sourceXml,
          budget: { amount: budget, currency },
          goal,
          allowedSlots: slots,
          league,
          candidates: candidates.map((candidate) => ({ slot: candidate.slot, rawText: candidate.rawText })),
        }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const status = await response.json() as OptimizationJobStatus & { error?: string };
        if (!response.ok) throw new Error(status.error ?? "The optimizer could not evaluate the pasted candidates.");
        if (!status.jobId) throw new Error("The durable queue did not return a job ID.");
        setActiveJobId(status.jobId);
        window.localStorage.setItem(activeJobKey, status.jobId);
        if (status.state === "queued" || status.state === "running") {
          applyQueueStatus({ state: status.state, position: status.position, queued: status.queued, active: status.active, startedAt: status.startedAt });
        }
        watchJob(status.jobId, clientId);
        return;
      }
      if (!response.ok) {
        const payload = await response.json() as { error?: string };
        throw new Error(payload.error ?? "The optimizer could not evaluate the pasted candidates.");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("The optimizer returned an empty response.");
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;
      const handleLine = (line: string) => {
        if (!line.trim()) return;
        const message = JSON.parse(line) as {
          type?: string;
          state?: "queued" | "running";
          position?: number;
          startedAt?: string;
          result?: OptimizationResult;
          error?: string;
        };
        if (message.type === "queue" && message.state) applyQueueStatus({ state: message.state, position: message.position, startedAt: message.startedAt });
        if (message.type === "error") throw new Error(message.error ?? "The optimizer could not evaluate the pasted candidates.");
        if (message.type === "result" && message.result) { setResult(message.result); setScreen("results"); completed = true; }
      };
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) handleLine(line);
        if (done) break;
      }
      handleLine(buffer);
      if (!completed) throw new Error("The optimizer ended before returning results.");
      setTimeout(() => scrollToSection("results"), 20);
    } catch (caught) {
      setOptimizationError(caught instanceof Error ? caught.message : "The optimizer could not evaluate the pasted candidates.");
    } finally {
      if (!activePoll.current) setLoading(false);
    }
  };
  const cancelActiveJob = async () => {
    const poll = activePoll.current;
    if (!poll || poll.jobId !== activeJobId || poll.controller.signal.aborted) return;
    setCancelling(true);
    poll.controller.abort();
    try {
      const response = await fetch(`/api/optimize/jobs/${encodeURIComponent(poll.jobId)}`, {
        method: "DELETE",
        headers: { "x-poe-client-id": queueClientId() },
      });
      const payload = await response.json() as OptimizationJobStatus;
      if (activePoll.current !== poll) return;
      setCancelling(false);
      if (!response.ok) throw new Error(payload.error ?? "The comparison could not be cancelled.");
      if (payload.jobId !== poll.jobId || payload.state !== "cancelled") {
        watchJob(poll.jobId, queueClientId());
        return;
      }
      finishJob(poll.jobId);
      setOptimizationError("The queued comparison was cancelled.");
    } catch (caught) {
      if (activePoll.current !== poll) return;
      setCancelling(false);
      setOptimizationError(caught instanceof Error ? caught.message : "The comparison could not be cancelled.");
      watchJob(poll.jobId, queueClientId());
    }
  };
  const toggleSlot = (slot: EquipmentSlot) => {
    if (slots.includes(slot) && candidates.some((candidate) => candidate.slot === slot)) {
      requestAnimationFrame(() => scrollToSection("task"));
      setCandidateError(`Remove the ${slotLabels[slot]} candidates before deselecting that slot.`);
      return;
    }
    const next = slots.includes(slot) ? slots.filter((item) => item !== slot) : [...slots, slot];
    setSlots(next);
    if (!next.includes(candidateSlot)) setTrade(false);
    setResult(null); setCandidateError("");
    if (weightEditorSlot === slot && !next.includes(slot)) setWeightEditorSlot(null);
  };
  const removeCandidate = (id: string) => {
    setCandidates((current) => current.filter((candidate) => candidate.id !== id));
    setResult(null); setCandidateError("");
  };
  const copyWeightedTrade = async (slot: EquipmentSlot) => {
    const draft = weightedSearches[slot];
    if (!draft) return;

    try {
      setWeightedSearchError("");
      await copyText(createEncodedTradeSearchUrl(league, draft.request));
      setCopiedWeightedSlot(slot);
      window.setTimeout(() => setCopiedWeightedSlot((current) => current === slot ? null : current), 3_000);
    } catch {
      setWeightedSearchError("Your browser blocked clipboard access. The Open search button still works without the clipboard.");
    }
  };
  const calculateWeightsWithPob = async (slot: EquipmentSlot) => {
    if (!build?.sourceXml) return;
    if (weightedCustomizations[slot] && !window.confirm("Measuring this slot replaces its custom weights. Continue?")) return;
    try {
      setWeightEditorSlot(null); setCalculatingWeightSlot(slot); setWeightedSearchError("");
      const response = await fetch("/api/weights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ buildXml: build.sourceXml, slot, goal, preset: weightPreset }),
      });
      const payload = await response.json() as PobCalculatedWeightResult & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Path of Building could not calculate these weights.");
      setPobCalculatedWeights((current) => ({ ...current, [slot]: payload }));
      setWeightedCustomizations((current) => {
        const next = { ...current };
        delete next[slot];
        return next;
      });
    } catch (caught) {
      setWeightedSearchError(caught instanceof Error ? caught.message : "Path of Building could not calculate these weights.");
    } finally {
      setCalculatingWeightSlot(null);
    }
  };
  const updateWeightedWeight = (slot: EquipmentSlot, id: string, weight: number) => {
    setWeightedCustomizations((current) => ({
      ...current,
      [slot]: {
        ...current[slot],
        weights: { ...current[slot]?.weights, [id]: weight },
      },
    }));
  };
  const addWeightedOption = (slot: EquipmentSlot, option: WeightedTradeOption, weight: number) => {
    setWeightedCustomizations((current) => ({
      ...current,
      [slot]: {
        ...current[slot],
        addedOptions: [...(current[slot]?.addedOptions ?? []).filter((existing) => existing.id !== option.id), { ...option, weight, source: "manual" }],
        weights: { ...current[slot]?.weights, [option.id]: weight },
      },
    }));
  };
  const resetWeightedSearch = (slot: EquipmentSlot) => {
    setWeightedCustomizations((current) => {
      const next = { ...current };
      delete next[slot];
      return next;
    });
  };
  const toggleWeightedOption = (slot: EquipmentSlot, id: string, enabled: boolean) => {
    const currentOption = weightedSearches[slot]?.options.find((option) => option.id === id);
    const generatedOption = pobCalculatedWeights[slot]?.options.find((option) => option.id === id)
      ?? baseWeightedSearches[slot]?.options.find((option) => option.id === id)
      ?? weightedCustomizations[slot]?.addedOptions?.find((option) => option.id === id);
    if (!currentOption || !generatedOption) return;
    updateWeightedWeight(slot, id, enabled ? generatedOption.weight : 0);
  };
  const confirmReset = () => (!Object.keys(weightedCustomizations).length && !Object.keys(pobCalculatedWeights).length)
    || window.confirm("Changing this setting clears all measured and custom weights. Continue?");
  const changeGoal = (value: OptimizationGoal) => {
    if (!confirmReset()) return;
    setResult(null); setGoal(value); setPobCalculatedWeights({}); setWeightedCustomizations({}); setWeightedSearchError("");
  };
  const changeWeightPreset = (value: WeightPreset) => {
    if (!confirmReset()) return;
    setWeightPreset(value); setPobCalculatedWeights({}); setWeightedCustomizations({}); setWeightedSearchError("");
  };
  const manualOptionsForSlot = (slot: EquipmentSlot) => {
    if (!build) return [];
    const existing = new Set(weightedSearches[slot]?.options.map((option) => option.id) ?? []);
    const measured = getManualWeightedStats(build, slot).filter((definition) => !existing.has(definition.id)).map((definition) => ({
      id: definition.id,
      label: definition.label,
      weight: 1,
      reason: definition.reason,
      source: "manual" as const,
      currentValue: currentItemStatValue(build.equipment[slot], definition),
    }));
    const included = new Set([...existing, ...measured.map((option) => option.id)]);
    const affixes = getManualTradeAffixes(build, slot).filter((definition) => !included.has(definition.id)).map((definition) => ({
      id: definition.id,
      label: definition.label,
      weight: 1,
      reason: `Official trade affix available for ${build.equipment[slot].itemClass ?? slot}.`,
      source: "manual" as const,
      currentValue: 0,
    }));
    return [...measured, ...affixes];
  };
  const focusSlot = (slot: EquipmentSlot, jump = true) => {
    setCandidateSlot(slot);
    if (!slots.includes(slot)) setTrade(false);
    setWeightEditorSlot(null);
    setWeightedSearchError("");
    setCandidateError("");
    if (jump && window.innerWidth <= 990) requestAnimationFrame(() => scrollToSection("task"));
  };
  const targeted = slots.includes(candidateSlot);
  const equipped = build?.equipment[candidateSlot];
  const source = leagueLoading ? "Finding leagues…" : leagueSource === "official"
    ? "Official league list" : "Saved leagues · Check the market before searching";
  const busy = loading || importing || !!calculatingWeightSlot;
  const market = <LeagueSelect leagues={leagues} value={league} currentLeague={leagueSource === "official" ? currentLeague : ""}
    loading={leagueLoading} onChange={next => { setLeague(next); setResult(null); }} />;
  const stats = build && <Stats metrics={build.metrics} dps={dpsMetricLabel(build.dpsMetric)} source="Saved configuration"/>;
  const active = loading ? "results" : screen;
  useEffect(() => {
    if (optimizationError && !loading && screen === "items") {
      scrollToSection("shortlist");
    }
  }, [optimizationError, loading, screen]);
  const showItems = () => navigate(build ? "items" : "import");

  return <div className="workshop" id="top">
    <header><div className="mast">
      <a className="brand" href="#top" aria-label="PoE Upgrade Optimizer home">
        <svg viewBox="0 0 44 44" aria-hidden="true"><path d="M22 2L41 22 22 42 3 22Z M22 7L35 22 22 37 9 22Z" fill="none" stroke="#ffc074" strokeWidth="1.4"/><path d="M22 11L29 22 22 33 15 22Z" fill="#84dfc6"/><path d="M22 11V33L29 22Z" fill="#24776f"/></svg>
        PoE Upgrade <span>Optimizer</span>
      </a>
      <div className="legacy"><PortfolioNavigation/></div>
    </div></header>
    <main className="wrap">
      <nav className="steps" aria-label="Build workshop">
        {(["import","items","results"] as const).map((view, i) =>
          <button key={view} className={active === view ? "active" : ""} aria-current={active === view ? "step" : undefined}
            disabled={busy || (view === "items" && !build) || (view === "results" && !result)}
            onClick={() => navigate(view)}><span>0{i+1}</span>{["Import","Gear & items","Compare"][i]}</button>)}
        <small>Path of Exile 1　/　{!build && restoredLeague && (loading || screen === "results") ? restoredLeague : league}</small>
      </nav>
      {loading ? <section id="progress" tabIndex={-1} className="review">
        <div className="panel" data-wl-motion="reveal">
          <div className="cap">{activeJobId ? "Saved comparison" : "Comparison"}</div>
          <div role="status"><h1>{cancelling ? "Cancelling comparison…" : queueStatus.state === "running" ? "Path of Building is evaluating your items"
            : queueStatus.state === "queued" ? queueStatus.position > 0 ? `You are number ${queueStatus.position} in the queue` : "Waiting in the queue"
            : "Connecting to the comparison service"}</h1></div>
          {queueStatus.state === "running" && <b>Processing for {processingSeconds} second{processingSeconds === 1 ? "" : "s"}</b>}
          {optimizationError && <div role="alert" className="notice">{optimizationError}</div>}
          {activeJobId ? <>
            <p>Return in this browser on the same site to reconnect to this comparison. Your pasted shortlist is only available on this page.</p>
            <button onClick={cancelActiveJob} disabled={cancelling}>{build ? "Cancel comparison" : "Cancel"}</button>
          </> : <p>Keep this page open while waiting for results.</p>}
        </div>
      </section> : <>
        {optimizationError && !build && <div className="notice" role="alert">{optimizationError}</div>}
        {screen === "import" && <BuildImport code={pobCode} capture={captureInitialExport} edit={value => {setPobCode(value); setError("");}}
          busy={busy} replacing={!!build} error={error} market={market} source={source} submit={importBuild}/>}
        {screen === "items" && build && equipped && <>
          <div className="title bar">
            <div><div className="cap">Level {build.character.level}　 /　 {build.character.ascendancy || build.character.className}　 /　 {league}</div>
              <h1 id="items" tabIndex={-1}>{build.character.name} <span className="muted">· {build.character.mainSkill}</span></h1>
              <span role="status" className="sr-only">Build ready</span>
            </div>
            <div className="actions">
              <button onClick={() => inventory.current?.showModal()} aria-haspopup="dialog"><Shield size={16}/>Gear &amp; skills</button>
              <button className="link" disabled={busy} onClick={() => navigate("import")}><RotateCcw size={16}/>Change build</button>
            </div>
          </div>
          <dialog className="inventory" ref={inventory} aria-labelledby="gear-title" data-wl-motion="overlay">
            <div className="bar"><h2 id="gear-title">Gear &amp; skills</h2><button onClick={() => inventory.current?.close()}>Close</button></div>
            <div className="legacy"><EquippedInventory build={build}/></div>
            {EQUIPMENT_SLOTS.map(slot => <details key={slot}><summary>{slotLabels[slot]} · {build.equipment[slot].name}</summary>
              <pre>{build.equipment[slot].rawText ?? build.equipment[slot].baseType}</pre></details>)}
          </dialog>
          <div className="desktop">{stats}</div>
          <details className="narrow baseline"><summary>Saved stats · {formatNumber(build.metrics.totalDps)} DPS · {formatNumber(build.metrics.effectiveHitPool)} EHP</summary>{stats}</details>
                  {build.kalandrasTouch && <Alert className="border-sky-400/25 bg-sky-400/[0.06]"><Copy className="text-sky-300" /><AlertTitle>Kalandra&apos;s Touch detected</AlertTitle><AlertDescription>{slotLabels[build.kalandrasTouch.touchSlot]} is shown as a second copy of {slotLabels[build.kalandrasTouch.sourceSlot]}. Every ring candidate will be duplicated into both ring slots during the PoB comparison.</AlertDescription></Alert>}

          <div className="columns">
            <section className="panel bag">
              <div className="pair"><h2>Equipped gear</h2><span className="tag gold">{slots.length} targeted</span></div>
              <small>Choose a slot to inspect. Checkmarks show your search targets.</small>
              <div className="gear">{EQUIPMENT_SLOTS.map(slot => {
                const Icon = icons[slot];
                const included = slots.includes(slot);
                return <button key={slot} aria-pressed={slot === candidateSlot} className={included ? "slot" : "slot off"} onClick={() => focusSlot(slot)}>
                  <Icon/><span><small>{slotLabels[slot]}</small><b>{build.equipment[slot].name}</b></span>
                  {included && <><Check className="pip"/><span className="sr-only">Targeted</span></>}
                </button>;
              })}</div>
              <label className="line min"><input type="checkbox" checked={targeted} onChange={() => toggleSlot(candidateSlot)}/>Include {slotLabels[candidateSlot]} in searches</label>
              <details className="rule"><summary>Skills &amp; supports · {build.skillGroups?.length ?? 0} groups</summary>
                {build.skillGroups?.map(group => <div key={group.id}><b>{group.label} {group.isMain && "· Main"}</b>
                  <p>{group.gems.map(gem => `${gem.name} ${gem.level}${gem.enabled ? "" : " (disabled)"}`).join(" · ")}</p></div>)}
              </details>
              <details><summary>Flasks</summary>{build.flasks?.map(flask => <details key={flask.id}>
                <summary>{flask.name}</summary><pre>{flask.rawText ?? flask.baseType}</pre></details>)}</details>
            </section>
            <section id="task" className="panel task" tabIndex={-1}>
              <div className="pair"><h2>Test a replacement</h2>
                <select aria-label="Replacement slot" id="replacement-slot" value={candidateSlot} onChange={e => focusSlot(e.target.value as EquipmentSlot, false)}>
                  {EQUIPMENT_SLOTS.map(slot => <option value={slot} key={slot}>{slotLabels[slot]}</option>)}
                </select>
              </div>
              <div className="row callout" data-wl-motion="swap" key={candidateSlot}>
                <ItemMark slot={candidateSlot} item={equipped}/>
                <div><small>Equipped · {slotLabels[candidateSlot]}</small><h3>{equipped.name}</h3>
                  <details><summary>{equipped.baseType} · Stats</summary><pre>{equipped.rawText ?? "No equipped item"}</pre></details>
                </div>
              </div>
              {!targeted && <button onClick={() => toggleSlot(candidateSlot)}>Include {slotLabels[candidateSlot]} in searches</button>}
              <div className="tabs">
                <button aria-pressed={!trade} onClick={() => setTrade(false)}><ClipboardPaste size={16}/>Paste item</button>
                <button aria-pressed={trade} disabled={!targeted} onClick={() => setTrade(true)}><Search size={16}/>Find on trade</button>
              </div>
              {trade && targeted ? <>
                <small>Search weights guide trade searches. Only a comparison verifies the swap. Open trade yourself and copy a listing.</small>
                <div className="legacy space-y-3">
                                <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-4"><div className="flex items-center justify-between gap-3"><Label htmlFor="build-archetype">Build archetype</Label>{weightPreset === "auto" && <Badge variant="secondary">Recommended</Badge>}</div><Select disabled={busy} value={weightPreset} onValueChange={(value) => changeWeightPreset(value as WeightPreset)}><SelectTrigger id="build-archetype" className="h-11 w-full bg-background/70"><SelectValue /></SelectTrigger><SelectContent>{WEIGHT_PRESETS.map((preset) => <SelectItem key={preset.id} value={preset.id}>{preset.label}</SelectItem>)}</SelectContent></Select><p className="text-xs leading-5 text-muted-foreground">{WEIGHT_PRESETS.find((preset) => preset.id === weightPreset)?.description}</p></div>
                {[candidateSlot].map((slot) => {
                  const currentItem = build.equipment[slot];
                  const weightedSearch = weightedSearches[slot];
                  const itemClassLabel = currentItem.itemClass?.trim() || (weightedSearch?.category ? tradeCategoryLabels[weightedSearch.category] : undefined) || fixedTradeClassLabels[slot] || "Any compatible item";
                  return <Card key={slot} className="gap-3 border-border/70 bg-background/35 p-4 shadow-none transition-colors hover:bg-background/50">
                    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-medium text-primary">{slotLabels[slot]}</p><p className="mt-1 truncate font-heading text-base font-semibold">{itemClassLabel}</p><p className="mt-1 truncate text-xs capitalize text-muted-foreground">{currentItem.baseType} · {weightedSearch?.resolvedPreset.replaceAll("-", " ") ?? "build"}</p></div><Badge variant="secondary" className={cn("shrink-0", weightedSearch?.calculation === "pob" && "bg-sky-500/15 text-sky-300")}>{weightedCustomizations[slot] ? "Custom" : weightedSearch?.calculation === "pob" ? "PoB measured" : "Preset estimate"}</Badge></div>
                    {weightedSearch && <div className="space-y-1.5 border-y border-border/60 py-3">
                      {weightedSearch.options.slice(0, 4).map((option) => <div key={option.id} className="flex items-start justify-between gap-3 text-[10px]"><span className="min-w-0 leading-4 text-muted-foreground">{option.label}</span><span className="shrink-0 font-mono text-primary">×{option.weight}</span></div>)}
                      {weightedSearch.options.length > 4 && <p className="font-mono text-[9px] text-muted-foreground">+ {weightedSearch.options.length - 4} more weighted stats</p>}
                    </div>}
                    {weightedSearch && <>
                      <Button size="sm" className="w-full" onClick={() => void calculateWeightsWithPob(slot)} disabled={calculatingWeightSlot !== null}>{calculatingWeightSlot === slot ? <Loader2 className="animate-spin" /> : <Calculator />}{calculatingWeightSlot === slot ? "Measuring in PoB..." : weightedSearch.calculation === "pob" ? "Recalculate with PoB" : "Calculate with PoB"}</Button>
                      <div className="grid grid-cols-2 gap-2"><Button variant="outline" size="sm" asChild><a href={createEncodedTradeSearchUrl(league, weightedSearch.request)} target="_blank" rel="noopener noreferrer">Open search<ExternalLink /></a></Button><Button variant="outline" size="sm" disabled={busy} onClick={() => setWeightEditorSlot((current) => current === slot ? null : slot)}><SlidersHorizontal />{weightEditorSlot === slot ? "Close editor" : "Tune weights"}</Button><Button variant="outline" size="sm" className="col-span-2" onClick={() => void copyWeightedTrade(slot)}>{copiedWeightedSlot === slot ? <Check /> : <Copy />}{copiedWeightedSlot === slot ? "Link copied" : "Copy weighted link"}</Button></div>
                    </>}
                  </Card>;
                })}
                {weightEditorSlot && weightedSearches[weightEditorSlot] && <WeightedSearchEditor
                  slot={weightEditorSlot}
                  draft={weightedSearches[weightEditorSlot]}
                  itemClass={build.equipment[weightEditorSlot].itemClass?.trim() || (weightedSearches[weightEditorSlot].category ? tradeCategoryLabels[weightedSearches[weightEditorSlot].category] : undefined) || fixedTradeClassLabels[weightEditorSlot] || "Any compatible item"}
                  league={league}
                  copied={copiedWeightedSlot === weightEditorSlot}
                  availableOptions={manualOptionsForSlot(weightEditorSlot)}
                  onWeightChange={(id, weight) => updateWeightedWeight(weightEditorSlot, id, weight)}
                  onToggle={(id, enabled) => toggleWeightedOption(weightEditorSlot, id, enabled)}
                  onAdd={(option, weight) => addWeightedOption(weightEditorSlot, option, weight)}
                  onReset={() => resetWeightedSearch(weightEditorSlot)}
                  onCopy={() => void copyWeightedTrade(weightEditorSlot)}
                  onDone={() => setWeightEditorSlot(null)}
                />}
              {weightedSearchError && <Alert variant="destructive"><AlertTitle>Weighted search needs attention</AlertTitle><AlertDescription>{weightedSearchError}</AlertDescription></Alert>}

                </div>
              </> : <>
                <label htmlFor="candidate-text">Copied item text</label>
                <textarea id="candidate-text" value={candidateText} onChange={e => { setCandidateText(e.target.value); setCandidateError(""); }}
                  aria-invalid={!!candidateError} aria-describedby={candidateError ? "paste-help paste-error" : "paste-help"}
                  placeholder={"Item Class: …\nRarity: Rare\n…\nNote: ~price 80 chaos"} spellCheck={false}/>
                <small id="paste-help">Paste the full item with <b>Note:</b> for price. Missing prices stay unknown.</small>
                <button className="primary push" data-wl-motion="lift" onClick={addCandidate} disabled={!targeted || !candidateText.trim() || candidates.length >= 20}><Plus size={16}/>Save this candidate</button>
              </>}
              {candidateError && <div className="notice" id="paste-error" role="alert">{candidateError}</div>}
            </section>
            <section className="panel saved" id="shortlist" tabIndex={-1}>
              <h2>Comparison</h2>
              <div className="line">
                <label className="field">Budget<input id="budget" type="number" min={1} value={budget}
                  onChange={event => { setBudget(Math.max(1, Number(event.target.value))); setResult(null); }}/></label>
                <label className="field">Currency<select value={currency} onChange={e => { setCurrency(e.target.value as "divine" | "chaos"); setResult(null); }}>
                  <option value="divine">Divine</option><option value="chaos">Chaos</option></select></label>
              </div>
              <label className="field">Goal<select value={goal} disabled={busy} onChange={e => changeGoal(e.target.value as OptimizationGoal)}>
                <option value="balanced">Balanced</option><option value="dps">Damage</option><option value="survivability">Survivability</option>
              </select></label>
              <details><summary>League · {league}</summary><label htmlFor="league-select">Market</label>{market}<small>{source}</small></details>
              <div className="pair rule"><h3>Shortlist</h3><span className="tag" role="status">{candidates.length} / 20</span></div>
              {candidates.length ? <ul className="shortlist" aria-label="Saved candidates" tabIndex={0}>{candidates.map(({ id, item, slot }) =>
                <li className="row" key={id}><div><b>{item.name}</b><small>{slotLabels[slot]} · {listingPrice(item)}</small></div>
                  <button aria-label={`Remove ${item.name} from ${slotLabels[slot]}`} onClick={() => removeCandidate(id)}><Trash2 size={17}/></button>
                </li>)}</ul> : <p>Save an item to see how it changes your build.</p>}
              {candidates.length === 20 && <small>Shortlist full. Remove an item to add another.</small>}
              <button className="primary wide" data-wl-motion="lift" disabled={busy || !candidates.length} onClick={run}>
                {candidates.length ? `Compare ${candidates.length} candidate${candidates.length === 1 ? "" : "s"}` : "Compare in PoB"}
              </button>
              <small>One swap at a time. No combined prediction.</small>
              {optimizationError && <div className="notice" role="alert">{optimizationError !== "The queued comparison was cancelled." && <><b>Optimization failed</b><br/></>}{optimizationError}</div>}
            </section>
          </div>
        </>}
        {screen === "results" && result && <Comparison result={result} dps={dpsMetricLabel(result.dpsMetric)}
          restored={!build} context={runContext || `Saved comparison · ${restoredLeague || "League unavailable"} · Original goal unavailable`} edit={showItems}/>}
      </>}
    </main>
    <footer><a href="https://rileygr.dev/" referrerPolicy="no-referrer">PoE Upgrade Optimizer · Riley Griffin</a>
      <span>Path of Exile is a trademark of Grinding Gear Games. This project is not affiliated with GGG.</span></footer>
  </div>;
}
