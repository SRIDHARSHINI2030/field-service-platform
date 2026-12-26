import * as z from "zod";
import { action } from "@/server/action";
import { sendPdf } from "@/server/pdf";

export const GET = action("GET /api/invoices/[id]/pdf", z.unknown(), ({ id, work }) => sendPdf(work, "invoice", id));
