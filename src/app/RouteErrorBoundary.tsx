/** Shown in place of a page that failed to render. The chrome around it keeps working. */
export function RouteErrorBoundary() {
  return (
    <section
      role="alert"
      aria-labelledby="route-error-title"
      className="surface-pane flex flex-col items-start gap-3 rounded-pane p-(--pane-padding-lg)"
    >
      <h1 id="route-error-title" className="m-0 text-pane-title font-(--weight-semibold)">
        This page could not be shown
      </h1>
      <p className="m-0 text-fg-2">Something went wrong while drawing it. Reload to try again.</p>
      <button
        type="button"
        onClick={() => {
          window.location.reload();
        }}
        className="h-(--control-height) cursor-pointer rounded-control border-0 bg-accent px-3 text-control font-(--weight-semibold) text-accent-ink transition-transform duration-(--duration-press) active:scale-(--press-scale)"
      >
        Reload
      </button>
    </section>
  );
}
