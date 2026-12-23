import { createContext, useCallback, useContext } from "react";
import type { PersonRef } from "@commitscape/data";
import { LoginsContext } from "../help";

/** The GitHub login of whoever is reading, null when nobody is signed in. */
export const ReaderContext = createContext<string | null>(null);

/** A person's GitHub login, from their row or from the Report's list of logins. */
export function useLoginOf(): (person: Pick<PersonRef, "id" | "login">) => string | null {
  const logins = useContext(LoginsContext);
  return useCallback(
    (person: Pick<PersonRef, "id" | "login">) => person.login ?? logins.get(person.id) ?? null,
    [logins],
  );
}

/** The reader's own login and their person id in the Report, each null when unknown. */
export function useReader(): { login: string | null; id: number | null } {
  const login = useContext(ReaderContext)?.toLowerCase() ?? null;
  const logins = useContext(LoginsContext);
  if (!login) return { login: null, id: null };
  for (const [id, name] of logins) if (name.toLowerCase() === login) return { login, id };
  return { login, id: null };
}
