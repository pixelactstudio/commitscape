const REPOSITORY = /^\/gh\/([^/?#]+)\/([^/?#]+)/;
const PERSON = /^\/(u|org)\//;

let left: string | null = null;
let back: string | null = null;

/** The repository a reader came from while they stay on people's and organisations' pages, so the way back stays: null on the server, in a repository and anywhere else. */
export function wayBack(path: string): string | null {
  if (typeof window === "undefined") return null;
  const repository = REPOSITORY.exec(path);
  if (repository) {
    left = `${repository[1]}/${repository[2]}`;
    back = null;
    return null;
  }
  if (!PERSON.test(path)) {
    left = null;
    back = null;
    return null;
  }
  if (left) {
    back = left;
    left = null;
  }
  return back;
}
