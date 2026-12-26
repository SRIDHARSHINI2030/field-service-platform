import pg from "pg";
import * as z from "zod";
import { action, Refused } from "@/server/action";

const LONGEST = 90;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

const schema = z
  .object({
    technicianId: z.number("Choose a technician.").int().positive(),
    toBranchId: z.number("Choose a branch.").int().positive().max(32767),
    firstDay: z.iso.date("Choose the first day."),
    lastDay: z.iso.date("Choose the last day."),
  })
  .refine((loan) => days(loan.firstDay, loan.lastDay) >= 0, { path: ["lastDay"], message: "The last day is before the first day." })
  .refine((loan) => days(loan.firstDay, loan.lastDay) <= LONGEST, { path: ["lastDay"], message: `A loan can last ${LONGEST} days at most.` });

const wrong = (field: string, message: string) => new Refused(400, "Please check the marked fields.", { fields: { [field]: [message] } });

export const POST = action("POST /api/loans", schema, async ({ input, work }) => {
  const { technicianId, toBranchId, firstDay, lastDay } = input;
  const facts = await work((db) =>
    db.query<{ home: number; homeName: string; past: boolean }>(
      `select t.branch_id as home, h.name as "homeName", $3::date < (now() at time zone b.time_zone)::date as past
       from technician t join branch h on h.id = t.branch_id join branch b on b.id = $2 where t.id = $1`,
      [technicianId, toBranchId, firstDay],
    ));
  const fact = facts.rows[0];
  if (!fact) throw new Refused(404, "This technician or branch was not found.");
  if (fact.home === toBranchId) throw wrong("toBranchId", `This technician already belongs to ${fact.homeName}.`);
  if (fact.past) throw wrong("firstDay", "Choose today or a later day.");

  try {
    await work((db) => db.query("insert into loan (technician_id, to_branch_id, first_day, last_day) values ($1, $2, $3, $4)", [technicianId, toBranchId, firstDay, lastDay]));
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.constraint === "technician_lent_once") {
      throw new Refused(409, "This technician is already lent on some of these days.");
    }
    throw error;
  }
  return {};
});
