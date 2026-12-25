"use client";

import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useEffect, useRef } from "react";

// Keep the approved order. Add a link for unavailable projects only after
// verifying their public entry point; this header never probes at runtime.
const projects = [
  { name: "Relay Engineering", status: "unavailable" },
  { name: "Gridiron", href: "https://gridiron.rileygr.dev/", status: "available" },
  { name: "PoE Upgrade Optimizer", status: "current" },
  { name: "Trail of Tears Atlas", href: "https://atlas.rileygr.dev/", status: "available" },
] as const;

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function PortfolioNavigation() {
  const disclosureRef = useRef<HTMLDetailsElement>(null);
  const triggerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function closeOnOutsidePress(event: PointerEvent) {
      const disclosure = disclosureRef.current;
      if (disclosure?.open && event.target instanceof Node && !disclosure.contains(event.target)) {
        disclosure.open = false;
      }
    }

    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, []);

  return (
    <nav aria-label="Portfolio" className="col-span-full flex min-w-0 flex-wrap items-center justify-between gap-x-2 border-t border-white/[0.07] text-xs lg:col-span-1 lg:flex-nowrap lg:gap-x-3 lg:border-t-0 lg:border-l lg:pl-4">
      <a
        href="https://rileygr.dev/"
        referrerPolicy="no-referrer"
        aria-label="Riley Griffin — back to portfolio"
        className={`inline-flex min-h-11 items-center gap-1 rounded-sm font-medium text-muted-foreground hover:text-foreground ${focusRing}`}
      >
        Riley Griffin <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
      </a>

      <details
        ref={disclosureRef}
        className="group/portfolio relative ml-auto"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          triggerRef.current?.focus();
        }}
      >
        <summary ref={triggerRef} className={`flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-sm px-1 font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden ${focusRing}`}>
          Explore projects <ChevronDown aria-hidden="true" className="size-3 shrink-0 group-open/portfolio:rotate-180" />
        </summary>
        <ul className="absolute top-full right-0 z-10 max-h-[min(16rem,45dvh)] w-[min(17rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-xl">
          {projects.map((project) => (
            <li key={project.name}>
              {project.status === "available" ? (
                <a href={project.href} referrerPolicy="no-referrer" className={`flex min-h-11 items-center justify-between gap-2 rounded-md px-2.5 py-2.5 hover:bg-accent focus-visible:outline-offset-0 ${focusRing}`}>
                  {project.name} <ArrowUpRight aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
                </a>
              ) : (
                <span
                  aria-current={project.status === "current" ? "page" : undefined}
                  className={`flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md px-2.5 py-2.5 ${project.status === "current" ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground"}`}
                >
                  {project.name}
                  <span className="text-[10px]">{project.status === "current" ? "Current" : "Unavailable"}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}
