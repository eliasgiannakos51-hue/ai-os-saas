/*
 * THE POSTS SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/13-Posts.png, the switch "posts-stage").
 *
 * Run: node scripts/tests/posts-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/posts-stage.prodtest.mjs
 *
 * On a computer and on a phone: a column for each post with its hour; words
 * typed over and an hour changed, read back from the stored row; two posts
 * dragged to swap hours; only the picked post changed by words; nothing ticked
 * for the person, an approval for each post by itself, a reminder made for it
 * and taken away when its words change; the calendar file; and nothing, at any
 * point, sent to any network.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const store = { generated_posts: [], work_versions: [], assistant_tasks: [] };
const ALL = ["linkedin", "x", "instagram", "facebook", "threads"];
const app = await startStage({
  store,
  answer: (body) => {
    const words = JSON.stringify(body.messages);
    const asked = ALL.filter((p) => new RegExp(`for: [^.]*\\b${p}\\b`).test(words));
    const edit = words.includes("Make the change asked for");
    // Asked for one, the model answers for all: only what was asked may change.
    return { tool: "write_posts", input: { posts: (edit ? ALL : asked).map((p) => ({ platform: p, text: edit ? `ΑΛΛΑΓΜΕΝΟ ${p}` : `Προσφορά ${p}: −20% σε όλα τα γλυκά.`, hashtags: ["φούρνος"] })) } };
  },
});
const row = () => store.generated_posts.at(-1);
const post = (p) => row()?.posts?.posts?.find((x) => x.platform === p);

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const t of Object.values(store)) t.length = 0;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const outside = [];
    page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) outside.push(r.url()); });
    const card = (name) => page.locator(`[data-testid="post-column"][data-platform="${name}"]`);
    await page.goto(`${STAFF}/dashboard/posts`, { waitUntil: "networkidle" });
    await p.say("Προσφορά Σαββατοκύριακου: −20% σε όλα τα γλυκά");
    await page.getByTestId("posts-stage").waitFor({ timeout: 30_000 });
    check("a column for each of the five, each with an hour", (await page.getByTestId("post-column").count()) === 5 && (await page.getByTestId("post-hour").allInnerTexts()).every((h) => /\d{1,2}:\d{2}/.test(h)), await page.getByTestId("post-hour").allInnerTexts());
    check("in the order they go out", (await page.getByTestId("post-column").evaluateAll((c) => c.map((x) => x.dataset.platform))).join() === "linkedin,x,facebook,instagram,threads");
    check("nothing stands past the side of the screen", (await p.sideways()) <= 0);
    if (editor && !device.touch) {
      const tops = await page.getByTestId("post-card").evaluateAll((c) => c.map((x) => Math.round(x.getBoundingClientRect().top)));
      check("all five side by side", new Set(tops).size === 1, tops);
      check("the bar says nothing goes out without the person", (await page.getByTestId("editor-status").innerText()).includes("τίποτα δεν βγαίνει χωρίς εσένα"));
    }
    await p.shot(`posts-stage-${device.label}-${editor ? "editor" : "old"}`);

    // ---- by hand
    await card("instagram").getByTestId("post-words").fill("Σαββατοκύριακο με −20%.\n\n#φούρνος #γλυκά");
    check("words typed over are kept, the last line as hashtags", Boolean(await until(() => post("instagram")?.text === "Σαββατοκύριακο με −20%." && post("instagram").hashtags.join() === "#φούρνος,#γλυκά")), post("instagram"));
    const soon = new Date(Date.now() + 3 * 86_400_000);
    soon.setHours(8, 15, 0, 0);
    const field = new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    await card("x").getByTestId("post-time").fill(field);
    check("an hour chosen is kept", Boolean(await until(() => Date.parse(post("x")?.at ?? "") === soon.getTime())), post("x"));
    check("...and the post moves to its place in the plan", (await page.getByTestId("post-column").last().getAttribute("data-platform")) === "x");
    if (!device.touch) {
      const [a, b] = [post("linkedin").at, post("facebook").at];
      await card("linkedin").getByTestId("post-pick").dragTo(card("facebook").getByTestId("post-card"));
      check("one dragged onto another: they swap hours, not words", Boolean(await until(() => post("linkedin").at === b && post("facebook").at === a)) && post("linkedin").text.includes("linkedin"), [post("linkedin").at, post("facebook").at, a, b]);
    }

    // ---- by words, one alone
    await press(card("instagram").getByTestId("post-pick"));
    check("a press picks it", (await card("instagram").getByTestId("post-pick").getAttribute("aria-pressed")) === "true");
    const paid = app.ledger.settled.length;
    const others = JSON.stringify(row().posts.posts.filter((x) => x.platform !== "instagram"));
    await p.say("πιο σύντομο");
    await until(() => post("instagram").text === "ΑΛΛΑΓΜΕΝΟ instagram", 20_000);
    check("only that post changed, whatever the model wrote", post("instagram").text === "ΑΛΛΑΓΜΕΝΟ instagram" && JSON.stringify(row().posts.posts.filter((x) => x.platform !== "instagram")) === others);
    check("the model was shown that post and no other, with what was typed", (() => { const m = JSON.stringify(app.model.at(-1).messages); return m.includes("Σαββατοκύριακο με −20%.") && !m.includes("Προσφορά linkedin"); })());
    check("it was paid for once", app.ledger.settled.length === paid + 1);
    if (device.touch) await press("editor-switch-result");
    check("the new words are on the card", (await card("instagram").getByTestId("post-words").inputValue()).startsWith("ΑΛΛΑΓΜΕΝΟ instagram"));
    await press("versions");
    await press(page.getByTestId("version").first());
    check("the words of before can be brought back", Boolean(await until(() => post("instagram").text === "Σαββατοκύριακο με −20%.")));

    // ---- approving
    if (editor) await press(page.getByRole("button", { name: "Έγκριση και προγραμματισμός" }).last());
    else await press("posts-approve-all");
    const box = page.getByTestId("approve-posts");
    await box.waitFor();
    check("nothing is ticked for the person, and nothing can be approved yet", (await box.getByTestId("approve-tick").count()) === 5 && (await box.locator("input:checked").count()) === 0 && (await box.getByTestId("approve-confirm").isDisabled()));
    check("it says that nothing goes out by itself", (await box.innerText()).includes("Τίποτα δεν βγαίνει μόνο του"));
    await p.shot(`posts-approve-${device.label}-${editor ? "editor" : "old"}`);
    await box.locator('[data-platform="instagram"]').check();
    await box.locator('[data-platform="x"]').check();
    await press(box.getByTestId("approve-confirm"));
    await until(() => post("x").approvedAt && post("instagram").approvedAt);
    check("the two ticked are approved and the three are not", Boolean(post("x").approvedAt && post("instagram").approvedAt) && !post("linkedin").approvedAt && !post("facebook").approvedAt && !post("threads").approvedAt);
    check("a reminder for each, at its hour, that opens these posts", store.assistant_tasks.length === 2 && store.assistant_tasks.every((r) => r.timed && r.url === `/dashboard/posts?record=${row().id}`) && store.assistant_tasks.some((r) => r.due_at === post("x").at && r.title.startsWith("X: ")), store.assistant_tasks);
    await until(async () => (await card("x").getAttribute("data-approved")) === "true");
    await card("x").getByTestId("post-words").fill("Άλλα λόγια");
    check("words changed after it take the approval and its reminder away", Boolean(await until(() => !post("x").approvedAt && !post("x").reminderId && store.assistant_tasks.length === 1)), [post("x"), store.assistant_tasks.length]);
    await press(card("x").getByTestId("post-approve"));
    check("approved from its own card", Boolean(await until(() => post("x").approvedAt && store.assistant_tasks.length === 2)));
    await until(async () => (await card("x").getByTestId("post-approve").getAttribute("aria-pressed")) === "true");
    await press(card("x").getByTestId("post-approve"));
    check("...and taken back from it, the reminder with it", Boolean(await until(() => !post("x").approvedAt && store.assistant_tasks.length === 1)));

    // ---- the calendar, the copy and the way out
    if (editor) await press(page.getByRole("button", { name: "Έγκριση και προγραμματισμός" }).last());
    else await press("posts-approve-all");
    const file = await p.download("posts-calendar");
    const ics = readFileSync(file.path, "utf8").replace(/\r\n /g, "");
    check("the calendar has the one approved post, its words in it", file.name === "posts.ics" && (ics.match(/BEGIN:VEVENT/g) ?? []).length === 1 && ics.includes("Σαββατοκύριακο με −20%.") && ics.includes("SUMMARY:Ανάρτηση στο Instagram"), ics.slice(0, 500));
    await page.keyboard.press("Escape");
    check("X opens with the words already in", decodeURIComponent(await card("x").getByTestId("post-open").getAttribute("href")) === "https://x.com/intent/post?text=Άλλα λόγια");
    check("no page asked anything of any network", outside.length === 0, outside.slice(0, 3));
    check("no page threw", p.errors.length === 0, p.errors.slice(0, 3));
    await p.context.close();
  }

  console.log("\n== around it ==");
  {
    const { context, page } = await app.open(STAFF);
    const id = row().id;
    const put = async (data, at = id) => { const r = await page.request.put(`${STAFF}/api/posts/${at}`, { data }); return [r.status(), await r.json()]; };
    check("a post that is not theirs is not there", (await put({ posts: [] }, "00000009-0000-4000-8000-0000000000aa"))[0] === 404);
    const past = await put({ posts: [{ platform: "threads", at: new Date(Date.now() - 60_000).toISOString() }], approve: ["threads"] });
    check("an hour that has passed cannot be approved", past[0] === 200 && !past[1].set.posts.find((x) => x.platform === "threads").approvedAt);
    const forged = await put({ posts: [{ platform: "linkedin", typed: "x".repeat(5_000), approvedAt: "2027-01-01T00:00:00Z" }] });
    const li = forged[1].set.posts.find((x) => x.platform === "linkedin");
    check("an approval cannot be written in with the words, and no post is longer than its network takes", !li.approvedAt && li.text.length <= 1500);
    delete store.assistant_tasks;
    const none = await put({ posts: [{ platform: "facebook", at: new Date(Date.now() + 86_400_000).toISOString() }], approve: ["facebook"] });
    check("with nowhere to keep reminders the approval stands and says so", none[0] === 200 && Boolean(none[1].set.posts.find((x) => x.platform === "facebook").approvedAt), none);
    app.setFlags({ "posts-stage": "off", "editor-shell": "off" });
    check("with the switch off neither route is there", (await put({ posts: [] }))[0] === 404 && (await page.request.post(`${STAFF}/api/posts/${id}/edit`, { data: { instruction: "πιο σύντομο" } })).status() === 404);
    await page.goto(`${STAFF}/dashboard/posts?record=${id}`, { waitUntil: "networkidle" });
    check("...and the screen is the list of before", (await page.getByTestId("posts-result").count()) === 1 && (await page.getByTestId("posts-stage").count()) === 0);
    await context.close();
  }
} catch (err) {
  check("the run completed", false, String(err?.stack ?? err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
