import * as z from "zod";
import { action } from "@/server/action";
import { openCheckout } from "@/server/cards";

export const POST = action("POST /api/invoices/[id]/pay", z.unknown(), ({ id, origin, work }) => openCheckout(work, id, origin));
