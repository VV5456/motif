"use client";

/* eslint-disable @next/next/no-img-element -- small static files and local previews */
import { useState } from "react";
import { Mark, cn } from "./ui";

/** Ideas to start from. Each picture is a real result, and `at` keeps its subject in view. */
const IDEAS = [
  { prompt: "An old book with a living map inside", image: "/mock/generic-2.jpg", at: "60% 50%" },
  {
    prompt: "A coffee cup by the window in the day, then a matching one at night",
    image: "/mock/night.jpg",
    at: "58% 60%",
  },
  { prompt: "A grilled cheese sandwich in a dark kitchen", image: "/mock/generic-1.jpg", at: "78% 75%" },
];

/** One picture fills the screen: an idea to start from, or the photo that was just added. */
export function StartScreen({
  photo,
  onIdea,
  menu,
  account,
  children,
}: {
  photo: string | null;
  onIdea: (prompt: string) => void;
  /** Opens the chat list, on the side it slides in from. */
  menu: React.ReactNode;
  account: React.ReactNode;
  /** The message box. */
  children: React.ReactNode;
}) {
  const [idea, setIdea] = useState(0);
  return (
    <div className="relative min-h-0 flex-1">
      <div aria-hidden className="absolute inset-0 overflow-hidden">
        {IDEAS.map((x, i) => (
          <Backdrop key={x.image} src={x.image} at={x.at} shown={!photo && i === idea} />
        ))}
        {photo ? <Backdrop key={photo} src={photo} at="50% 50%" shown /> : null}
        {/* Photos can be bright anywhere, so they get more shade behind the words. */}
        <div
          className={cn(
            "absolute inset-0",
            photo
              ? "bg-[linear-gradient(90deg,rgb(8_9_10/.62),rgb(8_9_10/.2)_60%,transparent_85%),linear-gradient(0deg,rgb(8_9_10/.86),rgb(8_9_10/.3)_52%,rgb(8_9_10/.12))]"
              : "bg-[linear-gradient(90deg,rgb(8_9_10/.72),rgb(8_9_10/.28)_52%,transparent_78%),linear-gradient(0deg,rgb(8_9_10/.6),transparent_34%)]",
          )}
        />
        {/* On narrow screens the words sit on the subject itself. */}
        <div className="absolute inset-0 bg-[linear-gradient(0deg,rgb(8_9_10/.85)_15%,rgb(8_9_10/.62)_42%,transparent_62%)] lg:hidden" />
      </div>
      <div className="relative flex h-full flex-col justify-between gap-10 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-10 sm:pt-7 sm:pb-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-5">
            <span className="flex h-11 items-center gap-2.5 text-xl font-semibold tracking-tight">
              <Mark /> Motif
            </span>
            {menu}
          </div>
          <div className="flex gap-2">{account}</div>
        </header>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <div className="flex min-w-0 flex-col gap-6 sm:gap-8 lg:w-[640px]">
            <h1 className="text-[44px] leading-none font-medium tracking-[-0.035em] text-balance sm:text-7xl">
              {photo ? "What should change?" : "What do you want to make?"}
            </h1>
            <div>{children}</div>
          </div>
          {!photo ? (
            <nav aria-label="Ideas to start from" className="flex shrink-0 gap-3">
              {IDEAS.map((x, i) => (
                <button
                  key={x.image}
                  type="button"
                  aria-label={`Use this idea: ${x.prompt}`}
                  title={x.prompt}
                  aria-pressed={i === idea}
                  onClick={() => {
                    setIdea(i);
                    onIdea(x.prompt);
                  }}
                  className={cn(
                    "h-[104px] w-[104px] cursor-pointer overflow-hidden rounded-[20px] border-2 transition hover:border-foreground/60",
                    i === idea ? "border-foreground hover:border-foreground" : "border-transparent",
                  )}
                >
                  <img src={x.image} alt="" className="h-full w-full object-cover" style={{ objectPosition: x.at }} />
                </button>
              ))}
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Backdrop({ src, at, shown }: { src: string; at: string; shown: boolean }) {
  return (
    <img
      src={src}
      alt=""
      className={cn(
        "absolute inset-0 h-full w-full object-cover transition-opacity duration-500 motion-reduce:transition-none",
        !shown && "opacity-0",
      )}
      style={{ objectPosition: at }}
    />
  );
}
