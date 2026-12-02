"use client";

import {
  ArrowCounterClockwiseIcon,
  BicycleIcon,
  BusIcon,
  CaretLeftIcon,
  CaretRightIcon,
  HeartIcon,
  PersonSimpleWalkIcon,
} from "@phosphor-icons/react";
import useEmblaCarousel from "embla-carousel-react";
import Image from "next/image";
import { memo, useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { cursorStore, hoverStore, pointerIntent, useIsCursor } from "@/lib/hover-store";
import { formatDay, formatEUR, formatMonths, isAvailableNow } from "@/lib/listings/format";
import { outsideReason, type ListingView } from "@/lib/listings/match";
import type { CommuteMode } from "@/lib/listings/query";
import { minutesText, secondaryMode, transfersText } from "@/lib/listings/travel-text";
import type { Listing } from "@/lib/listings/types";

export const KIND_LABEL: Record<Listing["kind"], string> = {
  room: "Room",
  studio: "Studio",
  apartment: "Apartment",
};

export function availabilityLabel(listing: Listing, now: string) {
  const from = listing.tenancy.availableFrom;
  return isAvailableNow(from, now) ? "Available now" : `From ${formatDay(from, now)}`;
}

export function termLabel(listing: Listing) {
  const { minMonths, maxMonths } = listing.tenancy;
  if (maxMonths === "indefinite") return minMonths ? `min. ${formatMonths(minMonths)}` : "open-ended";
  if (typeof maxMonths === "number") return `up to ${formatMonths(maxMonths)}`;
  if (minMonths) return `min. ${formatMonths(minMonths)}`;
  return "term not stated";
}

/** The bills line inside the card's price block, short enough for the narrow column. */
function shortBills(view: ListingView) {
  if (view.listing.costs.billsIncluded) return "bills incl.";
  return view.totalComplete ? "est. bills incl." : "+ utilities";
}

export function billsLabel(view: ListingView) {
  if (view.listing.costs.billsIncluded) return "bills incl.";
  return view.totalComplete ? "est. bills incl." : "excl. utilities";
}

/** The sun-yellow tag on the photo: news worth a glance. */
function newsFor(view: ListingView): string | null {
  if (view.priceDropped) return "Price dropped";
  if (view.isNew) return "Just listed";
  return null;
}

/** How the home sits against the search, as a tinted chip under the text. */
function fitFor(view: ListingView, now: string): { label: string; tone: "fit" | "check" | "outside" } | null {
  if (view.status === "outside") {
    const reason = outsideReason(view);
    if (!reason) return null;
    return {
      label: reason.key === "moveIn" ? availabilityLabel(view.listing, now) : reason.label,
      tone: "outside",
    };
  }
  if (view.toConfirm > 0) return { label: `${view.toConfirm} to confirm`, tone: "check" };
  return { label: "Fits your search", tone: "fit" };
}

const FIT_TONE = {
  fit: "bg-fit-soft text-fit",
  check: "bg-check-soft text-check",
  outside: "bg-subtle text-ink-2",
} as const;

/** Score badge: a soft blue square with the number in the display face. */
export function ScoreChip({ value, className }: { value: number; className?: string }) {
  return (
    <span
      title="Overall score out of 10"
      className={cn(
        "tabular inline-flex h-6 min-w-[34px] items-center justify-center rounded-[7px] bg-accent-soft px-1.5 font-display text-[13px] font-bold text-accent-ink",
        className,
      )}
    >
      {value.toFixed(1)}
    </span>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Unsaved: a light outline heart that reads on any photo. Saved: an ink heart on a white disc,
 * unmistakable at a glance. The switch pops once (CSS), nothing else moves.
 */
export function SaveHeart({ saved, size = 24 }: { saved: boolean; size?: number }) {
  if (saved) {
    return (
      <span
        className="hw-pop grid place-items-center rounded-full bg-surface shadow-[2px_2px_0_rgb(30_27_24/0.25)]"
        style={{ width: size + 8, height: size + 8 }}
      >
        <HeartIcon size={size * 0.72} weight="fill" className="text-accent" />
      </span>
    );
  }
  return (
    <span className="relative block" style={{ width: size, height: size }}>
      <HeartIcon size={size} weight="fill" className="absolute inset-0 text-black/40" />
      <HeartIcon size={size} weight="bold" className="absolute inset-0 text-white" />
    </span>
  );
}

/* ------------------------------------------------------------------ */

interface PhotoFrameProps {
  listing: Listing;
  index: number;
  onIndexChange: (i: number) => void;
  onOpen: () => void;
  priority: boolean;
}

/** The photo frame is also the element that morphs into the detail hero (see lib/view-transition). */
function PhotoFrame({ listing, index, onIndexChange, onOpen, priority }: PhotoFrameProps) {
  // The carousel only starts the first time someone reaches for this card (hover, touch, focus):
  // 22 idle carousels at load or after a filter change are pure main-thread cost.
  const [live, setLive] = useState(index > 0);
  if (index > 0 && !live) setLive(true); // a photo was chosen elsewhere (detail view)
  const [emblaRef, embla] = useEmblaCarousel({
    duration: 22,
    startIndex: index,
    active: live,
  });
  const [visited, setVisited] = useState(() => new Set([index, index + 1]));
  const photos = listing.photos;

  useEffect(() => {
    if (!embla) return;
    const onSelect = () => {
      const i = embla.selectedScrollSnap();
      setVisited((prev) => (prev.has(i) && prev.has(i + 1) ? prev : new Set([...prev, i, i + 1])));
      onIndexChange(i);
    };
    embla.on("select", onSelect);
    return () => {
      embla.off("select", onSelect);
    };
  }, [embla, onIndexChange]);

  // Follow index changes made elsewhere (e.g. browsing photos in the detail view).
  useEffect(() => {
    if (embla && embla.selectedScrollSnap() !== index) embla.scrollTo(index, true);
  }, [embla, index]);

  const go = useCallback(
    (dir: -1 | 1) => (e: React.MouseEvent) => {
      e.stopPropagation();
      if (dir === 1) embla?.scrollNext();
      else embla?.scrollPrev();
    },
    [embla],
  );

  const dots = Math.min(photos.length, 5);
  const dotIndex = Math.min(index, dots - 1);

  return (
    <div
      data-photo={listing.id}
      onPointerEnter={() => setLive(true)}
      onTouchStart={() => setLive(true)}
      onFocusCapture={() => setLive(true)}
      className="relative aspect-[4/3] overflow-hidden rounded-xl bg-hover @[440px]/card:aspect-auto @[440px]/card:h-full @[440px]/card:min-h-[176px]"
    >
      <div ref={emblaRef} className="h-full cursor-pointer overflow-hidden" onClick={onOpen}>
        <div className="flex h-full touch-pan-y">
          {photos.map((photo, i) => (
            <div key={photo.src} className="relative h-full min-w-0 flex-[0_0_100%]">
              {visited.has(i) && (
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  draggable={false}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 380px"
                  quality={72}
                  preload={priority && i === 0}
                  placeholder={photo.blur ? "blur" : "empty"}
                  blurDataURL={photo.blur}
                  className="object-cover select-none"
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Arrows only for precise pointers; touch users swipe. */}
      <div className="pointer-events-none absolute inset-x-3 top-1/2 hidden -translate-y-1/2 justify-between [@media(hover:hover)_and_(pointer:fine)]:flex">
        {(
          [
            [-1, CaretLeftIcon, "Previous photo", index > 0],
            [1, CaretRightIcon, "Next photo", index < photos.length - 1],
          ] as const
        ).map(([dir, Icon, label, enabled]) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            tabIndex={-1}
            onClick={go(dir)}
            className={cn(
              "press grid size-8 place-items-center rounded-[9px] bg-surface/95 shadow-[var(--shadow-lift)] transition-opacity duration-150 hover:bg-surface",
              enabled ? "pointer-events-auto opacity-0 group-hover:opacity-100" : "invisible",
            )}
          >
            <Icon size={12} weight="bold" />
          </button>
        ))}
      </div>

      {dots > 1 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center gap-[5px]"
        >
          {Array.from({ length: dots }, (_, i) => (
            <span
              key={i}
              className={cn(
                "size-1.5 rounded-full bg-white transition-[opacity,scale] duration-200",
                i === dotIndex ? "opacity-100" : "scale-[0.8] opacity-60",
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export interface ListingCardProps {
  view: ListingView;
  now: string;
  saved: boolean;
  photoIndex: number;
  priority: boolean;
  onToggleSave: (id: string) => void;
  onOpen: (id: string) => void;
  onPhotoIndex: (id: string, i: number) => void;
  /** Passed list: show Restore instead of the heart. */
  onRestore?: (id: string) => void;
  /** The way you travel (the commute filter): shown first, with a second mode underneath. */
  commute?: CommuteMode;
}

const MODE_ICON = { bike: BicycleIcon, transit: BusIcon, walk: PersonSimpleWalkIcon } as const;
const MODE_WORD = { bike: "by bike", transit: "by public transport", walk: "on foot" } as const;

export const ListingCard = memo(function ListingCard({
  view,
  now,
  saved,
  photoIndex,
  priority,
  onToggleSave,
  onOpen,
  onPhotoIndex,
  onRestore,
  commute = "bike",
}: ListingCardProps) {
  const { listing, travel } = view;
  const second = secondaryMode(commute);
  const MainIcon = MODE_ICON[commute];
  const SecondIcon = MODE_ICON[second];
  const mainText = minutesText(travel, commute);
  // The address's "≈" is already on the first line; the second keeps it only for an estimated transit time.
  const secondText = minutesText({ ...travel, approximate: false }, second);
  const changes = commute === "transit" ? transfersText(travel.transfers) : null;
  const news = newsFor(view);
  const fit = fitFor(view, now);
  const open = useCallback(() => onOpen(listing.id), [onOpen, listing.id]);
  const setIndex = useCallback((i: number) => onPhotoIndex(listing.id, i), [onPhotoIndex, listing.id]);
  const isCursor = useIsCursor(listing.id);
  const previousTotal =
    view.priceDropped && listing.costs.previousRent
      ? view.total + (listing.costs.previousRent - listing.costs.rent)
      : null;

  return (
    // A row: photo on the left, the facts you compare on the right. Narrow (a phone, or the column
    // beside the map) it stacks, photo on top. The card is its own container, so it decides.
    <article
      data-cursor={isCursor || undefined}
      className={cn(
        "group @container/card relative h-full rounded-[var(--radius-card)] bg-surface p-2 shadow-[inset_0_0_0_1px_var(--color-line)]",
        "transition-[box-shadow,translate] duration-200 ease-[var(--ease-out)]",
        "[@media(hover:hover)]:hover:-translate-x-px [@media(hover:hover)]:hover:-translate-y-px",
        "[@media(hover:hover)]:hover:shadow-[inset_0_0_0_1px_var(--color-ink-3),3px_3px_0_rgb(30_27_24/0.12)]",
        "data-[cursor]:shadow-[inset_0_0_0_1.5px_var(--color-accent),3px_3px_0_var(--color-accent-deep)]",
      )}
      onPointerEnter={(e) => {
        // While triaging, ignore cards that merely slid under a still mouse (scroll, reflow).
        if (e.pointerType === "mouse" && (cursorStore.get() === null || pointerIntent())) hoverStore.set(listing.id);
      }}
      onPointerLeave={(e) => e.pointerType === "mouse" && hoverStore.set(null)}
    >
      <div className="flex h-full flex-col @[440px]/card:flex-row @[440px]/card:gap-4">
        <div className="relative shrink-0 @[440px]/card:w-[38%] @[760px]/card:w-[300px]">
          <PhotoFrame listing={listing} index={photoIndex} onIndexChange={setIndex} onOpen={open} priority={priority} />
          {news && (
            <span className="pointer-events-none absolute top-2 left-2 rounded-lg bg-sun px-2 py-1 text-[12px] leading-4 font-semibold text-ink">
              {news}
            </span>
          )}
        </div>

        <div className="hw-card-text flex min-w-0 flex-1 flex-col px-2 pt-3 pb-1 @[440px]/card:px-0 @[440px]/card:pt-1.5 @[440px]/card:pr-1.5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 truncate font-display text-[17px] leading-6 font-semibold tracking-[-0.015em]">
              <button
                type="button"
                onClick={open}
                className="block max-w-full truncate text-left outline-none after:absolute after:inset-0 after:rounded-[var(--radius-card)] after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-accent"
              >
                {KIND_LABEL[listing.kind]} in {listing.location.neighbourhood}
              </button>
            </h3>
            <ScoreChip value={view.scores.overall.value} className="shrink-0" />
          </div>
          <p className="truncate text-[14px] leading-5 text-ink-2">
            {listing.title} · {listing.sizeM2} m² · {termLabel(listing)}
          </p>

          {/* The three things everyone compares, as equal blocks. */}
          <dl className="mt-3 grid grid-cols-[1fr_1.4fr_1fr] gap-1.5">
            <div className="min-w-0 rounded-[10px] bg-subtle px-2 py-2 @[600px]/card:px-2.5">
              <dt className="sr-only">Price</dt>
              <dd className="flex items-baseline gap-1 truncate">
                {previousTotal !== null && <s className="tabular text-[12px] text-ink-3">{formatEUR(previousTotal)}</s>}
                <span className="tabular font-display text-[17px] leading-5 font-bold tracking-[-0.02em]">
                  {formatEUR(view.total)}
                </span>
              </dd>
              <dd className="mt-0.5 truncate text-[12px] leading-4 text-ink-2">{shortBills(view)}</dd>
            </div>
            <div className="min-w-0 rounded-[10px] bg-subtle px-2 py-2 @[600px]/card:px-2.5">
              <dt className="sr-only">To campus {MODE_WORD[commute]}</dt>
              <dd className="flex items-center gap-1 truncate text-[15px] leading-5 font-semibold">
                <MainIcon size={15} weight="duotone" className="shrink-0 text-accent" aria-hidden="true" />
                <span className="tabular">{mainText === null ? "No trip" : `${mainText} min`}</span>
              </dd>
              <dt className="sr-only">{MODE_WORD[second]}</dt>
              <dd className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] leading-4 text-ink-2">
                {changes && <span className="mr-0.5 shrink-0 font-semibold text-ink">{changes}</span>}
                <SecondIcon size={13} weight="bold" className="shrink-0" aria-hidden="true" />
                <span className="tabular truncate">{secondText === null ? "no trip" : `${secondText} min`}</span>
              </dd>
            </div>
            <div className="min-w-0 rounded-[10px] bg-subtle px-2 py-2 @[600px]/card:px-2.5">
              <dt className="sr-only">Move in</dt>
              <dd className="truncate text-[15px] leading-5 font-semibold">
                {isAvailableNow(listing.tenancy.availableFrom, now) ? "Now" : formatDay(listing.tenancy.availableFrom, now)}
              </dd>
              <dd className="mt-0.5 truncate text-[12px] leading-4 text-ink-2">
                {isAvailableNow(listing.tenancy.availableFrom, now) ? "available" : "move in"}
              </dd>
            </div>
          </dl>

          <div className="mt-auto flex items-center justify-between gap-2 pt-3">
            {fit ? (
              <span
                className={cn(
                  "min-w-0 truncate rounded-md px-2 py-1 text-[12px] leading-4 font-semibold",
                  FIT_TONE[fit.tone],
                )}
              >
                {fit.label}
              </span>
            ) : (
              <span />
            )}
            {onRestore ? (
              <button
                type="button"
                onClick={() => onRestore(listing.id)}
                className="hw-btn hw-btn-quiet relative z-10 h-9 shrink-0 gap-1.5 px-3 text-[13px]"
              >
                <ArrowCounterClockwiseIcon size={13} weight="bold" />
                Restore
              </button>
            ) : (
              <button
                type="button"
                aria-pressed={saved}
                aria-label={saved ? `Remove ${listing.title} from saved` : `Save ${listing.title}`}
                onClick={() => onToggleSave(listing.id)}
                className={cn(
                  "hw-btn relative z-10 h-9 shrink-0 gap-1.5 px-3 text-[13px]",
                  saved ? "bg-accent-soft text-accent-ink" : "hw-btn-quiet",
                )}
              >
                <HeartIcon
                  key={String(saved)}
                  size={15}
                  weight={saved ? "fill" : "bold"}
                  className={cn(saved && "hw-pop text-accent")}
                />
                {saved ? "Saved" : "Save"}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
});
