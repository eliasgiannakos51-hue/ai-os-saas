/**
 * AN AGENT IS ASKED FOR in the one field of its page (components/agents/agents-shell.tsx), as anything else is asked of Ionexa.
 * Sending spends nothing: what an agent can and cannot do, and the button with the price, come under what was said
 * (`agent-design`). Used by the walks that ask for one.
 */
export async function askForAgent(page, text) {
  const field = page.locator("textarea").last();
  await field.waitFor({ state: "visible", timeout: 15_000 });
  await field.fill(text);
  await field.press("Enter");
  await page.getByTestId("agent-design").waitFor({ state: "visible", timeout: 15_000 });
}
