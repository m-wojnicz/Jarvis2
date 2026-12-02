"use client";

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BedIcon,
  BicycleIcon,
  BriefcaseIcon,
  BuildingsIcon,
  ChatsCircleIcon,
  CheckIcon,
  DoorOpenIcon,
  GlobeHemisphereWestIcon,
  GraduationCapIcon,
  IdentificationCardIcon,
  ListChecksIcon,
  MicroscopeIcon,
  PawPrintIcon,
  StudentIcon,
  UsersIcon,
  type Icon,
} from "@phosphor-icons/react";
import NumberFlow from "@number-flow/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Logo } from "@/components/brand/logo";
import { AvailabilityPanel, BudgetPanel, UniversityPanel, availabilitySummary, budgetSummary } from "@/components/listings/search";
import { cn } from "@/lib/cn";
import { viewListing } from "@/lib/listings/match";
import { EMPTY_FILTERS, passesFilters, type Filters } from "@/lib/listings/query";
import { median } from "@/lib/listings/scores";
import type { Listing, ListingKind, SearchCriteria, TenantKind } from "@/lib/listings/types";
import { usePersisted } from "@/lib/persist";
import { universityById } from "@/lib/universities";
import { ONBOARDING_ATTR } from "./script";

/**
 * First-visit onboarding: a full-screen welcome and six short questions that fill in the same
 * search and filters the listings page uses, so the first feed someone sees already fits them.
 *
 * Whether to show it is decided before the page paints, by the inline script in app/layout.tsx
 * (ONBOARDING_SCRIPT in ./script.ts): it marks <html data-hw-onboarding> for first-time visitors (or `?onboarding`),
 * and CSS keeps the page underneath hidden until this overlay takes over. Finishing or skipping
 * stores `onboarded` and removes the mark.
 */

type StepId = "welcome" | "language" | "university" | "dates" | "budget" | "you" | "home" | "done";
const STEPS: StepId[] = ["welcome", "language", "university", "dates", "budget", "you", "home", "done"];
/** What each question is about, for "Change …" links on the summary. */
const STEP_NAMES: Partial<Record<StepId, string>> = {
  language: "language",
  university: "university",
  dates: "dates",
  budget: "budget",
  home: "kind of home",
};
/** The questions, for "Question 2 of 6" and the progress bar. */
const QUESTIONS: StepId[] = STEPS.filter((s) => s !== "welcome" && s !== "done");

const noop = () => () => {};
const isMarked = () => document.documentElement.hasAttribute(ONBOARDING_ATTR);

function useWide() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(min-width: 720px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(min-width: 720px)").matches,
    () => true,
  );
}

export interface OnboardingProps {
  /** Homes in the region currently loaded (follows the chosen university once its feed arrives). */
  listings: Listing[];
  now: string;
  initialSearch: SearchCriteria;
  /** The chosen university's region is still loading. */
  loading: boolean;
  /** The feed is still collecting its first homes. */
  collecting: boolean;
}

export function Onboarding(props: OnboardingProps) {
  const marked = useSyncExternalStore(noop, isMarked, () => false);
  const [closed, setClosed] = useState(false);
  if (!marked || closed) return null;
  return createPortal(<OnboardingFlow {...props} onClose={() => setClosed(true)} />, document.body);
}

