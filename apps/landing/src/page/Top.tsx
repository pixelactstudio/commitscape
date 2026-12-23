import { ArrowUpRight } from "@untitledui/icons";
import { PRODUCT } from "@commitscape/data";
import { Logo } from "@commitscape/ui/components/Logo";
import { AddressField, Button } from "@commitscape/ui/ds";
import { HillEdge } from "@commitscape/ui/drawings";
import { TOTAL } from "@commitscape/ui/atlas";
import { PATTERN, WRONG } from "../address";
import { DOCS, SIGN_IN, SOURCE } from "../env";
import { Fit } from "./Fit";
import { OverviewCard, OverviewPage } from "./Overview";

const nothing = () => {};

/** The field a repository on GitHub is opened from. Without the page's script the browser checks it and the Worker sends it on. */
export function Field({ className }: { className?: string }) {
  return (
    <AddressField
      size="lg"
      name="repository"
      required
      pattern={PATTERN}
      title={WRONG}
      value=""
      onChange={nothing}
      onOpen={nothing}
      className={`max-sm:[&_input]:ml-0 max-sm:[&_label]:sr-only max-sm:[&>span]:h-15 ${className ?? ""}`}
    />
  );
}

/** The bar at the top: the name, the docs, the source and signing in. */
export function Header() {
  return (
    <header className="mx-auto flex h-18 w-full max-w-360 items-center gap-2 px-4 max-sm:h-16 sm:px-8 xl:px-30">
      <a
        href="/"
        aria-label={`${PRODUCT}, home`}
        className="flex min-h-11 items-center gap-2.5 type-heading-16 text-primary no-underline"
      >
        <Logo size={24} />
        {PRODUCT}
      </a>
      <span className="flex-1" />
      <nav aria-label="Page" className="flex gap-2 max-sm:hidden">
        <Button variant="tertiary" href={DOCS}>
          Docs
        </Button>
        <Button variant="tertiary" href={SOURCE} trailing={ArrowUpRight}>
          Source
        </Button>
      </nav>
      <Button href={SIGN_IN} className="max-sm:h-11">
        Sign in
      </Button>
    </header>
  );
}

/** The first screen: what commitscape is, one field, and the first page of a repository itself. */
export function Top() {
  return (
    <section aria-labelledby="what" className="relative overflow-hidden bg-surface-canvas">
      <div className="mx-auto flex w-full max-w-360 flex-col gap-5 px-4 pt-7 sm:gap-6 sm:px-8 sm:pt-12 lg:grid lg:grid-cols-[600fr_548fr] lg:items-start lg:gap-x-13 xl:px-30">
        <h1
          id="what"
          className="type-display-40 text-balance text-primary lg:type-display-64 lg:max-w-150"
        >
          See what happened in any repository
        </h1>
        <div className="flex flex-col gap-5 lg:pt-2.5">
          <p className="type-body-16 text-secondary sm:type-body-18">
            {PRODUCT} reads the whole history of a repository on GitHub and draws it: who works
            where, what waits, and what nobody looks after any more.
          </p>
          <Field />
          <p className="type-body-14 text-secondary">
            You sign in with GitHub, and it is read for you. Free, and open source.
          </p>
        </div>
      </div>
      <div className="mx-auto mt-12 flex w-full max-w-360 flex-col gap-1 px-8 type-body-14 max-lg:mt-10 max-sm:hidden lg:min-h-5.5 lg:flex-row lg:items-center lg:gap-4 xl:px-30">
        <p className="flex-1 text-secondary">
          The first page of northwind/atlas on 10 December 2026.
        </p>
        <p className="text-tertiary">An example repository: its people and numbers are invented.</p>
      </div>
      <Fit
        width={1440}
        height={966}
        label="The first page of the example repository northwind/atlas: commits a week in each folder, and four things to look at first"
        className="mx-auto mt-5.5 max-w-328 max-lg:mx-8 max-lg:[--crop-w:860] max-lg:[--crop-x:232] max-sm:hidden"
      >
        <OverviewPage />
      </Fit>
      <p className="mx-auto mt-6 max-w-120 px-4 type-small-13 text-tertiary sm:hidden">
        northwind/atlas is an example: its people and numbers are invented.
      </p>
      <div className="mx-auto mt-3 max-h-138 max-w-120 overflow-hidden px-4 sm:hidden">
        <Fit
          width={358}
          height={620}
          label="The first page of the example repository northwind/atlas on a phone"
        >
          <OverviewCard />
        </Fit>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 max-sm:hidden">
        <HillEdge weeks={TOTAL} height={132} />
      </div>
      <div className="pointer-events-none relative -mt-18 sm:hidden">
        <HillEdge weeks={TOTAL} height={72} />
      </div>
    </section>
  );
}
