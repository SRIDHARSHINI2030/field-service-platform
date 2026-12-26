import { showUnits } from "@/lib/lines";
import { showMoney, showTax } from "@/lib/show";
import type { ShownLine, Totals } from "@/server/documents";

/** The lines and the sum of a quote or an invoice. */
export function Document({ lines, taxRate, subtotal, tax, total, totalName = "Total" }: Totals & { lines: ShownLine[]; totalName?: string }) {
  return (
    <table>
      <thead>
        <tr><th scope="col">Item</th><th scope="col" className="number">Amount</th></tr>
      </thead>
      <tbody>
        {lines.map((line, i) => (
          <tr key={i}>
            <td>{line.what}<br /><span className="quiet">{showUnits(line)}</span></td>
            <td className="number">{showMoney(line.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td>Subtotal</td><td className="number">{showMoney(subtotal)}</td></tr>
        <tr><td>Tax, {showTax(taxRate)}</td><td className="number">{showMoney(tax)}</td></tr>
        <tr><th scope="row">{totalName}</th><td className="number"><strong>{showMoney(total)}</strong></td></tr>
      </tfoot>
    </table>
  );
}
