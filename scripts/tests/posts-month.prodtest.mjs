/*
 * A MONTH OF POSTS, IN THE BUILT APP (docs/BUILD-SPECS.md 3Α Posts, scenarios 4 and 5; the switch "posts-month").
 *
 * Run: node scripts/tests/posts-month.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/posts-month.prodtest.mjs
 *
 * On a computer and on a phone: a month is asked for, a line is changed by hand and read back, the plan is changed with
 * words, a line becomes a post on its own day and is opened, two versions are asked for and one takes the post's place.
 * Then an answer that did not come, and the switch closed.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).postsMonth, store = { generated_posts: [], post_plans: [], work_versions: [], assistant_tasks: [], business_profiles: [] };
const TOPICS = ["Πώς ψήνεται το προζυμένιο", "Ποιο ψωμί ταιριάζει με τυρί;", "Πίσω από τον πάγκο στις 5 το πρωί", "Το ψωμί της Πέμπτης"];
let broken = false;
const app = await startStage({
  store,
  answer: (body) => {
    if (broken) return { error: 500 };
    const words = JSON.stringify(body.messages).replace(/\\n/g, "\n"), tool = body.tools?.[0]?.name;
    if (tool === "plan_month") return words.includes("CHANGE ONLY WHAT")
      ? { tool, input: { posts: [{ id: "r1", topic: "ΔΕΝ ΑΛΛΑΖΕΙ", angle: "" }, { id: "r3", topic: "Πρόσκληση σε γευστική δοκιμή", angle: "Μια ανοιχτή πρόσκληση για το Σάββατο." }] } }
      : { tool, input: { posts: [...new Set(words.match(/\br\d+(?=: [A-Z])/g))].map((id, i) => ({ id, topic: `${TOPICS[i % 4]} (${i + 1})`, angle: "Μια ερώτηση σε όποιον διαβάζει, και μια μικρή ιστορία από τον φούρνο.", day: null })) } };
    if (tool === "write_versions") return { tool, input: { versions: [{ text: "Έχεις φάει ποτέ ψωμί 48 ωρών;", hashtags: ["προζύμι"] }, { text: "48 ώρες. Τόσο περιμένει το ψωμί μας.", hashtags: [] }] } };
    const asked = ["linkedin", "x", "instagram", "facebook", "threads"].filter((p) => new RegExp(`for: [^.]*\\b${p}\\b`).test(words));
    return { tool: "write_posts", input: { posts: asked.map((platform) => ({ platform, text: "Το προζυμένιο μας ψήνεται 48 ώρες μετά το πρώτο ζύμωμα.", hashtags: [] })) } };
  },
});
const plan = () => store.post_plans[0];

try {
  app.setFlags({ "posts-month": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label;
    console.log(`\n== ${tag}: a month ==`);
    for (const t of Object.values(store)) t.length = 0;
    app.setFlags({ "posts-month": "staff" }); broken = false;
    const p = await app.open(origin, device), { page, press } = p;
    await page.goto(`${origin}/dashboard/posts`, { waitUntil: "networkidle" });
    await press("posts-month");
    check("before there is one, it says what to write", (await page.getByTestId("month-none").innerText()) === T.none);
    await p.shot(`posts-month-empty-${tag}`);
    const settled = app.ledger.settled.length;
    await p.say("Ο φούρνος μας και το προζυμένιο ψωμί");
    await page.getByTestId("month-plan").waitFor({ timeout: 30_000 });
    check("twelve posts in their weeks, each with a day, a network and a topic", (await page.getByTestId("month-row").count()) === 12 && plan()?.rows.length === 12 && (await page.getByTestId("month-topic").first().inputValue()).includes(TOPICS[0]));
    check("charged once, and no post is written", app.ledger.settled.length === settled + 1 && store.generated_posts.length === 0);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`posts-month-${tag}`);

    await page.getByTestId("month-topic").nth(1).fill("Το θέμα που έγραψα εγώ");
    check("a topic typed over is kept", Boolean(await until(() => plan().rows[1].topic === "Το θέμα που έγραψα εγώ")));
    await page.getByTestId("month-network").nth(1).selectOption("threads");
    check("and another network", Boolean(await until(() => plan().rows[1].platform === "threads")));

    console.log(`\n== ${tag}: a line becomes a post ==`);
    const first = plan().rows[0];
    await press(page.getByTestId("month-write").first());
    await page.getByTestId("month-open").first().waitFor({ timeout: 30_000 });
    await until(() => plan().rows[0].postsId);
    const made = store.generated_posts.at(-1), at = new Date(made.posts.posts[0].at);
    check("one post, on its own network and its own day", store.generated_posts.length === 1 && made.posts.posts.length === 1 && made.posts.posts[0].platform === first.platform && `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}` === first.day, [made.posts, first]);
    check("its line knows it", plan().rows[0].postsId === made.id && (await page.getByTestId("month-row").first().getAttribute("data-written")) === "true");
    // On a phone the plan is the whole screen: the field is behind it.
    if (device.touch) await press(page.getByTestId("tool-shell-back").first());
    await p.say("Το τρίτο να είναι πρόσκληση σε δοκιμή");
    check("changed with words: that one alone, and what is written stays", Boolean(await until(() => plan().rows[2].topic === "Πρόσκληση σε γευστική δοκιμή", 20_000)) && plan().rows[0].topic === first.topic && plan().rows[1].topic === "Το θέμα που έγραψα εγώ");

    console.log(`\n== ${tag}: two versions ==`);
    await press(page.getByTestId("month-open").first());
    await page.getByTestId("posts-stage").waitFor({ timeout: 15_000 });
    await press(page.getByTestId("post-versions").first());
    await page.getByTestId("post-version").first().waitFor({ timeout: 20_000 });
    check("A, B and C, with A there", (await page.getByTestId("post-version").allInnerTexts()).join("") === "ABC" && (await page.getByTestId("post-version").first().getAttribute("aria-pressed")) === "true" && store.generated_posts.at(-1).posts.posts[0].text.startsWith("Το προζυμένιο"));
    await press(page.getByTestId("post-version").nth(1));
    check("B takes its place and the first words are kept as A", Boolean(await until(() => store.generated_posts.at(-1).posts.posts[0].text === "Έχεις φάει ποτέ ψωμί 48 ωρών;", 10_000)) && store.generated_posts.at(-1).posts.posts[0].versions.some((v) => v.letter === "A" && v.text.startsWith("Το προζυμένιο")) && Boolean(await until(async () => (await page.getByTestId("post-words").first().inputValue()).startsWith("Έχεις φάει"))));
    await p.shot(`posts-versions-${tag}`);

    console.log(`\n== ${tag}: what did not come, and the switch ==`);
    await page.reload({ waitUntil: "networkidle" });
    await press("posts-month");
    await page.getByTestId("month-plan").waitFor({ timeout: 15_000 });
    check("the plan is there after a reload, as it was left", (await page.getByTestId("month-topic").nth(1).inputValue()) === "Το θέμα που έγραψα εγώ");
    broken = true;
    const charged = app.ledger.settled.length, posts = store.generated_posts.filter((r) => r.status === "done").length;
    await press(page.getByTestId("month-write").first());
    check("a post that did not come says so, and takes nothing", Boolean(await until(async () => (await page.getByText(T.failed).count()) > 0, 60_000)) && app.ledger.settled.length === charged && store.generated_posts.filter((r) => r.status === "done").length === posts);
    app.setFlags({ "posts-month": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/posts`, { waitUntil: "networkidle" }); return (await page.getByTestId("posts-month").count()) === 0; }, 90_000);
    check("with the switch closed Posts is as it was", (await page.getByTestId("posts-month").count()) === 0 && (await page.getByTestId("post-versions").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
