const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Bucharest",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function toBucharestInput(value: Date | string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function fromBucharestInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  // Verify both Romanian time offsets. During the spring jump no instant
  // matches, and during the autumn overlap two do. Never guess either one.
  const matches = ["+02:00", "+03:00"]
    .map(offset => new Date(value + offset))
    .filter(date => toBucharestInput(date) === value);
  return matches.length === 1 ? matches[0].toISOString() : null;
}
