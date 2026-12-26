import "server-only";
import type { Database } from "./database";

export interface Loan { id: number; technician: string; home: string; to: string; firstDay: string; lastDay: string; begun: boolean; lastDayIsToday: boolean }

/** Loans of today and the coming days, the next one first. */
export const currentLoans = async (db: Database) =>
  (await db.query<Loan>(
    `select l.id, t.name as technician, h.name as home, o.name as to, l.first_day as "firstDay", l.last_day as "lastDay",
            l.first_day <= d.today as begun, l.last_day = d.today as "lastDayIsToday"
     from loan l join technician t on t.id = l.technician_id join branch h on h.id = l.home_branch_id join branch o on o.id = l.to_branch_id
     cross join lateral (select (now() at time zone o.time_zone)::date as today) d
     where not l.canceled and l.last_day >= d.today
     order by l.first_day, t.name`)).rows;
