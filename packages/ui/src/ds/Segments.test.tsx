import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { Checkbox } from "./Checkbox";
import { Choice } from "./Choice";
import { stepOf } from "./keyboard";
import { Switch } from "./Switch";

const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

test("the arrows go round the ends, and no other key moves the choice", () => {
  expect(stepOf("ArrowRight", 0, 3)).toBe(1);
  expect(stepOf("ArrowDown", 2, 3)).toBe(0);
  expect(stepOf("ArrowLeft", 0, 3)).toBe(2);
  expect(stepOf("ArrowUp", 1, 3)).toBe(0);
  expect(stepOf("Home", 1, 3)).toBeNull();
});

test("a choice is a group of radios of which one is chosen and reached by Tab", () => {
  const html = renderToStaticMarkup(
    <Choice
      label="Whose"
      value="mine"
      options={[
        { value: "all", label: "All" },
        { value: "mine", label: "Mine" },
      ]}
      onChange={() => {}}
    />,
  );
  expect(html).toContain('role="radiogroup" aria-label="Whose"');
  const [all, mine] = buttons(html);
  expect(all).toContain('aria-checked="false" tabindex="-1" data-unchecked=""');
  expect(mine).toContain('aria-checked="true" tabindex="0" data-checked=""');
});

test("a switch and a checkbox say what they are, and a checkbox can stand for some", () => {
  const [on] = buttons(
    renderToStaticMarkup(<Switch checked label="Weekly mail" onChange={() => {}} hideLabel />),
  );
  expect(on).toContain('role="switch" aria-checked="true" aria-label="Weekly mail"');
  expect(on).toContain('data-checked=""');
  const some = renderToStaticMarkup(
    <Checkbox checked={false} mixed label="Everything" onChange={() => {}} />,
  );
  expect(buttons(some)[0]).toContain('role="checkbox" aria-checked="mixed"');
  expect(some).toContain("<svg");
  const none = renderToStaticMarkup(<Checkbox checked={false} label="One" onChange={() => {}} />);
  expect(none).not.toContain("<svg");
  expect(none).toMatch(/<label for="([^"]+)"/);
});
