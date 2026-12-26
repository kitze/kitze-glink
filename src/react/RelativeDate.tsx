import { formatRelativeDate } from "./utils.js";

const timestamp = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "long",
});

export function RelativeDate({
  iso,
  className,
}: {
  iso: string | null | undefined;
  className?: string;
}) {
  if (!iso) return null;
  const date = new Date(iso);
  const label = formatRelativeDate(date);
  if (!label) return null;

  const exactTimestamp = timestamp.format(date);
  return (
    <time className={className} dateTime={iso} title={exactTimestamp}>
      {label}
    </time>
  );
}
