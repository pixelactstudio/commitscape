import { createContext, useCallback, useContext } from "react";

/** The GitHub logins the Site knows for people of the Report, by their id. */
export const LoginsContext = createContext<ReadonlyMap<number, string>>(new Map());

/** The GitHub login of the person reading, when the Site knows it. */
export const ViewerContext = createContext<string | null>(null);

type Named = { id?: number; login?: string | null };

/** A person's GitHub login, from their row or from the Report's list of logins. */
export function useLoginOf(): (person: Named) => string | null {
  const logins = useContext(LoginsContext);
  return useCallback(
    (person: Named) =>
      person.login ?? (person.id === undefined ? null : logins.get(person.id)) ?? null,
    [logins],
  );
}

/** The reader's own login and their person id in the Report, each null when unknown. */
export function useReader(): { login: string | null; id: number | null } {
  const login = useContext(ViewerContext)?.toLowerCase() ?? null;
  const logins = useContext(LoginsContext);
  if (!login) return { login: null, id: null };
  for (const [id, name] of logins) if (name.toLowerCase() === login) return { login, id };
  return { login, id: null };
}

/** Whether a person of the Report is the one reading it, by their GitHub login. */
export function useIsReader(): (person: Named | null | undefined) => boolean {
  const viewer = useContext(ViewerContext)?.toLowerCase() ?? null;
  const loginOf = useLoginOf();
  return useCallback(
    (person: Named | null | undefined) =>
      !!viewer && !!person && loginOf(person)?.toLowerCase() === viewer,
    [viewer, loginOf],
  );
}
