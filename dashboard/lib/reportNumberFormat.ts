const reportNumberFormatter = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: 0,
});

export function formatReportNumber(value: number): string {
  const roundedValue = Math.round(value);
  return reportNumberFormatter.format(roundedValue === 0 ? 0 : roundedValue);
}

export function normalizeReportNumber(value: number): number {
  return Number(formatReportNumber(value));
}
