"use client";

import { useState } from "react";
import { CustomerForm, type Customer } from "../customer-form";

export function ChangeCustomer({ id, customer }: { id: number; customer: Customer }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="second" onClick={() => setOpen(true)}>Change</button>;
  return <div className="card" style={{ flexBasis: "100%" }}><CustomerForm id={id} customer={customer} done={() => setOpen(false)} /></div>;
}
