export function formatUgx(amount: bigint | number) {
  return `UGX ${new Intl.NumberFormat("en-UG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}
