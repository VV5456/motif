"use client";

import { Download, MessageSquare, Pencil } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { downloadUrl, type ImageDTO } from "@/lib/api-types";
import { api } from "@/lib/client-api";
import { Thumb } from "./media-panel";
import { Button, buttonClass, timeAgo } from "./ui";

// In the full-size view, the words come before the icons, and the tightest screens get icons only.
const WORDED = "min-w-11 px-3 @sm:px-4";
const WORDS = "hidden @[340px]:inline";
const WORDED_ICON = "h-[18px] w-[18px] @[340px]:hidden @sm:block";
const GRID = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

/** Every picture from every chat, newest first. */
export function ImagesView({
  canEdit,
  onEdit,
  onDelete,
  onNew,
  visiting,
}: {
  /** Whether the chat a picture came from can still be continued. */
  canEdit: (image: ImageDTO) => boolean;
  onEdit: (image: ImageDTO) => void;
  onDelete: (id: string) => Promise<void>;
  onNew: () => void;
  visiting: boolean;
}) {
  const [images, setImages] = useState<ImageDTO[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  // Loads the first page, then the next one each time "Show more" goes back to loading.
  useEffect(() => {
    if (state !== "loading") return;
    let cancelled = false;
    api
      .images(images.at(-1))
      .then((page) => {
        if (cancelled) return;
        setImages([...images, ...page.images]);
        setMore(page.more);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [state, images]);

  const remove = async (id: string) => {
    await onDelete(id);
    const left = images.filter((image) => image.id !== id);
    setImages(left);
    // The last one on screen, with older ones still to show.
    if (left.length === 0 && more) setState("loading");
  };

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 pb-10 sm:px-7">
        <h1 className="mb-6 text-[34px] leading-tight font-medium tracking-tight">My images</h1>
        {images.length > 0 ? (
          <ul className={GRID}>
            {images.map((image) => (
              <li key={image.id} className="min-w-0">
                <div className="relative grid">
                  <Thumb
                    id={image.id}
                    isVideo={false}
                    label={`Picture from ${image.title}`}
                    onDelete={() => remove(image.id)}
                  >
                    {(close) => (
                      <>
                        {canEdit(image) ? (
                          <Button
                            variant="glass"
                            className={WORDED}
                            aria-label="Edit this"
                            title="Edit this"
                            onClick={() => {
                              close();
                              onEdit(image);
                            }}
                          >
                            <Pencil className={WORDED_ICON} />
                            <span className={WORDS}>Edit this</span>
                          </Button>
                        ) : null}
                        <Link
                          href={`/c/${image.conversationId}`}
                          aria-label="Open chat"
                          title="Open chat"
                          className={buttonClass("glass", "md", WORDED)}
                        >
                          <MessageSquare className={WORDED_ICON} />
                          <span className={WORDS}>Open chat</span>
                        </Link>
                        <a
                          href={downloadUrl(image.id)}
                          download
                          aria-label="Download"
                          title="Download"
                          className={buttonClass("glass", "icon")}
                        >
                          <Download className="h-[18px] w-[18px]" />
                        </a>
                      </>
                    )}
                  </Thumb>
                  {image.mode === "mock" ? (
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-[rgb(20_22_24/0.74)] px-3 py-1 text-sm font-medium">
                      Sample
                    </span>
                  ) : null}
                </div>
                <Link
                  href={`/c/${image.conversationId}`}
                  title={`Open chat: ${image.title}`}
                  className="mt-2 block rounded-lg px-1 text-[15px] leading-snug hover:underline"
                >
                  <span className="block truncate font-semibold">{image.title}</span>
                  <span className="block text-muted-foreground">{timeAgo(image.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : state === "loading" ? (
          <div className={GRID}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="aspect-square animate-pulse rounded-[18px] bg-surface" />
            ))}
          </div>
        ) : state === "ready" ? (
          <div className="flex flex-col items-start gap-5">
            <p className="text-muted-foreground">
              {visiting
                ? "Pictures you make show up here. Sign in to keep them."
                : "Every picture you make, from all your chats, shows up here."}
            </p>
            <Button variant="primary" onClick={onNew}>
              Make a picture
            </Button>
          </div>
        ) : null}
        {state === "error" ? (
          <div role="alert" className="mt-6 flex flex-wrap items-center gap-4">
            <p>Couldn&apos;t load your pictures.</p>
            <Button onClick={() => setState("loading")}>Try again</Button>
          </div>
        ) : more ? (
          <div className="mt-8 flex justify-center">
            <Button size="lg" loading={state === "loading"} onClick={() => setState("loading")}>
              Show more
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
