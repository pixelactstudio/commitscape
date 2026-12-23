import { createContext, useContext } from "react";
import { LoginsContext } from "./help";

/** The GitHub login of the person reading, when the Site knows it. */
export const ViewerContext = createContext<string | null>(null);

/** Whether a person of the Report is the one reading it, by their GitHub login. */
export function useIsViewer(): (person: { id?: number; login?: string | null }) => boolean {
  const viewer = useContext(ViewerContext)?.toLowerCase() ?? null;
  const logins = useContext(LoginsContext);
  return (person) => {
    if (!viewer) return false;
    const login = person.login ?? (person.id === undefined ? null : logins.get(person.id)) ?? null;
    return login?.toLowerCase() === viewer;
  };
}
