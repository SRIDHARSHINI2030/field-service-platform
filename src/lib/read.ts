/** "1,234.5" to 123450. An empty or wrong entry gives NaN, which the server turns down with a message. */
export const toCents = (text: string) => (/^\d{1,3}(,?\d{3})*(\.\d{0,2})?$/.test(text.trim()) ? Math.round(Number(text.replaceAll(",", "")) * 100) : NaN);

export const toWhole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

/** Cents to what stands in a box, "1234.50". */
export const fromCents = (cents: number) => (cents / 100).toFixed(2);
