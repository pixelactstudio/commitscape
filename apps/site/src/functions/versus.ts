import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { avatarOf } from "#/server/faces";
import { versusFullOf } from "#/server/versus";
import { patience, profileDeps, publicReader } from "#/server/viewer";

const login = z.string().min(1).max(39);

/** Two people side by side from what is stored, each saying whether more is being read; `again` asks GitHub once more after it failed. */
export const getVersus = createServerFn({ method: "GET" })
  .validator(z.object({ a: login, b: login, again: z.boolean().optional() }))
  .handler(({ data }) => {
    void avatarOf(data.a);
    void avatarOf(data.b);
    return versusFullOf(profileDeps(), data.a, data.b, publicReader(getRequest()), {
      again: data.again ?? false,
      soon: patience(getRequest()),
    });
  });
