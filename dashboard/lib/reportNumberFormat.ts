const reportNumberFormatter = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: 10,
});

export function formatReportNumber(value: number): string {
  return reportNumberFormatter.format(value);
}

export function normalizeReportNumber(value: number): number {
  return Number(formatReportNumber(value));
}
