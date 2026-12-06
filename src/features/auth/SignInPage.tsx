/** Placeholder until ending a guest session is built. Reached only after a session ends. */
export function SignInPage() {
  return (
    <main id="main" className="relative z-10 grid min-h-dvh place-items-center p-(--pane-padding)">
      <title>Sign in · Playbook</title>
      <section
        aria-labelledby="sign-in-title"
        className="surface-pane flex w-full max-w-(--drawer-width) flex-col gap-3 rounded-pane p-(--pane-padding-lg)"
      >
        <h1 id="sign-in-title" className="m-0 text-page-title font-(--weight-semibold)">
          Sign in
        </h1>
        <p className="m-0 text-fg-2">Starting a new guest session is not built yet.</p>
      </section>
    </main>
  );
}
