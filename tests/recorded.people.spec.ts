import { test } from './lens';

test("recorded", async ({ lens }) => {
  const ada = await lens.as("ada", { width: 495, height: 746 });
  await ada.getByRole("button", { name: "Start rental", exact: true }).click();
  await ada.getByRole('dialog', { name: "Start rental" }).getByRole("textbox", { name: "Bike (required)", exact: true }).fill("B-4797");
  await ada.getByRole('dialog', { name: "Start rental" }).getByRole("button", { name: "Start rental", exact: true }).click();
  await lens.recorded("Started");
  await lens.recorded("OverdueCheckDue");
  await lens.later(1);
  await lens.later(1);
  const sam = await lens.as("sam", { width: 493, height: 696 });
  await sam.getByRole("button", { name: "Menu", exact: true }).click();
  await sam.getByRole('dialog', { name: "Screens" }).getByRole("link", { name: "Station", exact: true }).click();
  await sam.getByRole('row').filter({ hasText: "B-4797" }).getByRole("link", { name: "ada", exact: true }).click();
  await sam.getByRole("button", { name: "Actions", exact: true }).click();
  await sam.getByRole("menuitem", { name: "Return bike", exact: true }).click();
  await sam.getByRole('dialog', { name: "Return bike" }).getByRole("button", { name: "Return bike", exact: true }).click();
  await lens.recorded("Returned");
  await lens.recorded("RodeShort");
  await lens.run("IssueInvoice");
  await lens.recorded("Issued");
  await lens.run("effect:collect-payment");
  await lens.asked("payments", "Collect a payment");
  await lens.answer("payments", "Accepted");
  await lens.send("payments", "Paid");
  await lens.recorded("Settled");
});
