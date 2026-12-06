/** Route metadata read by the chrome through `useMatches`. */
export interface PageHandle {
  title: string;
}

export function isPageHandle(handle: unknown): handle is PageHandle {
  return (
    typeof handle === "object" &&
    handle !== null &&
    "title" in handle &&
    typeof handle.title === "string"
  );
}
