/** The picture shapes someone can pick. Each id is fal's own name for that aspect ratio. */
export const SHAPE_IDS = ["1:1", "3:4", "9:16", "16:9"] as const;
export type Shape = (typeof SHAPE_IDS)[number];

export const SHAPES: Record<Shape, { name: string; use: string }> = {
  "1:1": { name: "Square", use: "Posts" },
  "3:4": { name: "Portrait", use: "Feed posts and posters" },
  "9:16": { name: "Story", use: "Stories and reels" },
  "16:9": { name: "Wide", use: "Banners and thumbnails" },
};

/** Null is Auto: the agent goes by the description. */
export function shapeLabel(shape: Shape | null): string {
  return shape ? `${SHAPES[shape].name} ${shape}` : "Auto";
}
