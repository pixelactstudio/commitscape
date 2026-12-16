export type PlaceCount = { name: string; people: number };

/** Where a repository's Active people say they work and live on GitHub, as counts: a company or place is named when two or more give it. Joined into the Affiliation answer by the Site. */
export type Places = {
  people: number;
  read: number;
  companies: PlaceCount[];
  other_companies: number;
  no_company: number;
  locations: PlaceCount[];
  other_locations: number;
  no_location: number;
  unread: string | null;
};
