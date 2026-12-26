import { appPathOf, WRONG } from "../address";
import { app } from "../env";
import { startAnalytics, track } from "./analytics";

const PREFIX = /^\s*(git@github\.com:|(https?:\/\/)?(www\.)?github\.com\/)/i;

function fields(): void {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="repository"]')) {
    const form = input.form;
    if (!form) continue;
    form.noValidate = true;
    const wrong = (on: boolean) => {
      form.querySelector('[role="alert"]')?.remove();
      form.toggleAttribute("data-wrong", on);
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
      if (!on) return;
      const words = document.createElement("p");
      words.id = `${input.id}-wrong`;
      words.setAttribute("role", "alert");
      words.className = "type-small-13 text-act";
      words.textContent = WRONG;
      form.append(words);
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", words.id);
      input.focus();
    };
    input.addEventListener("input", () => {
      if (PREFIX.test(input.value)) input.value = input.value.replace(PREFIX, "");
      wrong(false);
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const target = appPathOf(input.value);
      if (!target) return wrong(true);
      track("lookup submitted", { kind: target.kind });
      window.location.assign(app(target.path));
    });
  }
}

function shelf(): void {
  const box = document.querySelector<HTMLElement>("[data-shelf]");
  if (box && box.scrollWidth > box.clientWidth) box.tabIndex = 0;
}

function pictures(): void {
  const places = [...document.querySelectorAll<HTMLElement>("[data-later]")];
  const first = places[0]?.closest("section");
  if (!first) return;
  const draw = async (place: HTMLElement) => {
    const answer = await fetch(place.dataset.later!);
    if (answer.ok) place.innerHTML = await answer.text();
  };
  const watch = new IntersectionObserver(
    ([seen]) => {
      if (!seen?.isIntersecting) return;
      watch.disconnect();
      for (const place of places) draw(place).catch(() => undefined);
    },
    { rootMargin: "100% 0px" },
  );
  watch.observe(first);
}

fields();
shelf();
pictures();
if ("requestIdleCallback" in window)
  window.requestIdleCallback(() => void startAnalytics(), { timeout: 2000 });
else setTimeout(() => void startAnalytics(), 500);
