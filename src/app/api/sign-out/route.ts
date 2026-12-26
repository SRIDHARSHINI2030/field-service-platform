import { NextResponse } from "next/server";
import * as z from "zod";
import { action } from "@/server/action";
import { signOut } from "@/server/session";

export const POST = action("POST /api/sign-out", z.unknown(), async () => {
  await signOut();
  // Without this the browser could still show pages from its memory with "back".
  return NextResponse.json({}, { headers: { "Clear-Site-Data": '"cache", "storage"', "Cache-Control": "no-store" } });
});