function OnboardingFlow({ listings, now, initialSearch, loading, collecting, onClose }: OnboardingProps & { onClose: () => void }) {
  const [criteria, setCriteria] = usePersisted<SearchCriteria>("search", initialSearch);
  const [storedFilters, setFilters] = usePersisted<Filters>("filters", EMPTY_FILTERS);
  const filters = useMemo(() => ({ ...EMPTY_FILTERS, ...storedFilters }), [storedFilters]);
  const [, setOnboarded] = usePersisted("onboarded", false);
  const [step, setStep] = useState<StepId>("welcome");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [speaksDutch, setSpeaksDutch] = useState<boolean | null>(
    storedFilters.nonDutch === true ? false : null,
  );
  const [leaving, setLeaving] = useState(false);
  /** Came here with "Change" from the summary: Continue goes straight back to it. */
  const [editing, setEditing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wide = useWide();

  const university = universityById(criteria.university);
  const index = STEPS.indexOf(step);
  const question = QUESTIONS.indexOf(step);
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters({ ...filters, [key]: value });

  const go = (to: StepId) => {
    setDirection(STEPS.indexOf(to) >= index ? 1 : -1);
    setStep(to);
  };
  const next = () => {
    if (editing) {
      setEditing(false);
      go("done");
    } else go(STEPS[Math.min(index + 1, STEPS.length - 1)]);
  };
  const back = () => go(STEPS[Math.max(index - 1, 0)]);

  const finish = () => {
    setOnboarded(true);
    setLeaving(true);
    window.setTimeout(() => {
      document.documentElement.removeAttribute(ONBOARDING_ATTR);
      // `?onboarding` forces a replay: drop it so a reload doesn't start over.
      const url = new URL(window.location.href);
      if (url.searchParams.has("onboarding")) {
        url.searchParams.delete("onboarding");
        window.history.replaceState(window.history.state, "", url);
      }
      window.scrollTo(0, 0);
      onClose();
    }, 260);
  };

  // The page underneath must not scroll while the overlay is up.
  useEffect(() => {
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = previous;
    };
  }, []);

  // Each step is a new screen: move focus (and screen readers) to its question.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const chooseLanguage = (dutch: boolean) => {
    setSpeaksDutch(dutch);
    setFilters({ ...filters, nonDutch: !dutch });
    window.setTimeout(next, 220);
  };

  /* -------- live result count for the last screen -------- */
  const counts = useMemo(() => {
    const perM2 = median(listings.map((l) => (l.costs.rent + (l.costs.serviceCosts ?? 0)) / Math.max(1, l.sizeM2)));
    let fit = 0;
    let check = 0;
    for (const listing of listings) {
      const view = viewListing(listing, criteria, university, now, perM2);
      if (view.status === "outside" || !passesFilters(view, filters)) continue;
      if (view.status === "match") fit += 1;
      else check += 1;
    }
    return { fit, check };
  }, [listings, criteria, university, now, filters]);

  const panelProps = { criteria, onChange: setCriteria, listings, now };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hw-ob-title"
      data-leaving={leaving ? "" : undefined}
      className="hw-onboarding fixed inset-0 z-[100] flex flex-col overflow-y-auto overscroll-contain bg-canvas"
    >
      <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between gap-4 bg-canvas px-5 sm:h-20 sm:px-8">
        <Logo />
        {step !== "done" && (
          <button
            type="button"
            onClick={finish}
            className="press h-9 rounded-[var(--radius-ctl)] px-3.5 text-[14px] font-semibold text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          >
            Skip
          </button>
        )}
        <Progress value={index / (STEPS.length - 1)} question={question} />
      </header>

      <main className="flex flex-1 justify-center px-5 sm:px-8">
        <div
          key={step}
          data-direction={direction === 1 ? "forward" : "back"}
          className={cn("hw-ob-step w-full pt-6 pb-10 sm:pt-12", step === "university" || step === "dates" ? "max-w-[760px]" : "max-w-[620px]")}
        >
          {step === "welcome" && (
            <Welcome
              headingRef={headingRef}
              homes={loading ? null : listings.length}
              city={university.city}
              onStart={next}
              onSkip={finish}
            />
          )}

          {step === "language" && (
            <>
              <Question ref={headingRef} index={question} title="Do you speak Dutch?">
                Some houses only look for Dutch-speaking housemates. If that’s not you, we’ll keep those ads out of your way.
              </Question>
              <div role="radiogroup" aria-label="Do you speak Dutch?" className="mt-8 grid gap-3">
                <OptionCard
                  icon={ChatsCircleIcon}
                  title="Yes, I speak Dutch"
                  text="Ja, ik spreek Nederlands. You’ll see every ad, including Dutch-speaking houses."
                  selected={speaksDutch === true}
                  onClick={() => chooseLanguage(true)}
                />
                <OptionCard
                  icon={GlobeHemisphereWestIcon}
                  title="No, I’m international"
                  text="We’ll hide ads written in Dutch or meant for Dutch speakers only, and point out what internationals need, like registering your address."
                  selected={speaksDutch === false}
                  onClick={() => chooseLanguage(false)}
                />
              </div>
            </>
          )}

          {step === "university" && (
            <>
              <Question ref={headingRef} index={question} title="Where do you study?">
                We show homes around your campus and work out how long the ride is from each one.
              </Question>
              <div className="mt-8">
                <UniversityPanel {...panelProps} onAdvance={next} />
              </div>
            </>
          )}

          {step === "dates" && (
            <>
              <Question ref={headingRef} index={question} title="When do you need a place?">
                Pick when you’d like to move in, then when you’d move out. Not sure yet? Just continue, we’ll show
                everything.
              </Question>
              <div className="mt-8">
                <AvailabilityPanel {...panelProps} months={wide ? 2 : 1} />
              </div>
            </>
          )}

          {step === "budget" && (
            <>
              <Question ref={headingRef} index={question} title="What can you spend a month?">
                Rent plus bills. The bars show what homes near {university.short} cost right now.
              </Question>
              <div className="mt-8">
                <BudgetPanel {...panelProps} />
              </div>
            </>
          )}

          {step === "you" && (
            <>
              <Question ref={headingRef} index={question} title="Tell us a bit about you">
                Plenty of ads are only for certain people. We’ll hide the ones that rule you out, and keep the ones that
                don’t say.
              </Question>
              <h2 className="mt-8 mb-3 text-[15px] font-semibold">I’m a…</h2>
              <div role="radiogroup" aria-label="I'm a" className="grid grid-cols-2 gap-3">
                {TENANTS.map((t) => (
                  <OptionCard
                    key={t.value}
                    compact
                    icon={t.icon}
                    title={t.label}
                    selected={filters.tenant === t.value}
                    onClick={() => setFilter("tenant", filters.tenant === t.value ? null : t.value)}
                  />
                ))}
              </div>
              <h2 className="mt-8 mb-3 text-[15px] font-semibold">Bringing anyone along?</h2>
              <div className="grid grid-cols-2 gap-3">
                <OptionCard
                  compact
                  multi
                  icon={UsersIcon}
                  title="My partner"
                  selected={filters.couples}
                  onClick={() => setFilter("couples", !filters.couples)}
                />
                <OptionCard
                  compact
                  multi
                  icon={PawPrintIcon}
                  title="A pet"
                  selected={filters.pets}
                  onClick={() => setFilter("pets", !filters.pets)}
                />
              </div>
            </>
          )}

          {step === "home" && (
            <>
              <Question ref={headingRef} index={question} title="What kind of place?">
                Pick as many as you like. Leave them all off to see everything.
              </Question>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {KINDS.map((k) => {
                  const on = filters.kinds.includes(k.value);
                  return (
                    <OptionCard
                      key={k.value}
                      multi
                      stacked
                      icon={k.icon}
                      title={k.label}
                      text={k.text}
                      selected={on}
                      onClick={() =>
                        setFilter("kinds", on ? filters.kinds.filter((x) => x !== k.value) : [...filters.kinds, k.value])
                      }
                    />
                  );
                })}
              </div>
              <h2 className="mt-8 mb-3 text-[15px] font-semibold">Must-haves</h2>
              <div className="grid gap-3">
                <OptionCard
                  multi
                  icon={IdentificationCardIcon}
                  title="I need to register at the address"
                  text={
                    speaksDutch === false
                      ? "Recommended if you’re new here: you need a registered address to get a BSN, for a job, a bank account and healthcare. Ads that don’t mention registration are hidden too."
                      : "Needed for the uitwonende beurs from DUO. Ads that don’t mention registration are hidden too."
                  }
                  selected={filters.registrationOnly}
                  onClick={() => setFilter("registrationOnly", !filters.registrationOnly)}
                />
                <OptionCard
                  multi
                  icon={ListChecksIcon}
                  title="Bills included"
                  text="Only homes where gas, water, electricity and internet are part of the rent."
                  selected={filters.billsIncludedOnly}
                  onClick={() => setFilter("billsIncludedOnly", !filters.billsIncludedOnly)}
                />
              </div>
            </>
          )}

          {step === "done" && (
            <Done
              headingRef={headingRef}
              university={`${university.short}`}
              city={university.city}
              counts={counts}
              loading={loading}
              collecting={collecting}
              rows={[
                { label: "Language", value: speaksDutch === null ? "Not answered" : speaksDutch ? "Speaks Dutch" : "International", step: "language" },
                { label: "Studying at", value: university.short, step: "university" },
                { label: "When", value: availabilitySummary(criteria, now), step: "dates" },
                { label: "Budget", value: budgetSummary(criteria.budget), step: "budget" },
                { label: "Home", value: homeSummary(filters), step: "home" },
              ]}
              onEdit={(to) => {
                setEditing(true);
                go(to);
              }}
              onFinish={finish}
            />
          )}
        </div>
      </main>

      {question >= 0 && (
        <footer className="sticky bottom-0 z-10 shrink-0 border-t border-line-soft bg-canvas">
          <div className="mx-auto flex h-[72px] max-w-[760px] items-center justify-between gap-3 px-5 sm:px-8">
            <button
              type="button"
              onClick={back}
              className="press inline-flex h-11 items-center gap-1.5 rounded-[var(--radius-ctl)] px-3 text-[15px] font-semibold transition-colors hover:bg-hover"
            >
              <ArrowLeftIcon size={16} weight="bold" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              onClick={next}
              className="hw-btn hw-btn-primary h-12 px-6 text-[15px]"
            >
              {editing ? "Done" : question === QUESTIONS.length - 1 ? "See my homes" : "Continue"}
              <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Screens                                                              */
/* ------------------------------------------------------------------ */

function Welcome({
  headingRef,
  homes,
  city,
  onStart,
  onSkip,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  homes: number | null;
  city: string;
  onStart: () => void;
  onSkip: () => void;
}) {
  return (
    <div className="flex min-h-[calc(100dvh/var(--ob-zoom,1)-12rem)] flex-col justify-center">
      <p className="hw-ob-item text-[15px] font-semibold text-ink-2" style={{ "--i": 0 } as React.CSSProperties}>
        Hi, welcome to Housewatch 👋
      </p>
      <h1
        id="hw-ob-title"
        ref={headingRef}
        tabIndex={-1}
        className="hw-ob-item mt-3 text-[38px] leading-[1.04] font-bold tracking-[-0.04em] sm:text-[60px]"
        style={{ "--i": 1, outline: "none" } as React.CSSProperties}
      >
        Find a <span className="hw-mark">student home</span> without the twelve open tabs.
      </h1>
      <p
        className="hw-ob-item mt-5 max-w-[52ch] text-[17px] leading-7 text-ink-2"
        style={{ "--i": 2 } as React.CSSProperties}
      >
        We read Kamernet, HousingAnywhere, DUWO and local agents every 15 minutes and put every room near your campus in
        one place. Answer six quick questions and we’ll only show you what fits.
      </p>

      <ul className="hw-ob-item mt-7 grid gap-2 sm:mt-8 sm:grid-cols-3 sm:gap-3" style={{ "--i": 3 } as React.CSSProperties}>
        <Perk icon={ListChecksIcon} title="Checked for you" text="Budget, dates and who can apply, read from every ad." />
        <Perk icon={BicycleIcon} title="Real travel times" text="Bike, walk and public transport to your campus." />
        <Perk icon={CheckIcon} title="Nothing to sign up for" text="Your answers stay on this device." />
      </ul>

      <div
        className="hw-ob-item sticky bottom-0 -mx-5 mt-8 flex flex-wrap items-center gap-x-5 gap-y-1 bg-canvas px-5 pt-3 pb-5 sm:static sm:mx-0 sm:mt-10 sm:gap-y-3 sm:p-0"
        style={{ "--i": 4 } as React.CSSProperties}
      >
        <button
          type="button"
          onClick={onStart}
          className="hw-btn hw-btn-primary h-14 w-full px-8 text-[16px] sm:w-auto"
        >
          Let’s go
          <ArrowRightIcon size={18} weight="bold" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="h-11 w-full text-[15px] font-semibold text-ink-2 underline-offset-4 hover:text-ink hover:underline sm:w-auto"
        >
          Skip, just let me browse
        </button>
      </div>
      {homes !== null && homes > 0 && (
        <p className="hw-ob-item tabular mt-6 text-[14px] text-ink-2" style={{ "--i": 5 } as React.CSSProperties}>
          {homes} homes around {city} right now.
        </p>
      )}
    </div>
  );
}

function Done({
  headingRef,
  university,
  city,
  counts,
  loading,
  collecting,
  rows,
  onEdit,
  onFinish,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  university: string;
  city: string;
  counts: { fit: number; check: number };
  loading: boolean;
  collecting: boolean;
  rows: Array<{ label: string; value: string; step: StepId }>;
  onEdit: (step: StepId) => void;
  onFinish: () => void;
}) {
  const total = counts.fit + counts.check;
  return (
    <div className="flex min-h-[calc(100dvh/var(--ob-zoom,1)-12rem)] flex-col justify-center">
      <span
        className="hw-ob-item grid size-12 place-items-center rounded-xl bg-accent text-white shadow-[var(--shadow-lift-accent)]"
        style={{ "--i": 0 } as React.CSSProperties}
      >
        <CheckIcon size={22} weight="bold" aria-hidden="true" />
      </span>
      <h1
        id="hw-ob-title"
        ref={headingRef}
        tabIndex={-1}
        className="hw-ob-item mt-6 text-[38px] leading-[1.08] font-bold tracking-[-0.035em] sm:text-[48px]"
        style={{ "--i": 1, outline: "none" } as React.CSSProperties}
      >
        You’re <span className="hw-mark">all set</span>.
      </h1>
      <p className="hw-ob-item mt-3 text-[17px] leading-7 text-ink-2" style={{ "--i": 2 } as React.CSSProperties} aria-live="polite">
        {loading ? (
          <>Loading homes near {university}…</>
        ) : total > 0 && counts.fit === 0 ? (
          <>
            <span className="tabular font-semibold text-ink">{counts.check}</span>{" "}
            {counts.check === 1 ? "home" : "homes"} near {university} could fit. Each just needs a detail confirmed with the
            advertiser.
          </>
        ) : total > 0 ? (
          <>
            <span className="tabular font-semibold text-ink">
              <NumberFlow value={counts.fit} />
            </span>{" "}
            {counts.fit === 1 ? "home fits" : "homes fit"} your search near {university}
            {counts.check > 0 && <>, and {counts.check} more just need a detail confirmed</>}.
          </>
        ) : collecting ? (
          <>We’re still collecting the first homes around {city}. They’ll show up within about 15 minutes.</>
        ) : (
          <>Nothing fits every answer right now. New homes come in every 15 minutes, and you can loosen your search any time.</>
        )}
      </p>

      <dl
        className="hw-ob-item mt-8 divide-y divide-line rounded-[var(--radius-card)] bg-surface shadow-[inset_0_0_0_1px_var(--color-line)]"
        style={{ "--i": 3 } as React.CSSProperties}
      >
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-4 px-5 py-3.5">
            <dt className="w-28 shrink-0 text-[14px] text-ink-2">{row.label}</dt>
            <dd className="tabular min-w-0 flex-1 truncate text-[15px] font-medium">{row.value}</dd>
            <button
              type="button"
              onClick={() => onEdit(row.step)}
              className="shrink-0 rounded-lg px-2 py-1 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-soft"
              aria-label={`Change ${STEP_NAMES[row.step]}`}
            >
              Change
            </button>
          </div>
        ))}
      </dl>

      <div className="hw-ob-item mt-10" style={{ "--i": 4 } as React.CSSProperties}>
        <button
          type="button"
          onClick={onFinish}
          className="hw-btn hw-btn-primary h-14 px-8 text-[16px]"
        >
          Show my homes
          <ArrowRightIcon size={18} weight="bold" aria-hidden="true" />
        </button>
        <p className="mt-4 text-[14px] text-ink-2">You can change all of this later from the search bar and filters.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                               */
/* ------------------------------------------------------------------ */

/** Full-width bar along the bottom of the header: empty on the welcome, full on the summary. */
function Progress({ value, question }: { value: number; question: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Onboarding progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={question >= 0 ? `Question ${question + 1} of ${QUESTIONS.length}` : value === 1 ? "Done" : "Not started"}
      className="absolute inset-x-0 bottom-0 h-1.5 bg-line-soft"
    >
      <div
        className="h-full origin-left bg-accent transition-transform duration-700 ease-[var(--ease-out)]"
        style={{ transform: `scaleX(${value})` }}
      />
    </div>
  );
}

function Question({
  ref,
  index,
  title,
  children,
}: {
  ref: React.Ref<HTMLHeadingElement>;
  index: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="hw-ob-item tabular text-[14px] font-semibold text-accent-ink" style={{ "--i": 0 } as React.CSSProperties}>
        Question {index + 1} of {QUESTIONS.length}
      </p>
      <h1
        id="hw-ob-title"
        ref={ref}
        tabIndex={-1}
        className="hw-ob-item mt-2 text-[32px] leading-[1.08] font-bold tracking-[-0.035em] sm:text-[42px]"
        style={{ "--i": 1, outline: "none" } as React.CSSProperties}
      >
        {title}
      </h1>
      <p className="hw-ob-item mt-3 max-w-[56ch] text-[16px] leading-6 text-ink-2" style={{ "--i": 2 } as React.CSSProperties}>
        {children}
      </p>
    </div>
  );
}

function OptionCard({
  icon: IconCmp,
  title,
  text,
  selected,
  onClick,
  multi = false,
  compact = false,
  stacked = false,
}: {
  icon: Icon;
  title: string;
  text?: string;
  selected: boolean;
  onClick: () => void;
  /** Checkbox semantics (several can be on) instead of a radio. */
  multi?: boolean;
  compact?: boolean;
  /** Icon above the text (narrow grid columns). */
  stacked?: boolean;
}) {
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        "relative flex w-full gap-4 rounded-[var(--radius-card)] text-left transition-[box-shadow,background-color,translate] duration-150 ease-[var(--ease-out)] active:translate-x-px active:translate-y-px",
        stacked ? "items-center p-5 sm:flex-col sm:items-start" : "items-center",
        compact ? "p-4" : !stacked && "p-5",
        selected
          ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--color-accent),3px_3px_0_var(--color-accent-deep)]"
          : "bg-surface shadow-[inset_0_0_0_1px_var(--color-line),3px_3px_0_rgb(30_27_24/0.08)] [@media(hover:hover)]:hover:shadow-[inset_0_0_0_1px_var(--color-ink-3),3px_3px_0_rgb(30_27_24/0.14)]",
      )}
    >
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-xl transition-colors duration-150",
          compact ? "size-10" : "size-12",
          selected ? "bg-accent text-white" : "bg-accent-soft text-accent-ink",
        )}
      >
        <IconCmp size={compact ? 20 : 22} weight="duotone" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{title}</span>
        {text && <span className="mt-1 block text-[14px] leading-5 text-ink-2">{text}</span>}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-6 shrink-0 place-items-center transition-colors duration-150",
          multi ? "rounded-md" : "rounded-full",
          stacked && "sm:absolute sm:top-5 sm:right-5",
          selected ? "bg-accent text-white" : "bg-surface shadow-[inset_0_0_0_1.5px_var(--color-line)]",
        )}
      >
        {selected && <CheckIcon size={13} weight="bold" />}
      </span>
    </button>
  );
}

