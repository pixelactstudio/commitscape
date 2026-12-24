import { describe, expect, it } from "vite-plus/test";
import { pack, unpack } from "./packed";

const back = (data: unknown) => unpack(structuredClone(pack(data)));

describe("pack", () => {
  it("gives back what it was given", () => {
    const data = {
      name: `O'Shannessy "zpao" </script>`,
      none: null,
      yes: true,
      rows: [
        { id: 1, person: { id: 21, login: "a" }, counts: [1, 2, 3], at: null },
        { id: 2, person: { id: 22, login: "b" }, counts: [], at: 4.5 },
      ],
      mixed: [{ a: 1 }, { b: 2 }, null, "x", [1, [2]]],
      empty: [{}, {}],
      one: [{ a: 1 }],
      nested: { rows: [[{ a: 1 }, { a: 2 }], []] },
    };
    expect(back(data)).toEqual(data);
  });

  it("keeps the pages of a list, the first of which has no cursor", () => {
    const data = { pages: [{ rows: [] }], pageParams: [undefined] };
    expect(back(data)).toStrictEqual(data);
  });

  it("writes the keys of alike rows once", () => {
    const rows = Array.from({ length: 50 }, (_, commits) => ({ commits, lines_added: commits }));
    const sent = pack(rows);
    expect("packed" in sent && sent.packed.match(/lines_added/g)).toHaveLength(1);
  });

  it("leaves what is not plain data as it is", () => {
    const held = new Map([["a", new Date(0)]]);
    expect(pack({ held })).toEqual({ raw: { held } });
    expect(back({ held })).toEqual({ held });
    expect(back([Number.NaN])).toEqual([Number.NaN]);
    expect(back({ "": 1 })).toEqual({ "": 1 });
  });

  it("keeps plain values", () => {
    for (const value of ["it's", 0, null, false, undefined]) expect(back(value)).toBe(value);
  });
});
