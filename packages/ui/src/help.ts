import { createContext } from "react";

export const LoginsContext = createContext<ReadonlyMap<number, string>>(new Map());
