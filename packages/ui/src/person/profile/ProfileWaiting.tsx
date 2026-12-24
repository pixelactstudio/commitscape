import type { Identity } from "@commitscape/data";
import { Avatar } from "../../ds";
import { Waiting } from "../parts";
import { loginLine } from "./Portrait";

/** A profile whose numbers are still coming: who it is at once, and the room each part will take, laid out as the profile will be. */
export function ProfileWaiting({
  identity,
  note,
  yours = false,
}: {
  identity: Pick<Identity, "login" | "name" | "location">;
  note?: string;
  yours?: boolean;
}) {
  const name = identity.name ?? identity.login;
  const status = note !== undefined && (
    <p role="status" className="type-body-14 text-tertiary">
      {note}
    </p>
  );
  if (!yours)
    return (
      <div className="flex flex-col divide-y divide-line-default">
        <div className="flex flex-col lg:flex-row">
          <div className="flex shrink-0 flex-col gap-4 border-line-default px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-4 lg:w-79 lg:border-r">
            <div className="flex flex-col gap-4 max-sm:flex-row max-sm:items-center">
              <Avatar login={identity.login} name={name} size={88} className="max-sm:hidden" />
              <Avatar login={identity.login} name={name} size={64} className="sm:hidden" />
              <div className="flex min-w-0 flex-col gap-1.5 max-sm:gap-0">
                <h2 className="type-title-28 break-words text-primary">{name}</h2>
                <p className="type-body-14 break-words text-secondary">{loginLine(identity)}</p>
              </div>
            </div>
            {status}
            <Waiting height={260} label="Reading their years from GitHub" />
          </div>
          <div className="min-w-0 flex-1 p-6 max-sm:p-4">
            <Waiting height={620} label="Reading where they work" />
          </div>
        </div>
        <div className="p-6 max-sm:p-4">
          <Waiting height={320} label="Reading their repositories" />
        </div>
      </div>
    );
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <div className="flex items-center gap-5 px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4">
        <Avatar login={identity.login} name={name} size={72} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="type-title-36 break-words text-primary">{name}</h2>
          <p className="type-body-14 break-words text-secondary">{loginLine(identity)}</p>
          {status}
        </div>
      </div>
      <div className="p-6 max-sm:p-4">
        <Waiting height={520} label="Reading your years from GitHub" />
      </div>
      <div className="p-6 max-sm:p-4">
        <Waiting height={320} label="Reading how you work" />
      </div>
      <div className="p-6 max-sm:p-4">
        <Waiting height={320} label="Reading your repositories" />
      </div>
    </div>
  );
}
