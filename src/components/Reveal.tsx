/**
 * Grouping wrapper.
 *
 * This used to hide content until it scrolled into view. That made the page
 * depend on a running animation frame, so a background tab or a throttled
 * renderer could leave whole sections invisible — bad for real readers and for
 * screen readers. Entrances are now handled by ordinary CSS transitions on the
 * things people interact with, and content is always present.
 */
export function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={className}>{children}</div>;
}
