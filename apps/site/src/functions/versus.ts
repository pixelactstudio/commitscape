import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { versusFullOf } from "#/server/versus";
import { profileDeps, publicReader } from "#/server/viewer";

const login = z.string().min(1).max(39);

/** Two people side by side from what is read at once, without waiting on their pull requests. */
export const getVersus = createServerFn({ method: "GET" })
  .validator(z.object({ a: login, b: login }))
  .handler(({ data }) =>
    versusFullOf(profileDeps(), data.a, data.b, publicReader(getRequest()), false),
  );

/** Two people side by side in full, with their pull requests of the last three years. */
export const getVersusFull = createServerFn({ method: "GET" })
  .validator(z.object({ a: login, b: login }))
  .handler(({ data }) => versusFullOf(profileDeps(), data.a, data.b, publicReader(getRequest())));
