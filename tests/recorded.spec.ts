import { test } from './lens';

test("recorded", async ({ page, lens }) => {
  await page.goto('/?as=ada:rider#/rentals');
  await page.getByRole("button", { name: "Start rental", exact: true }).click();
  await page.getByRole('dialog', { name: "Start rental" }).getByRole("textbox", { name: "Bike (required)", exact: true }).fill("B-12");
  await page.getByRole('dialog', { name: "Start rental" }).getByRole("button", { name: "Start rental", exact: true }).click();
  await lens.recorded("Started");
  await lens.recorded("OverdueCheckDue");
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Return bike", exact: true }).click();
  await page.getByRole('dialog', { name: "Return bike" }).getByRole("button", { name: "Return bike", exact: true }).click();
  await lens.refused("Rental.ReturnTooEarly");
  await page.getByRole('dialog', { name: "Return bike" }).getByRole("button", { name: "Cancel", exact: true }).click();
  await lens.later(25);
  await lens.recorded("MarkedOverdue");
  await page.reload(); // a person comes back later: the page reads again
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Return bike", exact: true }).click();
  await page.getByRole('dialog', { name: "Return bike" }).getByRole("button", { name: "Return bike", exact: true }).click();
  await lens.recorded("Returned");
  await lens.recorded("RodeLong");
  await lens.recorded("Issued");
});
