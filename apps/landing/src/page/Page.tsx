import { Closing } from "./Closing";
import { Consent } from "./Consent";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { Install } from "./Install";
import { Report } from "./Report";
import { YourWork } from "./YourWork";

/** The landing page: the bar, the hero, a Report, your work, the command line, the lookup again and the footer. */
export function Page() {
  return (
    <div data-frame="page" className="contents">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1} className="outline-none">
        <Hero />
        <Report />
        <YourWork />
        <Install />
        <Closing />
      </main>
      <Footer />
      <Consent />
    </div>
  );
}
