"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SHAPES, SHAPE_IDS, shapeLabel, type Shape } from "@/lib/shapes";
import { Button, cn } from "./ui";

const OPTIONS: (Shape | null)[] = [null, ...SHAPE_IDS];

/** Picks the shape of the next picture. The menu opens above the nearest positioned parent. */
export function ShapePicker({
  shape,
  onPick,
  sample,
}: {
  shape: Shape | null;
  onPick: (shape: Shape | null) => void;
  /** Sample pictures are fixed files, so the shape can't change them. */
  sample: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** The height there is for the menu while it's open. */
  const [room, setRoom] = useState<number | null>(null);
  const open = room !== null;

  const toggle = () => {
    const top = rootRef.current?.offsetParent?.getBoundingClientRect().top ?? window.innerHeight;
    setRoom(open ? null : top - 16);
  };
  const close = () => {
    setRoom(null);
    buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
    const closeOutside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setRoom(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") return setRoom(null);
    if (e.key === "Escape") {
      // Only the menu closes, not the panels behind it.
      e.stopPropagation();
      return close();
    }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items.at(next % items.length)?.focus();
  };

  return (
    <div ref={rootRef}>
      <Button
        ref={buttonRef}
        variant="ghost"
        className="h-12 px-3.5"
        aria-label={`Shape: ${shapeLabel(shape)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Picture shape"
        onClick={toggle}
      >
        <ShapeIcon shape={shape} />
        <span className="max-sm:hidden">{shapeLabel(shape)}</span>
      </Button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Picture shape"
          onKeyDown={onMenuKey}
          style={{ maxHeight: room }}
          className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-80 overflow-y-auto rounded-[28px] bg-panel p-2 shadow-lg shadow-black/40"
        >
          {OPTIONS.map((option) => (
            <button
              key={option ?? "auto"}
              type="button"
              role="menuitemradio"
              aria-checked={option === shape}
              tabIndex={-1}
              onClick={() => {
                onPick(option);
                close();
              }}
              className={cn(
                "flex w-full cursor-pointer items-center gap-3.5 rounded-[20px] px-3.5 py-2 text-left text-[15px] leading-snug transition hover:bg-foreground/10",
                option === shape && "bg-foreground/[0.08]",
              )}
            >
              <ShapeIcon shape={option} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{shapeLabel(option)}</span>
                <span className="block text-muted-foreground">
                  {option ? SHAPES[option].use : "Goes by your description"}
                </span>
              </span>
              {option === shape ? <Check aria-hidden className="h-5 w-5 shrink-0" /> : null}
            </button>
          ))}
          {sample ? (
            <p className="px-3.5 pt-2 pb-1.5 text-[15px] text-muted-foreground">
              Sample pictures keep their own shape.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** An outline in the shape's proportions, dashed for Auto. */
export function ShapeIcon({ shape, className }: { shape: Shape | null; className?: string }) {
  const [w, h] = shape ? shape.split(":").map(Number) : [1, 1];
  const scale = (shape === null || shape === "1:1" ? 15 : 18) / Math.max(w, h);
  const [width, height] = [w * scale, h * scale];
  return (
    <svg
      viewBox="0 0 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeDasharray={shape ? undefined : "3 2.4"}
      aria-hidden
      className={cn("h-[22px] w-[22px] shrink-0", className)}
    >
      <rect x={11 - width / 2} y={11 - height / 2} width={width} height={height} rx="2.5" />
    </svg>
  );
}
