"use client";

import {
  ArrowElbowDownLeftIcon,
  BicycleIcon,
  BusIcon,
  CalendarBlankIcon,
  CouchIcon,
  CurrencyEurIcon,
  GraduationCapIcon,
  HouseLineIcon,
  PersonSimpleWalkIcon,
  QuotesIcon,
  ShieldCheckIcon,
  SortAscendingIcon,
  SparkleIcon,
  StorefrontIcon,
  UsersIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { parseSmartQuery, type SmartQuery, type UnderstoodKind } from "@/lib/listings/smart-search";
import { UNIVERSITIES } from "@/lib/universities";

const MODE_ICON = { bike: BicycleIcon, transit: BusIcon, walk: PersonSimpleWalkIcon } as const;

const KIND_ICON: Record<UnderstoodKind, typeof SparkleIcon> = {
  where: GraduationCapIcon,
  when: CalendarBlankIcon,
  price: CurrencyEurIcon,
  type: HouseLineIcon,
  travel: BicycleIcon,
  nearby: StorefrontIcon,
  home: CouchIcon,
  who: UsersIcon,
  quality: ShieldCheckIcon,
  sort: SortAscendingIcon,
  mentions: QuotesIcon,
};

interface SmartSearchProps {
  /** The text behind the current results; "" when there is none or the results were changed since. */
  applied: string;
  now: string;
  /** Words in the loaded ads (adVocabulary): only those are searched as keywords. */
  vocabulary: ReadonlySet<string>;
  universityShort: string;
  /** Homes a query would show, or null when it moves to a city that isn't loaded yet. */
  preview: (q: SmartQuery) => number | null;
  onApply: (q: SmartQuery) => void;
  /** Clear the text and the search it applied. */
  onClear: () => void;
}

/**
 * The search bar. Type what you want in your own words; the dropdown shows, as you type, what it
 * understood and how many homes that leaves. Enter applies it. Parsing is local and instant.
 */
export function SmartSearch({ applied, now, vocabulary, universityShort, preview, onApply, onClear }: SmartSearchProps) {
  const [text, setText] = useState(applied);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const narrow = useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia("(max-width: 639px)");
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 639px)").matches,
    () => false,
  );

  // The applied text changes from outside (cleared, or edited elsewhere): follow it unless typing.
  const [seen, setSeen] = useState(applied);
  if (applied !== seen) {
    setSeen(applied);
    if (!open) setText(applied);
  }

  const query = useMemo(
    () => (text.trim() ? parseSmartQuery(text, { now, universities: UNIVERSITIES, vocabulary }) : null),
    [text, now, vocabulary],
  );
  const count = useMemo(() => (query ? preview(query) : null), [query, preview]);
  const target = query?.university ? UNIVERSITIES.find((u) => u.id === query.university)?.short : undefined;

  const examples = [
    `Room under €700 near ${universityShort}, bills included`,
    "Furnished studio from February for 6 months",
    "20 min by public transport, direct only, at least 20 m²",
    "Apartment for me and my partner, pets allowed",
  ];

  const close = () => {
    setOpen(false);
    inputRef.current?.blur();
  };
  const submit = (q: SmartQuery | null = query) => {
    if (q) onApply(q);
    else if (applied) onClear();
    close();
  };

  // "/" or Ctrl/Cmd+K jumps to the search from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const empty = !query;
  const nothingUnderstood = query && query.understood.length === 0;

  return (
    <div
      className={cn(
        "relative w-full",
        open && "max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:z-50 max-lg:flex max-lg:h-[var(--header-h)] max-lg:items-center max-lg:bg-canvas max-lg:px-3",
      )}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          // Leaving without applying puts the applied text back.
          setText(applied);
        }
      }}
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-[14px] bg-surface pr-1.5 pl-3.5 transition-shadow duration-150",
          open
            ? "shadow-[inset_0_0_0_2px_var(--color-accent),var(--shadow-lift)]"
            : "shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink-3)]",
        )}
      >
        <SparkleIcon size={18} weight="duotone" className="shrink-0 text-accent" aria-hidden="true" />
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setText(applied);
              close();
            }
          }}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          aria-label="Search homes: describe what you're looking for"
          aria-controls={panelId}
          placeholder={narrow ? "Search homes…" : "Describe your ideal home…"}
          className="hw-search-input h-full min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none placeholder:font-normal placeholder:text-ink-3"
        />
        {text ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText("");
              if (applied) onClear();
              inputRef.current?.focus();
            }}
            className="grid size-8 shrink-0 place-items-center rounded-[10px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
          >
            <XIcon size={15} weight="bold" />
          </button>
        ) : (
          <kbd className="mr-1.5 hidden h-6 min-w-6 place-items-center rounded-md bg-subtle px-1.5 font-sans text-[12px] font-semibold text-ink-3 lg:grid">
            /
          </kbd>
        )}
      </form>

      {/* What it understood, live. Mouse presses keep focus in the input. */}
      <div
        id={panelId}
        role="region"
        aria-label="Search preview"
        onMouseDown={(e) => {
          if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
        }}
        className={cn(
          "z-50 origin-top rounded-[20px] bg-surface p-2 shadow-[var(--shadow-sheet)] transition-[opacity,scale,visibility] duration-150 ease-[var(--ease-out)]",
          "fixed inset-x-3 top-[calc(var(--header-h)-2px)] lg:absolute lg:inset-x-auto lg:top-full lg:left-0 lg:mt-2 lg:w-full lg:min-w-[560px]",
          open ? "visible scale-100 opacity-100" : "invisible scale-[0.98] opacity-0",
        )}
      >
        {empty ? (
          <div className="p-2">
            <p className="px-2 pt-1 pb-2 text-[13px] text-ink-2">
              Search in your own words: a price, dates, a type of home, a university, what the ad should mention.
            </p>
            <ul>
              {examples.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    onClick={() => {
                      setText(example);
                      submit(parseSmartQuery(example, { now, universities: UNIVERSITIES, vocabulary }));
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left text-[14px] transition-colors hover:bg-hover"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                      <SparkleIcon size={14} weight="duotone" />
                    </span>
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div aria-live="polite">
            <p className="px-3 pt-2 text-[11px] font-bold tracking-[0.08em] text-ink-3 uppercase">Searching for</p>
            {nothingUnderstood ? (
              <p className="px-3 pt-1.5 pb-3 text-[14px] text-ink-2">
                Nothing to search on yet. Try a price (“under €800”), a date (“from March”), a type of home (“studio”) or a
                university.
              </p>
            ) : (
              <ul className="flex flex-wrap gap-1.5 px-3 pt-2 pb-3">
                {query.understood.map((u, i) => {
                  const Icon = u.mode ? MODE_ICON[u.mode] : KIND_ICON[u.kind];
                  return (
                    <li
                      key={`${u.label}-${i}`}
                      className="hw-swap flex h-8 items-center gap-1.5 rounded-[10px] bg-accent-soft px-2.5 text-[13px] font-semibold text-accent-ink"
                    >
                      <Icon size={15} weight="duotone" aria-hidden="true" />
                      {u.label}
                    </li>
                  );
                })}
              </ul>
            )}
            {query.ignored.length > 0 && (
              <p className="px-3 pb-3 text-[12.5px] text-ink-3">
                Not used: {query.ignored.map((w) => `“${w}”`).join(", ")}. No ad here mentions{" "}
                {query.ignored.length === 1 ? "it" : "them"}.
              </p>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-line-soft px-3 pt-2.5 pb-1">
              <span className="hidden items-center gap-1.5 text-[12.5px] text-ink-3 sm:flex">
                <kbd className="grid h-5 place-items-center rounded bg-subtle px-1 font-sans">
                  <ArrowElbowDownLeftIcon size={12} weight="bold" />
                </kbd>
                to search · Esc to cancel
              </span>
              <button
                type="button"
                onClick={() => submit()}
                className="hw-btn hw-btn-primary ml-auto h-9 px-4 text-[14px]"
              >
                {count === null
                  ? `Search near ${target ?? universityShort}`
                  : count === 0
                    ? "No homes match yet: search anyway"
                    : `Show ${count} ${count === 1 ? "home" : "homes"}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
