import type { PersonDays, PersonRepositoryDays } from "./person-days";
import type { Profile } from "./profile";

const MONTHS_SENT = 13;

/** A number for each of some days, as text: the numbers with a comma between two days, and nothing for a day with none. */
export type DaysText = string;

/** Days as text, which is a fifth of what a list of them weighs on its way to a browser. */
export const daysText = (days: readonly number[]): DaysText =>
  days.length === 1 ? String(days[0]) : days.map((n) => n || "").join(",");

/** The days a text of them stands for. */
export const daysOf = (text: DaysText): number[] => (text === "" ? [] : text.split(",").map(Number));

/** A year of a person's days on its way to a page, which draws neither commits nor pull requests apart from what was made. */
export type PersonDaysSent = Omit<PersonDays, "made" | "reviewed" | "repositories"> & {
  made: DaysText;
  reviewed: DaysText;
  repositories: (Omit<PersonRepositoryDays, "made" | "reviewed" | "commits" | "opened"> & {
    made: DaysText;
    reviewed: DaysText;
  })[];
};

/** A year of a person's days as it is sent to a page. */
export const sentDays = (d: PersonDays): PersonDaysSent => ({
  ...d,
  made: daysText(d.made),
  reviewed: daysText(d.reviewed),
  repositories: d.repositories.map(({ commits: _, opened: __, ...r }) => ({
    ...r,
    made: daysText(r.made),
    reviewed: daysText(r.reviewed),
  })),
});

/** A year of a person's days as it arrived in a page; undefined while nothing of it is read yet. */
export const arrivedDays = (d: PersonDaysSent): PersonDays | undefined =>
  d.reading && d.made === ""
    ? undefined
    : {
        ...d,
        made: daysOf(d.made),
        reviewed: daysOf(d.reviewed),
        repositories: d.repositories.map((r) => ({
          ...r,
          made: daysOf(r.made),
          reviewed: daysOf(r.reviewed),
        })),
      };

/** What a page draws of a Profile: neither its pull requests, nor its repositories, nor its days by kind. */
export type ProfileShown = Omit<Profile, "prs" | "repositories" | "year">;

/** A Profile on its way to a page, with its last months only. */
export type ProfileSent = Omit<ProfileShown, "calendar"> & {
  calendar: { firstDay: number; days: DaysText };
};

/** A Profile as it is sent to a page. */
export const sentProfile = ({
  prs: _,
  repositories: __,
  year: ___,
  ...p
}: Profile): ProfileSent => ({
  ...p,
  months: p.months.slice(-MONTHS_SENT),
  calendar: { firstDay: p.calendar.firstDay, days: daysText(p.calendar.days) },
});

/** A Profile as it arrived in a page; undefined while nothing but who they are is read yet. */
export const arrivedProfile = (p: ProfileSent): ProfileShown | undefined =>
  p.read.waiting
    ? undefined
    : { ...p, calendar: { firstDay: p.calendar.firstDay, days: daysOf(p.calendar.days) } };
