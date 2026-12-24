import { CARD_SIZE, NARROW_SIZE } from "@commitscape/ui/cards/kinds";
import { cardPath, type ShelfCard } from "../cards";

const PHONE = "(max-width: 39.99rem)";
const DARK = "(prefers-color-scheme: dark)";

function Card({ card }: { card: ShelfCard }) {
  return (
    <li
      className={`shrink-0 snap-start ${card.narrow ? "" : "max-sm:hidden"} ${card.name === "years" ? "max-sm:order-first" : ""}`}
    >
      <picture>
        {card.narrow && (
          <>
            <source
              media={`${PHONE} and ${DARK}`}
              srcSet={cardPath(card.name, "dark", true)}
              width={NARROW_SIZE.width}
              height={NARROW_SIZE.height}
            />
            <source
              media={PHONE}
              srcSet={cardPath(card.name, "light", true)}
              width={NARROW_SIZE.width}
              height={NARROW_SIZE.height}
            />
          </>
        )}
        <source media={DARK} srcSet={cardPath(card.name, "dark")} />
        <img
          src={cardPath(card.name, "light")}
          alt={card.alt}
          width={CARD_SIZE.width}
          height={CARD_SIZE.height}
          loading="lazy"
          className="block h-auto w-86 sm:w-120"
        />
      </picture>
    </li>
  );
}

/** Seven of the Cards, drawn as the Site draws them: a shelf in two rows that runs off the page. */
export function Shelf({ shelf }: { shelf: ShelfCard[] }) {
  const row = (cards: ShelfCard[], className: string) => (
    <ul className={`flex gap-6 max-lg:contents ${className}`}>
      {cards.map((card) => (
        <Card key={card.name} card={card} />
      ))}
    </ul>
  );
  return (
    <div
      data-shelf
      aria-label="Cards"
      role="group"
      className="flex flex-col gap-6 max-lg:flex-row max-lg:snap-x max-lg:scroll-px-4 max-lg:overflow-x-auto max-lg:px-4 sm:max-lg:px-8"
    >
      {row(shelf.slice(0, 3), "lg:pl-8 xl:pl-30")}
      {row(shelf.slice(3), "lg:-ml-71 xl:-ml-49")}
    </div>
  );
}
