import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useHydrated } from "#/lib/hydrated";
import { needsQuery } from "#/lib/queries";

const DAY = 86_400_000;

/** How many things wait for you, as Home last found them: this never asks for them itself, it reads what a page asked, or what this browser kept from the last time, a day at most. */
export function useWaiting(login: string | null): number | null {
  const hydrated = useHydrated();
  const { data } = useQuery({ ...needsQuery(), enabled: false });
  const asked = hydrated && data ? data.items.length : null;
  const whole = data?.github !== "failed";
  const [kept, setKept] = useState<number | null>(null);
  useEffect(() => {
    if (!login) return;
    const name = `waiting:${login.toLowerCase()}`;
    try {
      if (asked !== null && whole) localStorage.setItem(name, `${asked} ${Date.now()}`);
      const [count, at] = (localStorage.getItem(name) ?? "").split(" ").map(Number);
      setKept(at !== undefined && Date.now() - at < DAY ? (count ?? null) : null);
    } catch {
      setKept(null);
    }
  }, [login, asked, whole]);
  return login ? (asked ?? kept) : null;
}
