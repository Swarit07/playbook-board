import { FIELD_ERROR } from "./fields";

/**
 * Says a field's error to screen readers once, when it appears. The polite region is always
 * mounted, so new text in it is spoken; text that stays the same across renders is not spoken
 * again, and an error that clears leaves the region empty, which is silent. It is visually
 * hidden and out of the layout flow, so it moves nothing. Keep it outside the field's label, or
 * the error would become part of the field's name.
 */
export function FieldAnnouncer({ message }: { message: string | null }) {
  return (
    <span role="status" className="sr-only">
      {message ?? ""}
    </span>
  );
}

/**
 * A field's error under the field: shown while there is one, tied to the field by `id` (the field
 * sets `aria-describedby` to it and `aria-invalid`), and announced once through `FieldAnnouncer`.
 */
export function FieldError({ id, message }: { id: string; message: string | null }) {
  return (
    <>
      {message ? (
        <p id={id} className={FIELD_ERROR}>
          {message}
        </p>
      ) : null}
      <FieldAnnouncer message={message} />
    </>
  );
}
