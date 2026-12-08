import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useRef, useState } from "react";
import { BUTTON_SECONDARY } from "../../components/fields";
import { AVATAR_SHAPE } from "../../components/swatches";
import { endGuestSession, END_OFFLINE_COPY } from "./endSession";
import { GuestSessionContext } from "./guestContext";
import { sessionView } from "./sessionView";

const ACTION = "Start a new guest session";

interface GuestSessionControlProps {
  /** False in the collapsed desktop sidebar: the avatar alone, its words kept for assistive tech. */
  showLabel: boolean;
}

/**
 * The guest row at the foot of the sidebar. It starts a new guest session, after a confirmation,
 * because the current board cannot be opened again afterwards (D14). Disabled until a guest
 * session exists.
 */
export function GuestSessionControl({ showLabel }: GuestSessionControlProps) {
  const guest = useContext(GuestSessionContext);
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (sessionView(client).takeReturnFocus()) triggerRef.current?.focus();
  }, [client]);

  // The confirmation is modal, but other code can still move focus out of it: a task drawer that
  // finishes closing after the confirmation opened returns focus to the board behind it. Focus
  // goes back to where it was inside. A dialog opened on top, such as the command menu, keeps it.
  useEffect(() => {
    if (!open) return;
    let inside: HTMLElement | null = null;
    const keep = (event: FocusEvent) => {
      const popup = popupRef.current;
      const target = event.target;
      if (!popup || !(target instanceof HTMLElement)) return;
      if (popup.contains(target)) {
        inside = target;
        return;
      }
      if (target.closest('[role="dialog"], [role="alertdialog"]')) return;
      (inside ?? cancelRef.current)?.focus();
    };
    document.addEventListener("focusin", keep);
    return () => {
      document.removeEventListener("focusin", keep);
    };
  }, [open]);

  const confirm = () => {
    if (!guest) return;
    setOffline(false);
    void endGuestSession(client, guest.auth).then((outcome) => {
      if (!outcome.ended && outcome.reason === "offline") setOffline(true);
    });
  };

  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setOffline(false);
      }}
    >
      <AlertDialog.Trigger
        ref={triggerRef}
        disabled={!guest}
        title={showLabel ? undefined : ACTION}
        className="control flex min-h-(--control-height) w-full cursor-pointer items-center gap-2.5 rounded-control border-0 bg-transparent px-1.5 py-1 text-left text-control text-fg-2 disabled:cursor-default"
      >
        <span aria-hidden="true" className={`${AVATAR_SHAPE} bg-(--control-fill) text-fg-1`}>
          G
        </span>
        <span className={showLabel ? "flex min-w-0 flex-col" : "sr-only"}>
          <span className="text-fg-1">Guest</span> <span className="text-meta">{ACTION}</span>
        </span>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--duration-popover) ease-(--ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <AlertDialog.Popup
          ref={popupRef}
          initialFocus={cancelRef}
          finalFocus={triggerRef}
          className="surface-float fixed top-1/2 left-1/2 z-50 flex w-[calc(100%_-_2_*_var(--command-inset))] max-w-100 -translate-1/2 flex-col gap-4 rounded-float p-(--pane-padding-lg) text-fg-1 transition-opacity duration-(--duration-popover) ease-(--ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0"
        >
          <AlertDialog.Title className="m-0 text-(length:--text-pane-title) leading-snug font-(--weight-semibold)">
            Start a new guest session?
          </AlertDialog.Title>
          <AlertDialog.Description className="m-0 text-body leading-normal text-fg-2">
            You&apos;ll start again with an empty board. This board and any changes still saving
            will be gone, and it can&apos;t be opened again.
          </AlertDialog.Description>
          {offline && (
            <p role="alert" className="m-0 text-meta text-(--danger)">
              {END_OFFLINE_COPY}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <AlertDialog.Close ref={cancelRef} className={BUTTON_SECONDARY}>
              Cancel
            </AlertDialog.Close>
            <button type="button" onClick={confirm} className={`${BUTTON_SECONDARY} text-danger`}>
              Start new session
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
