import { expect, test } from "@playwright/test";
import { refusedToken, signInAs } from "./accounts";

const LOST =
  "GitHub no longer accepts your sign-in. Sign in again to read GitHub with your account.";

test("a GitHub sign-in GitHub no longer takes says Sign in again, with the way to, on Home, the Profile, Proof of Work and Versus", async ({
  page,
  context,
}) => {
  await signInAs(context, "nadia");
  await refusedToken("nadia");
  for (const path of ["/dashboard", "/u/nadia", "/u/nadia/work", "/vs/alice/bob"]) {
    await page.goto(path);
    await expect(page.getByText(LOST).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with GitHub" }).first()).toBeVisible();
    await expect(page.getByText("No repositories connected yet")).toHaveCount(0);
  }
});
