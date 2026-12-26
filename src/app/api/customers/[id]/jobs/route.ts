import { action } from "@/server/action";
import { askForVisit, visitForm } from "@/server/customers";

export const POST = action("POST /api/customers/[id]/jobs", visitForm, ({ id, input, work }) => work((db) => askForVisit(db, id, input, true)));
