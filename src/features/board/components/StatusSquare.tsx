/** The 8 px status square. Decorative: the status name always sits next to it. */
export function StatusSquare({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="size-(--status-size) flex-none rounded-(--status-radius)"
      style={{ backgroundColor: color }}
    />
  );
}
