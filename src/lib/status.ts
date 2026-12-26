/** How the office calls the state of a job. */
export const STATUS: Record<string, string> = {
  requested: "Waiting to be booked",
  booked: "Booked",
  started: "Technician is working",
  finished: "Finished",
  canceled: "Canceled",
};
