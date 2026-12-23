import { parseSearchWith } from "@tanstack/react-router";

/** Reads an address's query as the router writes it, with a number only where it is written as one: the tag 1.0 stays "1.0". */
export const parseSearch = parseSearchWith((text) => {
  const value: unknown = JSON.parse(text);
  return typeof value === "number" && String(value) !== text ? text : value;
});