function Perk({ icon: IconCmp, title, text }: { icon: Icon; title: string; text: string }) {
  return (
    <li className="flex gap-3 rounded-[var(--radius-card)] bg-surface p-3.5 shadow-[inset_0_0_0_1px_var(--color-line)] sm:block sm:p-4">
      <IconCmp size={24} weight="duotone" aria-hidden="true" className="shrink-0 text-accent" />
      <div>
        <p className="text-[15px] font-semibold sm:mt-3">{title}</p>
        <p className="mt-0.5 text-[14px] leading-5 text-ink-2 sm:mt-1">{text}</p>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */

const TENANTS: Array<{ value: TenantKind; label: string; icon: Icon }> = [
  { value: "bsc", label: "Bachelor’s student", icon: StudentIcon },
  { value: "msc", label: "Master’s student", icon: GraduationCapIcon },
  { value: "phd", label: "PhD candidate", icon: MicroscopeIcon },
  { value: "professional", label: "Working", icon: BriefcaseIcon },
];

const KINDS: Array<{ value: ListingKind; label: string; plural: string; text: string; icon: Icon }> = [
  { value: "room", label: "A room", plural: "Rooms", text: "Your own room, sharing the kitchen and bathroom.", icon: BedIcon },
  { value: "studio", label: "A studio", plural: "Studios", text: "One room with its own kitchen and bathroom.", icon: DoorOpenIcon },
  { value: "apartment", label: "An apartment", plural: "Apartments", text: "Separate bedroom(s), all to yourself or to share.", icon: BuildingsIcon },
];

function homeSummary(f: Filters) {
  const kinds = f.kinds.length === 0 || f.kinds.length === KINDS.length
    ? "Any type"
    : KINDS.filter((k) => f.kinds.includes(k.value)).map((k) => k.plural).join(", ");
  const extras = [f.registrationOnly && "registration possible", f.billsIncludedOnly && "bills included"].filter(Boolean);
  return extras.length ? `${kinds} · ${extras.join(", ")}` : kinds;
}
