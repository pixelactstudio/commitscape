import type { ShelfCard } from "../cards";
import { APP_URL } from "../env";
import { Answers } from "./Answers";
import { Again, Footer, Promises } from "./Close";
import { Consent } from "./Consent";
import { People } from "./People";
import { Edge, Questions } from "./Questions";
import { Take } from "./Take";
import { Header, Top } from "./Top";

/** The landing page: one real screen, what it answers, who is in it, and where it goes. */
export function Page({ shelf, later }: { shelf: ShelfCard[]; later: Record<string, string> }) {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="bg-surface-canvas">
        <Header />
      </div>
      <main id="main" tabIndex={-1} data-app={APP_URL} className="outline-none">
        <Top />
        <Answers />
        <People />
        <Questions later={later} />
        <Edge />
        <Take shelf={shelf} />
        <Promises />
        <Again />
      </main>
      <Footer />
      <Consent />
    </>
  );
}
