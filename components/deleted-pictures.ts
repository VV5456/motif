"use client";

import { createContext, useContext } from "react";

/** The ids of results that were deleted. A chat keeps its messages and shows where they were. */
export const DeletedPictures = createContext<ReadonlySet<string>>(new Set());
export const useDeletedPictures = () => useContext(DeletedPictures);
