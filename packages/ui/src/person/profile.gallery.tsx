import type { ReactNode } from "react";
import { Eye, Link01, Share07 } from "@untitledui/icons";
import type { Gallery } from "../../gallery/story";
import { Button } from "../ds";
import { PersonFrame } from "./gallery-frame";
import { ringYears, yearsOf } from "./profile/model";
import { ProfilePosts } from "./profile/ProfilePosts";
import { ProfileTheirs, type ProfileTheirsProps } from "./profile/ProfileTheirs";
import { ProfileYours, type ProfileYoursProps } from "./profile/ProfileYours";
import {
  ELEVEN_ITEMS,
  HIROKO,
  HIROKO_CALENDAR,
  identity,
  JORDAN,
  JORDAN_CALENDAR,
  JORDAN_CHECKS,
  JORDAN_DAYS,
  JORDAN_TWELVE,
  MAYA_ACHIEVEMENTS,
  MAYA_CALENDAR,
  MAYA_CHECKS,
  MAYA_DAYS,
  MAYA_RUNS,
  MAYA_TWELVE,
  MAYA_YEARS,
  MERGED_LAST,
  NOW,
  TOGETHER,
} from "./sample";
import { ShowIt } from "./ShowIt";

const noop = () => {};
const built = () => true;

const mine: ProfileYoursProps = {
  identity: identity(),
  calendar: MAYA_CALENDAR,
  years: MAYA_YEARS,
  now: NOW,
  twelve: MAYA_TWELVE,
  checks: MAYA_CHECKS,
  achievements: MAYA_ACHIEVEMENTS,
  runs: MAYA_RUNS,
  days: MAYA_DAYS,
  privateShow: "hidden",
  built,
  onShow: noop,
  onShare: noop,
};

const theirs: ProfileTheirsProps = {
  identity: JORDAN,
  calendar: JORDAN_CALENDAR,
  years: MAYA_YEARS,
  now: NOW,
  twelve: JORDAN_TWELVE,
  checks: JORDAN_CHECKS,
  days: JORDAN_DAYS,
  viewer: "mayachen",
  together: TOGETHER,
  mergedLast: MERGED_LAST,
  built,
  onShare: noop,
};

const yours = (node: ReactNode) => (
  <PersonFrame
    title="Profile"
    actions={
      <>
        <Button size="sm" icon={Eye}>
          See it as others do
        </Button>
        <Button size="sm" icon={Share07}>
          Share
        </Button>
      </>
    }
  >
    {node}
  </PersonFrame>
);

const other = (name: string, node: ReactNode, visitor = false) => (
  <PersonFrame
    title={name}
    page=""
    looking={visitor ? undefined : name}
    visitor={visitor}
    actions={
      <Button size="sm" icon={Link01}>
        Copy link
      </Button>
    }
  >
    {node}
  </PersonFrame>
);

const posts = (
  <ProfilePosts
    identity={HIROKO}
    calendar={HIROKO_CALENDAR}
    now={NOW}
    items={ELEVEN_ITEMS}
    self={false}
    viewer="mayachen"
    onShare={noop}
  />
);

const gallery: Gallery = {
  title: "Profile",
  stories: [
    { name: "Yours", width: 1440, height: 2098, node: yours(<ProfileYours {...mine} />) },
    { name: "Yours 820", width: 820, height: 2400, node: yours(<ProfileYours {...mine} />) },
    { name: "Yours phone", width: 390, height: 1926, node: yours(<ProfileYours {...mine} />) },
    {
      name: "Yours loading",
      width: 1440,
      height: 2098,
      node: yours(
        <ProfileYours
          {...mine}
          checks="loading"
          achievements="loading"
          runs="loading"
          days="loading"
        />,
      ),
    },
    {
      name: "Yours failed",
      width: 1440,
      height: 2098,
      node: yours(
        <ProfileYours {...mine} checks="failed" runs="failed" days="failed" onRetry={noop} />,
      ),
    },
    {
      name: "Somebody else",
      width: 1440,
      height: 1406,
      node: other("Jordan Ellis", <ProfileTheirs {...theirs} />),
    },
    {
      name: "Somebody else for a visitor",
      width: 1440,
      height: 1380,
      node: other(
        "Jordan Ellis",
        <ProfileTheirs {...theirs} viewer={null} together={null} mergedLast={null} />,
        true,
      ),
    },
    {
      name: "Somebody else phone",
      width: 390,
      height: 1997,
      node: other("Jordan Ellis", <ProfileTheirs {...theirs} />),
    },
    { name: "Eleven", width: 1440, height: 1025, node: other("Hiroko Dallas", posts) },
    { name: "Eleven phone", width: 390, height: 1800, node: other("Hiroko Dallas", posts) },
    {
      name: "Nothing",
      width: 1440,
      height: 900,
      node: other(
        "Hiroko Dallas",
        <ProfilePosts
          identity={HIROKO}
          calendar={{ firstDay: HIROKO_CALENDAR.firstDay, days: [] }}
          now={NOW}
          items={[]}
          self={false}
          viewer="mayachen"
          onShare={noop}
        />,
      ),
    },
    {
      name: "Show it to somebody",
      width: 390,
      height: 844,
      node: (
        <ShowIt
          identity={identity()}
          years={ringYears(yearsOf(MAYA_CALENDAR))}
          contributions={1585}
          link="https://commitscape.com/u/mayachen/copy/Vb3kq1zXoA9pR2sT5uW7yQ"
          error={null}
          onDone={noop}
        />
      ),
    },
  ],
};

export default gallery;
