import { test } from './lens';

test("recorded", async ({ page, lens }) => {
  await page.goto('/?as=ada:rider#/rentals');
  await page.getByRole("button", { name: "Start rental", exact: true }).click();
  await page.getByRole('dialog', { name: "Start rental" }).getByRole("textbox", { name: "Bike (required)", exact: true }).fill("B-12");
  await page.getByRole('dialog', { name: "Start rental" }).getByRole("button", { name: "Start rental", exact: true }).click();
  await lens.recorded("Started");
  await lens.recorded("OverdueCheckDue");
  await lens.later(24);
  await lens.run("MarkRentalOverdue");
  await lens.recorded("MarkedOverdue");
  await lens.reload(page); // a person comes back later
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Return bike", exact: true }).click();
  await page.getByRole('dialog', { name: "Return bike" }).getByRole("button", { name: "Return bike", exact: true }).click();
  await lens.recorded("Returned");
  await lens.recorded("RodeLong");
  await lens.run("IssueInvoice");
  await lens.recorded("Issued");
  await lens.again("Returned");
  await lens.answered("IssueInvoice", "replayed");
  await lens.asIf("Returned", {"amountDue":500});
  await lens.recorded("Issued");
});
