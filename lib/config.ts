import "server-only";
import { modeFor } from "./agent/gateway";
import type { ConfigDTO, FreePhoto } from "./api-types";
import type { CurrentUser } from "./auth/session";
import { db } from "./db";
import { hasUsers } from "./db/accounts";
import { addressUsedUp, hadFreePhoto } from "./db/guests";
import { addressHash } from "./rate-limit";
import { fitsBudget } from "./spending";

/** Null for accounts, and while pictures are samples, because those are free. */
export function freePhotoFor(user: CurrentUser, headers: Headers): FreePhoto | null {
  if (user.username !== null || modeFor() === "mock") return null;
  if (hadFreePhoto(db(), user.id)) return "used";
  if (addressUsedUp(db(), addressHash(headers))) return "shared";
  return fitsBudget(user.id) ? "available" : "gone";
}

/** Visitors can only add pictures on a copy with no accounts, where the only visitor is its owner. */
export function canAddPhotos(user: CurrentUser): boolean {
  return user.username !== null || (modeFor() === "mock" && !hasUsers(db()));
}

export function configFor(user: CurrentUser, headers: Headers): ConfigDTO {
  return {
    mode: modeFor(),
    username: user.username,
    freePhoto: freePhotoFor(user, headers),
    canAddPhotos: canAddPhotos(user),
  };
}
