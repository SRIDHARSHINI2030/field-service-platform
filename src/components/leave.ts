"use client";

/**
 * Goes to another page with a full reload. After signing in or out nothing that was loaded for the
 * person before may stay in the browser's memory, and the router would keep it.
 */
export function leaveTo(path: string) {
  window.location.assign(path);
}
