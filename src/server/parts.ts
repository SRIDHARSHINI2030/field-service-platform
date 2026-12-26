import "server-only";
import pg from "pg";
import * as z from "zod";
import { Refused } from "./action";

export const partForm = z.object({
  name: z.string().trim().min(1, "Enter the name of the part.").max(100, "Please keep it under 100 characters."),
  price: z.number("Enter a price.").int().min(0, "Enter a price.").max(10_000_000, "This price is too high."),
});

export const partStep = <T>(run: Promise<T>) =>
  run.catch((error: unknown) => {
    if (error instanceof pg.DatabaseError && error.constraint === "part_name_key") {
      throw new Refused(409, "Please check the marked fields.", { fields: { name: ["This part is already on the list."] } });
    }
    throw error;
  });
