export function isValidTicketPrice(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;

  const price = Number(value);
  return Number.isSafeInteger(price) && price > 0;
}
