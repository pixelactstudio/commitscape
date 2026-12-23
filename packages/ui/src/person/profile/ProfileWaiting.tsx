import type { Identity } from "@commitscape/data";
import { Avatar } from "../../ds";
import { Waiting } from "../parts";
import { loginLine } from "./Portrait";

/** A profile whose numbers are still coming: who it is, and the room the rest will take. */
export function ProfileWaiting({ identity, note }: { identity: Identity; note?: string }) {
  const name = identity.name ?? identity.login;
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <div className="flex items-center gap-5 px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4">
        <Avatar login={identity.login} name={name} size={72} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="type-title-36 break-words text-primary max-sm:type-title-28">{name}</h2>
          <p className="type-body-14 break-words text-secondary">{loginLine(identity)}</p>
          {note !== undefined && (
            <p role="status" className="type-body-14 text-tertiary">
              {note}
            </p>
          )}
        </div>
      </div>
      <div className="p-6 max-sm:p-4">
        <Waiting height={520} label="Reading their years" />
      </div>
      <div className="p-6 max-sm:p-4">
        <Waiting height={320} label="Reading their repositories" />
      </div>
    </div>
  );
}
