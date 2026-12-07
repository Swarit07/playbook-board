import { Board } from "./components/Board";
import { useTemporaryBoardFixture } from "./components/temporaryBoardFixture";

export function BoardPage() {
  const board = useTemporaryBoardFixture();
  return (
    <>
      <title>Board · Playbook</title>
      <h1 className="m-0 text-page-title font-(--weight-semibold)">Board</h1>
      <section
        aria-label="Board"
        aria-busy={board.isPending}
        className="surface-pane flex min-w-0 flex-col gap-3.5 rounded-pane p-(--pane-padding-lg)"
      >
        <Board {...board} />
      </section>
    </>
  );
}
