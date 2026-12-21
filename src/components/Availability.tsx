const labels: Record<string, string> = {
  AVAILABLE: "Available",
  AVAILABLE_FROM: "Future start",
  UNAVAILABLE: "Unavailable",
};

export function Availability({ status, note }: { status: string; note: string | null }) {
  const label = labels[status];
  if (!label) return <>{note || "Not listed"}</>;
  return <>{label}{note && <small>{note}</small>}</>;
}
