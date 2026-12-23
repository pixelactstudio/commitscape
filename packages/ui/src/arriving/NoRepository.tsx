import { ArrowUpRight, ChevronRight } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";
import { RepositoryTile } from "../ds/RepositoryTile";

export type CloseRepository = { href: string; name: string; words: string };

/** An address that leads to no repository the reader can open: the close names they can, and what to do if it is private or moved. */
export function NoRepository({
  address,
  owner,
  close,
  install,
  onSignIn,
}: {
  address: string;
  owner: string;
  close: readonly CloseRepository[];
  install: string;
  onSignIn?: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-col gap-10 px-4 py-6 sm:px-14 sm:py-14 lg:flex-row lg:gap-24">
      <div className="flex min-w-0 flex-col gap-2 lg:w-140">
        <h2 className="type-title-28 text-balance text-primary">
          There is no repository here that you can see
        </h2>
        <p className="type-body-16 break-words text-secondary">
          {address} does not exist, or it is private and closed to you. GitHub does not tell us
          which of the two.
        </p>
        {close.length > 0 && (
          <section className="flex flex-col gap-3 pt-6">
            <h3 className="type-body-14-medium text-primary">
              Close to it, among those you can open
            </h3>
            <ul>
              {close.map((r) => (
                <li key={r.href} className="border-t border-line-default">
                  <Pressable
                    href={r.href}
                    className={cx(
                      "flex min-h-14 items-center gap-3 py-1.5 no-underline hov:bg-surface-hover",
                      ringInside,
                    )}
                  >
                    <RepositoryTile weeks={[]} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate type-body-14-medium text-primary">{r.name}</span>
                      <span className="truncate type-small-13 text-secondary">{r.words}</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-tertiary" aria-hidden />
                  </Pressable>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3 lg:w-100">
        <h3 className="type-heading-20 text-primary">If it is private</h3>
        <p className="type-body-14 text-secondary">
          {onSignIn
            ? "Sign in, and if GitHub lets you see it, it opens here."
            : `Somebody in ${owner} can give you access on GitHub. It opens here as soon as they have.`}
        </p>
        <div className="pt-2 max-sm:w-full">
          {onSignIn ? (
            <Button
              variant="primary"
              size="md"
              onClick={onSignIn}
              className="max-sm:h-11 max-sm:w-full"
            >
              Sign in with GitHub
            </Button>
          ) : (
            <Button
              href={install}
              size="md"
              trailing={ArrowUpRight}
              className="max-sm:h-11 max-sm:w-full"
            >
              Choose private repositories
            </Button>
          )}
        </div>
        <div className="mt-3 flex w-full flex-col gap-3 border-t border-line-default pt-6">
          <h3 className="type-heading-20 text-primary">If it moved</h3>
          <p className="type-body-14 text-secondary">
            Old names lead to new ones by themselves. If this one did not, it was not renamed.
          </p>
        </div>
      </div>
    </div>
  );
}
