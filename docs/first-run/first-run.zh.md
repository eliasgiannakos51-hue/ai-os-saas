# The first run — zh

Everything a new person reads from the signup form to the first thing the product tells them about their own data: **708 strings**. The whole product is 9234, which is why this file exists.

**Start with tier 1. It is 29 sentences and it is the whole ask** — if you only ever read that, the round was worth doing. Tier 2 is 405 labels to skim. Tier 3 is the rest, listed so nothing is hidden.

**What to look for.** Not correctness alone — a sentence can be correct and still be wrong here. Does it sound like a person wrote it? Would you say it to a customer? Is a technical word translated that should have been left alone, or left in English when nobody would? Anything you would not say out loud is worth marking.

## Tier 1 — THE SENTENCES — read these (29)

_On the first screens, 12 words or more. This is prose somebody wrote, and prose is where a translation can be correct word by word and still read like nobody says that._

### signup

**`auth.signup.checkEmailBody`**

> EN — We sent a link to {email}. Open it to confirm your address and start using your account.

我们已向 {email} 发送了一个链接。打开它以确认地址并开始使用你的账户。

**`auth.signup.failed`**

> EN — We couldn't create the account. Check the details and try again — you have not been charged.

无法创建账户。请检查填写的信息后重试 — 未向你收费。

**`auth.signup.mustAgreeToTerms`**

> EN — You must agree to the Terms of Service and Privacy Policy to create an account.

您必须同意服务条款和隐私政策才能创建账户。

**`pricing.businessCardDescription`**

> EN — Start with Professional or Ultimate as your team's base, then invite members for +{price}/month each — everyone gets your plan's tier on their own account.

以 Professional 或 Ultimate 作为团队的基础方案，然后以每人 +{price}/月邀请成员——每个人都在自己的账户中获得你方案的等级。

### login

**`auth.login.emailNotConfirmed`**

> EN — Confirm your email first. We just sent a new link to your inbox.

请先确认你的邮箱。我们刚刚向你发送了新链接。

**`auth.login.failed`**

> EN — We couldn't sign you in. Check the email and password, or reset your password if you're not sure.

无法登录。请检查邮箱和密码，如不确定可重置密码。

**`auth.login.oauthFailed`**

> EN — That sign-in didn't complete. Try again, or use your email and password below.

该登录未完成。请重试，或在下方使用邮箱和密码登录。

### onboarding

**`dashboard.onboarding.description`**

> EN — Bring in some real data and the AI will tell you something about your business in the next two minutes.

导入一些真实数据，AI 会在两分钟内告诉你一些关于你业务的发现。

**`dashboard.onboarding.privacyNotice`**

> EN — Your data stays yours. It is stored privately, only you can read it, and it is never used to train anything. You can delete it, or your whole account, at any time.

你的数据始终属于你。它以私有方式存储，只有你能读取，且绝不会用于训练任何模型。你可以随时删除数据或整个账户。

**`dashboard.firstTask.lead`**

> EN — Pick something to get done now. The answer arrives in a few seconds.

选一件现在就要完成的事。几秒钟内就会得到回答。

**`dashboard.firstTask.tasks.explain.text`**

> EN — Explain in plain words what makes a good business description on Google

用简单的话解释一下，什么样的 Google 商家介绍才算好

**`dashboard.onboarding.analysingHint`**

> EN — Only real patterns from what you just imported. If there is not enough to be sure of anything, we will say so.

仅呈现你刚导入数据中真实存在的规律。若不足以下结论，我们会明说。

**`dashboard.onboarding.csvHint`**

> EN — CSV or tab-separated, up to {max}. We read it and show you what we found before anything is saved.

CSV 或制表符分隔，最大 {max}。我们会先读取并展示结果，然后才保存。

**`dashboard.onboarding.dateAmbiguous`**

> EN — Your dates could be either day/month or month/day — every one falls on or before the 12th, so we cannot tell. Which is it?

你的日期可能是 日/月 也可能是 月/日——所有日期都在 12 号或之前，我们无法判断。是哪一种？

**`dashboard.onboarding.firstFree`**

> EN — Your first import and analysis are free — they will not use any credits.

你的首次导入与分析是免费的，不会消耗任何积分。

**`dashboard.onboarding.noneNeedMore`**

> EN — There isn't enough here yet for anything to be worth calling a pattern. A few dozen rows with dates on them is usually the point where things start showing up — and we would rather say nothing than make something up.

目前的数据还不足以称为规律。通常几十行带日期的记录就会开始显现出一些东西——我们宁可不说，也不会编造。

**`dashboard.onboarding.pasteHint`**

> EN — A business plan, meeting notes, a list of clients. We pull out what can be recorded and leave the rest alone.

商业计划、会议记录、客户名单。我们会提取可记录的部分，其余保持不变。

**`dashboard.onboarding.sourceCsvHint`**

> EN — A CSV export from your broker, bank or CRM. We work out what each column is.

来自券商、银行或 CRM 的 CSV 导出文件。我们会判断每一列是什么。

**`dashboard.onboarding.sourceIntro`**

> EN — Pick whichever is easiest. Nothing here is required, and you can add more later.

选择最方便的方式。都不是必需的，之后还可以再添加。

**`dashboard.onboarding.sourcePasteHint`**

> EN — A business plan, notes, a list — we pull the structured bits out.

商业计划、笔记、清单——我们会提取其中的结构化内容。

### dashboard chrome

**`billingProblem.nextTry`**

> EN — We try again on {day}, at 10 in the morning, Greek time. If you change the card or pay before then, nothing else is needed.

我们将在{day}希腊时间上午 10 点再试一次。如果你在此之前换卡或付款,则无需其他操作。

**`billingProblem.nothingLost`**

> EN — Nothing was deleted. You sign in as always and download what you want. Once it is paid, everything opens again within minutes.

没有删除任何内容。你可以照常登录并下载所需内容。付款后几分钟内一切恢复。

**`billingProblem.pausedBody`**

> EN — The {amount} was not paid after every try. Your sites, apps and games do not open for others, and your agents and automations have stopped.

多次尝试后 {amount} 仍未付款。你的网站、应用和游戏对他人不可访问,智能体和自动化已停止。

**`billingProblem.personBody`**

> EN — The {amount} {card} needs your approval. It is not a refusal: open Billing and press Pay now.

{amount}({card})需要你确认。这不是拒付:请打开账单页并点“立即付款”。

**`common.searchFailed`**

> EN — Search is unavailable right now — this is not an empty result. Try again in a moment.

搜索暂时不可用——这不是“没有结果”。请稍后重试。

**`sampleData.bannerDetail`**

> EN — These entries are a demo — a small design studio's last three months. They are not yours.

这些条目是演示数据——一家小设计工作室最近三个月的记录，不是你的。

### first result

**`common.listCapped`**

> EN — Showing the most recent {count, number}. Older entries are still saved — use Search my records to find them.

显示最近的 {count, number} 条。更早的记录仍然保存着——用「搜索我的记录」可以找到它们。

**`dashboard.create.looksLikeQuestion`**

> EN — That looks like a question. Should I answer it, or record it?

这看起来像一个问题。要回答它，还是记录它？

**`dashboard.create.subtitle`**

> EN — Describe anything — a product idea, a trade, feedback from a user, a metric — and it lands in the right module automatically.

描述任何内容——一个产品创意、一笔交易、一条用户反馈、一项指标——它会自动归入正确的模块。

## Tier 2 — The labels — skim these (405)

_On the same screens, shorter than a sentence. Buttons, headings, menu items. A wrong one is usually obvious; you are looking for the one that means something else in your language._

### signup

**`auth.signup.agreeTerms`**

> EN — I agree to the

我同意

**`auth.signup.alreadyHaveAccount`**

> EN — Already have an account?

已有账户？

**`auth.signup.and`**

> EN — and

和

**`auth.signup.buildIntent`**

> EN — You will make: “{text}”

你要做的：“{text}”

**`auth.signup.change`**

> EN — change

更改

**`auth.signup.checkEmailTitle`**

> EN — Check your email

查看你的邮箱

**`auth.signup.chooseYourPlan`**

> EN — Choose your plan

选择你的方案

**`auth.signup.continue`**

> EN — Continue

继续

**`auth.signup.continueToPayment`**

> EN — Continue to Payment

继续支付

**`auth.signup.country`**

> EN — Country

国家/地区

**`auth.signup.countryPlaceholder`**

> EN — Select your country (optional)

选择你的国家/地区（可选）

**`auth.signup.createAccount`**

> EN — Create Account

创建账户

**`auth.signup.createYourAccount`**

> EN — Create your account

创建账户

**`auth.signup.discountCode`**

> EN — Discount code

优惠码

**`auth.signup.discountCodePlaceholder`**

> EN — Discount code (optional)

优惠码（可选）

**`auth.signup.email`**

> EN — Email

邮箱

**`auth.signup.inviteCode`**

> EN — Invite code

邀请码

**`auth.signup.inviteCodePlaceholder`**

> EN — Invite code (optional)

邀请码（可选）

**`auth.signup.logIn`**

> EN — Log in

登录

**`auth.signup.mostPopular`**

> EN — Most Popular

最受欢迎

**`auth.signup.password`**

> EN — Password

密码

**`auth.signup.passwordRequirementsNotMet`**

> EN — Please choose a password that meets every requirement above.

请选择满足以上所有要求的密码。

**`auth.signup.privacyPolicy`**

> EN — Privacy Policy

隐私政策

**`auth.signup.step`**

> EN — Step {step} of 2

第 {step} 步，共 2 步

**`auth.signup.termsOfService`**

> EN — Terms of Service

服务条款

**`auth.signup.working`**

> EN — Working...

处理中...

**`pricing.businessFeatureBase`**

> EN — Choose Professional or Ultimate as your base plan

选择 Professional 或 Ultimate 作为基础方案

**`pricing.businessFeatureFreeOnUltimate`**

> EN — Team seats included free on Ultimate

Ultimate 方案免费包含团队席位

**`pricing.businessFeatureFullAccess`**

> EN — Every member gets your plan's tier on their own account

每位成员在自己的账户中获得你方案的等级

**`pricing.businessFeatureManage`**

> EN — Manage seats anytime from Team settings

随时在团队设置中管理席位

**`pricing.businessSubtitle`**

> EN — For teams building together

为共同打造的团队而生

**`pricing.businessTitle`**

> EN — Business

商业版

**`pricing.custom`**

> EN — Custom

定制

**`pricing.features.creditsPerMonth`**

> EN — {count, plural, one {# credit} other {# credits}}/month

{count} 积分/月

**`pricing.features.customCredits`**

> EN — Custom credits

定制积分

**`pricing.perMonth`**

> EN — /month

/月

**`pricing.rows.accountAndPrivacy`**

> EN — Export or delete your account

导出或删除你的账户

**`pricing.rows.agentRunsPerHour`**

> EN — Agent runs

智能体运行次数

**`pricing.rows.aiAgents`**

> EN — Scheduled web-research agents

定时网络搜索代理

**`pricing.rows.aiChat`**

> EN — Ask me

问我

**`pricing.rows.aiMemory`**

> EN — AI Memory

AI 记忆

**`pricing.rows.askYourData`**

> EN — Ask your own records

向你自己的记录提问

**`pricing.rows.automation`**

> EN — Automation

自动化

**`pricing.rows.backgroundJobs`**

> EN — Work that runs in the background

后台运行的任务

**`pricing.rows.buildLogs`**

> EN — Website, app, image and video logs

网站、应用、图片和视频的记录

**`pricing.rows.businessLogs`**

> EN — My records

我的记录

**`pricing.rows.chatMemory`**

> EN — Facts remembered in chat

对话记住的信息

**`pricing.rows.chatPins`**

> EN — Pinned conversations

置顶的对话

**`pricing.rows.coding`**

> EN — AI Coding

AI 编程

**`pricing.rows.contactSupport`**

> EN — Contact form

联系表单

**`pricing.rows.createStudio`**

> EN — Describe it, it opens the right tool

描述一下，它会打开合适的工具

**`pricing.rows.creditsPerMonth`**

> EN — Credits / month

每月额度

**`pricing.rows.customAiPersona`**

> EN — Custom assistant name

自定义助手名称

**`pricing.rows.deepResearch`**

> EN — Deep Research runs / month

每月深度研究次数

**`pricing.rows.documents`**

> EN — Documents

文档

**`pricing.rows.fileQuestionsPerHour`**

> EN — Questions about a file

针对文件的提问

**`pricing.rows.files`**

> EN — Files stored

已存储文件

**`pricing.rows.fileUploadsPerHour`**

> EN — File uploads

文件上传次数

**`pricing.rows.freeChatMessages`**

> EN — Free chat messages / month

每月免费聊天消息

**`pricing.rows.games`**

> EN — Games

游戏

**`pricing.rows.helpCentre`**

> EN — Help Centre

帮助中心

**`pricing.rows.integrationReadsPerHour`**

> EN — Reads from a connected account

从已连接账户读取的次数

**`pricing.rows.integrations`**

> EN — Connected integrations

已连接的集成

**`pricing.rows.ionexaPayments`**

> EN — Ionexa Payments

Ionexa Payments

**`pricing.rows.listRowsShown`**

> EN — Rows shown in one list

每个列表显示的行数

**`pricing.rows.meetings`**

> EN — Meetings → actions

会议 → 行动

**`pricing.rows.missionControl`**

> EN — Goals & Plans

目标与计划

**`pricing.rows.notes`**

> EN — Notes

笔记

**`pricing.rows.notifications`**

> EN — Notifications and reminders

通知与提醒

**`pricing.rows.pilot`**

> EN — IOWork

IOWork

**`pricing.rows.posts`**

> EN — Posts

帖子

**`pricing.rows.predictions`**

> EN — Predictions

规律

**`pricing.rows.presentations`**

> EN — Presentations

演示文稿

**`pricing.rows.projects`**

> EN — Projects

项目

**`pricing.rows.publishedSites`**

> EN — Published websites

已发布网站

**`pricing.rows.recordSearch`**

> EN — Record search across modules

跨模块记录搜索

**`pricing.rows.siteEditsPerDay`**

> EN — Live edits per site

每个站点的实时修改次数

**`pricing.rows.siteVersionsKept`**

> EN — Versions kept per site

每个站点保留的版本数

**`pricing.rows.storage`**

> EN — Storage

存储空间

**`pricing.rows.teamCollaboration`**

> EN — Members get your plan

成员获得你的方案

**`pricing.rows.teamMembers`**

> EN — Team members

团队成员

**`pricing.rows.teamSeatsAddOn`**

> EN — Team seats

团队席位

**`pricing.rows.voiceClipLength`**

> EN — Longest recording (minutes)

单次录音时长上限（分钟）

**`pricing.rows.voiceMinutes`**

> EN — Voice minutes / month

语音分钟数 / 月

**`pricing.rows.websiteBuilder`**

> EN — Website Builder

Website Builder

**`pricing.rows.websiteImageStorage`**

> EN — Storage for website photos

网站图片的存储空间

**`pricing.values.custom`**

> EN — Custom

定制

**`pricing.values.included`**

> EN — Included

已包含

**`pricing.values.minutesPerMonth`**

> EN — min/month

分钟/月

**`pricing.values.no`**

> EN — Not included

不包含

**`pricing.values.perDay`**

> EN — /day

/天

**`pricing.values.perHour`**

> EN — /hour

/小时

**`pricing.values.perSeat`**

> EN — +{currency}{price}/seat

+{currency}{price}/席位

**`pricing.values.unlimited`**

> EN — Unlimited

无限

**`pricing.values.yes`**

> EN — Included

包含

**`auth.generateStrongPassword`**

> EN — Generate strong password

生成高强度密码

**`auth.social.continueWithGoogle`**

> EN — Continue with Google

使用 Google 继续

**`auth.social.genericError`**

> EN — Couldn't start Google sign-in. Please try again.

无法启动 Google 登录,请重试。

**`auth.social.orContinueWithEmail`**

> EN — or continue with email

或使用邮箱继续

**`auth.splash.loading`**

> EN — Loading workspace...

正在加载工作区…

**`auth.splash.ready`**

> EN — Ready.

准备就绪。

**`auth.splash.syncing`**

> EN — Syncing data...

正在同步数据…

**`common.hidePassword`**

> EN — Hide password

隐藏密码

**`common.showPassword`**

> EN — Show password

显示密码

### login

**`auth.login.email`**

> EN — Email

邮箱

**`auth.login.forgotPassword`**

> EN — Forgot password?

忘记密码？

**`auth.login.logIn`**

> EN — Log In

登录

**`auth.login.noAccount`**

> EN — No account yet?

还没有账户？

**`auth.login.password`**

> EN — Password

密码

**`auth.login.rateLimited`**

> EN — Too many attempts. Please try again later.

尝试次数过多。请稍后再试。

**`auth.login.resetSuccess`**

> EN — Password updated — sign in with your new password.

密码已更新——请使用新密码登录。

**`auth.login.sharedSignInFirst`**

> EN — Sign in to save what you shared.

登录后即可保存你分享的内容。

**`auth.login.signUp`**

> EN — Sign up

注册

**`auth.login.welcomeBack`**

> EN — Welcome back

欢迎回来

**`auth.login.working`**

> EN — Working...

处理中...

### onboarding

**`dashboard.onboarding.title`**

> EN — Let's make this yours

让它成为你的

**`dashboard.firstTask.cost`**

> EN — Free, within this month's free messages.

免费，在本月免费消息额度内。

**`dashboard.firstTask.import`**

> EN — Bring your data from a CSV file

从 CSV 文件导入你的数据

**`dashboard.firstTask.ownLabel`**

> EN — Or write what you want

或者写下你想要的

**`dashboard.firstTask.ownPlaceholder`**

> EN — Or write what you want done…

或者写下你想完成的事…

**`dashboard.firstTask.send`**

> EN — Start

开始

**`dashboard.firstTask.skip`**

> EN — Skip

跳过

**`dashboard.firstTask.tasks.explain.label`**

> EN — Learn

了解

**`dashboard.firstTask.tasks.plan.label`**

> EN — Plan

规划

**`dashboard.firstTask.tasks.plan.text`**

> EN — Make me a plan to find my first customers this month

帮我制定一个本月找到第一批客户的计划

**`dashboard.firstTask.tasks.write.label`**

> EN — Write

写作

**`dashboard.firstTask.tasks.write.text`**

> EN — Write a short email asking a supplier for a quote

写一封简短的邮件，向供应商询价

**`dashboard.onboarding.analyseError`**

> EN — That file could not be read.

无法读取该文件。

**`dashboard.onboarding.analysing`**

> EN — Looking for patterns in your data…

正在你的数据中寻找规律…

**`dashboard.onboarding.chooseAnother`**

> EN — Choose a different file

换一个文件

**`dashboard.onboarding.chooseFile`**

> EN — Choose a file

选择文件

**`dashboard.onboarding.counts`**

> EN — {ready} of {total} rows are ready to import

{total} 行中有 {ready} 行可导入

**`dashboard.onboarding.csvTitle`**

> EN — Upload your spreadsheet

上传你的表格

**`dashboard.onboarding.dateOrder.dmy`**

> EN — Day / month

日 / 月

**`dashboard.onboarding.dateOrder.mdy`**

> EN — Month / day

月 / 日

**`dashboard.onboarding.extract`**

> EN — Pull out the entries

提取条目

**`dashboard.onboarding.goals.agency`**

> EN — An agency or small business

代理机构或小型企业

**`dashboard.onboarding.goals.freelance`**

> EN — Freelance income and clients

自由职业收入与客户

**`dashboard.onboarding.goals.other`**

> EN — Something else

其他

**`dashboard.onboarding.goals.startup`**

> EN — A startup I'm building

我正在创业

**`dashboard.onboarding.goals.trading`**

> EN — My trading

我的交易

**`dashboard.onboarding.goalTitle`**

> EN — What do you mostly want to keep on top of?

你主要想掌握什么？

**`dashboard.onboarding.goToDashboard`**

> EN — Go to your dashboard

前往你的仪表板

**`dashboard.onboarding.ignoreColumn`**

> EN — — ignore this column —

— 忽略此列 —

**`dashboard.onboarding.imported`**

> EN — {count, plural, one {# row imported} other {# rows imported}}

已导入 {count} 行

**`dashboard.onboarding.importedSummary`**

> EN — {count, plural, one {# row is} other {# rows are}} now in your account.

现在你的账户中有 {count} 行数据。

**`dashboard.onboarding.importError`**

> EN — The import did not go through.

导入未能完成。

**`dashboard.onboarding.importing`**

> EN — Importing…

正在导入…

**`dashboard.onboarding.importRows`**

> EN — {count, plural, one {Import # row} other {Import # rows}}

导入 {count} 行

**`dashboard.onboarding.insightsError`**

> EN — The analysis did not finish.

分析未能完成。

**`dashboard.onboarding.insightsTitle`**

> EN — Here's what I found

这是我的发现

**`dashboard.onboarding.looksLike`**

> EN — This looks like: {label}.

这看起来是：{label}。

**`dashboard.onboarding.mapColumn`**

> EN — Map the column {column}

映射列 {column}

**`dashboard.onboarding.mappingTitle`**

> EN — Which column is which — change anything we got wrong

各列的含义——如有错误请修改

**`dashboard.onboarding.noneTitle`**

> EN — Nothing solid to report yet

暂时还没有可靠的发现

**`dashboard.onboarding.noneYet`**

> EN — Add a bit more and run this again from your dashboard.

再添加一些数据，然后从仪表板重新运行。

**`dashboard.onboarding.nothingInText`**

> EN — There was nothing in that text worth recording as an entry.

这段文字中没有值得记录的内容。

**`dashboard.onboarding.pastePlaceholder`**

> EN — Paste your text here…

在此粘贴文字…

**`dashboard.onboarding.pasteTitle`**

> EN — Paste anything

粘贴任何内容

**`dashboard.onboarding.previewSource`**

> EN — From your file

来自你的文件

**`dashboard.onboarding.previewStored`**

> EN — Stored as

保存为

**`dashboard.onboarding.previewTitle`**

> EN — What will actually be stored

实际将被保存的内容

**`dashboard.onboarding.reading`**

> EN — Reading…

正在读取…

**`dashboard.onboarding.skip`**

> EN — Skip for now

暂时跳过

**`dashboard.onboarding.skippedRows`**

> EN — {count} skipped

跳过 {count} 行

**`dashboard.onboarding.sourceCsv`**

> EN — Upload a spreadsheet

上传表格

**`dashboard.onboarding.sourceIntegrations`**

> EN — Connect Gmail or Drive

连接 Gmail 或 Drive

**`dashboard.onboarding.sourceIntegrationsHint`**

> EN — Read-only, and only what you approve.

只读，且仅限你授权的范围。

**`dashboard.onboarding.sourceManual`**

> EN — I'll add things myself

我自己手动添加

**`dashboard.onboarding.sourceManualHint`**

> EN — Go straight to the dashboard and start from scratch.

直接进入仪表板，从零开始。

**`dashboard.onboarding.sourcePaste`**

> EN — Paste some text

粘贴一段文字

**`dashboard.onboarding.sourceTitle`**

> EN — Bring your data in

导入你的数据

**`dashboard.onboarding.stepLabel`**

> EN — Step {step} of {total}

第 {step} 步，共 {total} 步

**`dashboard.onboarding.tooLarge`**

> EN — Spreadsheets must be {max} or smaller.

表格文件不得超过 {max}。

**`dashboard.onboarding.truncated`**

> EN — only the first rows were read

仅读取了前面的行

**`promise.oneSentence`**

> EN — The AI that already knows your work. Ask it anything.

已经了解你工作的 AI。什么都可以问它。

### dashboard chrome

**`achievements.firstEntry.title`**

> EN — First {module} Entry

{module}的首次记录

**`achievements.unlockedToast`**

> EN — Achievement unlocked: {achievement}

成就已解锁:{achievement}

**`billingProblem.card`**

> EN — on the card ending in {last4}

尾号 {last4} 的卡

**`billingProblem.failedBody`**

> EN — Your Ionexa subscription, {amount}, could not be charged {card}.

你的 Ionexa 订阅费 {amount} 未能扣款({card})。

**`billingProblem.failedTitle`**

> EN — The payment of {amount} did not go through

{amount} 的付款未成功

**`billingProblem.pausedTitle`**

> EN — What you publish is paused

你发布的内容已暂停

**`billingProblem.pay`**

> EN — Pay now

立即付款

**`billingProblem.personTitle`**

> EN — Your bank asks you to approve the payment

银行要求你确认付款

**`billingProblem.reasons.bank`**

> EN — The bank did not say why.

银行未说明原因。

**`billingProblem.reasons.card`**

> EN — The bank did not accept this card.

银行未接受此卡。

**`billingProblem.reasons.expired`**

> EN — The card has expired.

该卡已过期。

**`billingProblem.reasons.funds`**

> EN — The bank says there was not enough money.

银行表示余额不足。

**`billingProblem.see`**

> EN — See Billing

查看账单

**`billingProblem.yourCard`**

> EN — on your card

你的卡

**`common.accountMenu`**

> EN — Account menu

账户菜单

**`common.commandPalette`**

> EN — Command palette

命令面板

**`common.createStudio`**

> EN — Make anything

创建任何东西

**`common.creditsTooltip`**

> EN — Credits remaining — buy more in Settings

剩余额度 — 可在设置中购买更多

**`common.creditsUnlimited`**

> EN — Unlimited

无限制

**`common.dismissToastAria`**

> EN — {message} — press Enter to dismiss

{message} — 按 Enter 键关闭

**`common.jumpToPage`**

> EN — Jump to a module or page...

跳转到模块或页面...

**`common.loading`**

> EN — Loading...

加载中...

**`common.noMatches`**

> EN — No matches for “{query}”

没有找到与“{query}”匹配的结果

**`common.offline.checking`**

> EN — Checking…

检查中…

**`common.offline.retry`**

> EN — Try again

重试

**`common.offline.showingCached`**

> EN — Nothing on this page is updating.

此页面上的内容不会更新。

**`common.offline.showingCachedAge`**

> EN — Nothing here is updating — this was loaded {minutes} min ago.

这里的内容不会更新 —— 于 {minutes} 分钟前加载。

**`common.offline.stillOffline`**

> EN — Still no connection.

仍然没有连接。

**`common.offline.title`**

> EN — You're offline.

你已离线。

**`common.ownerAccessTooltip`**

> EN — Owner access — unlimited credits

所有者权限 — 无限额度

**`common.paletteClose`**

> EN — close

关闭

**`common.paletteNavigate`**

> EN — navigate

导航

**`common.paletteSelect`**

> EN — select

选择

**`common.problem`**

> EN — A problem?

遇到问题了？

**`common.search`**

> EN — Search anything...

搜索任何内容...

**`credits.freeMessage`**

> EN — Free message · {count} left this month

免费消息 · 本月剩余 {count} 条

**`credits.notRight.ask`**

> EN — This is not right

这不合适

**`credits.unlimited`**

> EN — Unlimited — no credits used

无限 — 未使用积分

**`credits.unlimitedWouldHaveCost`**

> EN — Unlimited — would have cost {count, plural, one {# credit} other {# credits}}

无限 — 将花费 {count} 积分

**`credits.used`**

> EN — {count, plural, one {Used # credit} other {Used # credits}}

已使用 {count} 积分

**`credits.usedWithRemaining`**

> EN — {count, plural, one {Used # credit} other {Used # credits}} · {remaining} left

已使用 {count} 积分 · 剩余 {remaining}

**`dashboard.search.dates.30d`**

> EN — 30 days

30 天

**`dashboard.search.dates.365d`**

> EN — 1 year

1 年

**`dashboard.search.dates.7d`**

> EN — 7 days

7 天

**`dashboard.search.dates.any`**

> EN — Any time

不限时间

**`dashboard.search.filters.all`**

> EN — All

全部

**`dashboard.search.filters.date`**

> EN — Date

日期

**`dashboard.search.filters.module`**

> EN — Module

模块

**`dashboard.search.filters.type`**

> EN — Type

类型

**`dashboard.search.kinds.agent`**

> EN — Agents

智能体

**`dashboard.search.kinds.chat`**

> EN — Conversations

对话

**`dashboard.search.kinds.file`**

> EN — Files

文件

**`dashboard.search.kinds.help`**

> EN — Help

帮助

**`dashboard.search.kinds.mission`**

> EN — Plans

计划

**`dashboard.search.kinds.module`**

> EN — Entries

记录

**`dashboard.search.kinds.page`**

> EN — Pages

页面

**`dashboard.search.kinds.research`**

> EN — Research

研究

**`dashboard.search.kinds.website`**

> EN — Websites

网站

**`sampleData.banner`**

> EN — Sample data

示例数据

**`sampleData.clear`**

> EN — Remove the sample

移除示例

**`sampleData.clearFailed`**

> EN — That did not work.

没有成功。

**`sampleData.clearing`**

> EN — Removing…

移除中…

**`sidebar.closeMenu`**

> EN — Close menu

关闭菜单

**`sidebar.items.activity`**

> EN — Activity

动态

**`sidebar.items.affiliate`**

> EN — Affiliate

推广合作

**`sidebar.items.agents`**

> EN — AI that works for you

为你干活的 AI

**`sidebar.items.aiMemory`**

> EN — What it remembers

它记得什么

**`sidebar.items.analytics`**

> EN — Analytics

数据统计

**`sidebar.items.appBuilder`**

> EN — Apps

应用

**`sidebar.items.apps`**

> EN — App ideas

应用点子

**`sidebar.items.automation`**

> EN — Automation

自动化

**`sidebar.items.automationFlow`**

> EN — Automation flow

自动化流程

**`sidebar.items.browserAgent`**

> EN — Browser agent

浏览器代理

**`sidebar.items.business`**

> EN — My business

我的生意

**`sidebar.items.businessAccounting`**

> EN — Accounting

会计

**`sidebar.items.businessCrm`**

> EN — CRM

客户关系管理

**`sidebar.items.businessFinance`**

> EN — Company Finance

公司财务

**`sidebar.items.businessHealth`**

> EN — How the business is doing

生意怎么样

**`sidebar.items.businessHr`**

> EN — HR

人力资源

**`sidebar.items.businessInventory`**

> EN — Inventory

库存

**`sidebar.items.businessLegal`**

> EN — Legal

法务

**`sidebar.items.businessMarketing`**

> EN — Marketing

市场营销

**`sidebar.items.businessProcurement`**

> EN — Procurement

采购

**`sidebar.items.businessSupport`**

> EN — Customer Support

客户支持

**`sidebar.items.calendar`**

> EN — Calendar

日历

**`sidebar.items.campaigns`**

> EN — Campaign ideas

营销点子

**`sidebar.items.chat`**

> EN — Ask me

问我

**`sidebar.items.coding`**

> EN — Coding

编程

**`sidebar.items.competitors`**

> EN — Competitors

竞争对手

**`sidebar.items.computerAgent`**

> EN — Computer agent

电脑代理

**`sidebar.items.connectApis`**

> EN — APIs

API 接口

**`sidebar.items.connectBanking`**

> EN — Banking

银行

**`sidebar.items.connectCalendar`**

> EN — Calendar Sync

日历同步

**`sidebar.items.connectCrm`**

> EN — CRM Connector

CRM 连接器

**`sidebar.items.connectDataSources`**

> EN — Data Sources

数据源

**`sidebar.items.connectDrive`**

> EN — Google Drive

Google Drive

**`sidebar.items.connectEmail`**

> EN — Email

邮件

**`sidebar.items.connectGithub`**

> EN — GitHub

GitHub

**`sidebar.items.connectIot`**

> EN — IoT Devices

物联网设备

**`sidebar.items.connectMcp`**

> EN — MCP

MCP

**`sidebar.items.connectSlack`**

> EN — Slack

Slack

**`sidebar.items.content`**

> EN — Content

内容

**`sidebar.items.costs`**

> EN — Costs

成本

**`sidebar.items.dataAnalysis`**

> EN — See what the numbers say

看看数字怎么说

**`sidebar.items.decisions`**

> EN — Decisions

决策

**`sidebar.items.deepResearch`**

> EN — Look into it properly

好好查一下

**`sidebar.items.design`**

> EN — Design

设计

**`sidebar.items.documents`**

> EN — Documents

文档

**`sidebar.items.engCloud`**

> EN — Cloud

云

**`sidebar.items.engCode`**

> EN — Code

代码

**`sidebar.items.engDatabases`**

> EN — Database Ops

数据库运维

**`sidebar.items.engDeployment`**

> EN — Deployment

部署

**`sidebar.items.engDevops`**

> EN — DevOps

DevOps

**`sidebar.items.engInfrastructure`**

> EN — Infrastructure

基础设施

**`sidebar.items.engMonitoring`**

> EN — Service Monitoring

服务监控

**`sidebar.items.engSecurity`**

> EN — Security

安全

**`sidebar.items.engTesting`**

> EN — Testing

测试

**`sidebar.items.favorites`**

> EN — Favorites

收藏

**`sidebar.items.feedback`**

> EN — Feedback

反馈

**`sidebar.items.files`**

> EN — Files

文件

**`sidebar.items.finance`**

> EN — Finances

财务

**`sidebar.items.footage`**

> EN — Videos and sound

视频与声音

**`sidebar.items.formSubmissions`**

> EN — Form submissions

表单提交

**`sidebar.items.games`**

> EN — Games

游戏

**`sidebar.items.help`**

> EN — Help Centre

帮助中心

**`sidebar.items.home`**

> EN — Home

主页

**`sidebar.items.ideas`**

> EN — Ideas

创意

**`sidebar.items.images`**

> EN — Image ideas

图片点子

**`sidebar.items.imageTool`**

> EN — Image

图片

**`sidebar.items.integrations`**

> EN — Integrations

集成

**`sidebar.items.knowledge`**

> EN — Knowledge

知识

**`sidebar.items.knowledgeGraph`**

> EN — Knowledge Graph

知识图谱

**`sidebar.items.learning`**

> EN — Learning

学习

**`sidebar.items.library`**

> EN — Library

资料库

**`sidebar.items.marketplace`**

> EN — Ready-made helpers

现成的助手

**`sidebar.items.meetings`**

> EN — Meetings

会议

**`sidebar.items.memory`**

> EN — Search my records

搜索我的记录

**`sidebar.items.mine`**

> EN — Library

资料库

**`sidebar.items.missionControl`**

> EN — Goals & Plans

目标与计划

**`sidebar.items.monitoring`**

> EN — Monitoring

监控

**`sidebar.items.music`**

> EN — Music

音乐

**`sidebar.items.myStuff`**

> EN — My Stuff

我的资料

**`sidebar.items.newEntry`**

> EN — New entry

新记录

**`sidebar.items.operations`**

> EN — Operations

运营

**`sidebar.items.payments`**

> EN — Payments

收款

**`sidebar.items.personalFinance`**

> EN — Personal Finance

个人理财

**`sidebar.items.personalHabits`**

> EN — Habits

习惯

**`sidebar.items.personalHealth`**

> EN — Health

健康

**`sidebar.items.personalJournal`**

> EN — Journaling

日志

**`sidebar.items.personalLifeOs`**

> EN — Life OS

生活系统

**`sidebar.items.personalShopping`**

> EN — Shopping

购物

**`sidebar.items.personalTravel`**

> EN — Travel

旅行

**`sidebar.items.pilot`**

> EN — IOWork

IOWork

**`sidebar.items.posts`**

> EN — Posts

帖子

**`sidebar.items.predictions`**

> EN — Predictions

规律

**`sidebar.items.presentations`**

> EN — Presentations

演示文稿

**`sidebar.items.products`**

> EN — Products

产品

**`sidebar.items.productWorkflow`**

> EN — Product Workflow

产品工作流

**`sidebar.items.projects`**

> EN — Projects

项目

**`sidebar.items.published`**

> EN — Live sites

已上线网站

**`sidebar.items.records`**

> EN — My records

我的记录

**`sidebar.items.reflection`**

> EN — Your week

你的一周

**`sidebar.items.research`**

> EN — Research

研究

**`sidebar.items.routing`**

> EN — Which AI is used

用的是哪个 AI

**`sidebar.items.sales`**

> EN — Sales

销售

**`sidebar.items.scheduledJobs`**

> EN — Scheduled Jobs

定时任务

**`sidebar.items.settings`**

> EN — Settings

设置

**`sidebar.items.sheets`**

> EN — Sheets

表格

**`sidebar.items.skills`**

> EN — Skills

技能

**`sidebar.items.systemHealth`**

> EN — System Health

系统健康

**`sidebar.items.tasks`**

> EN — Tasks

任务

**`sidebar.items.team`**

> EN — Team

团队

**`sidebar.items.timeline`**

> EN — History

历史

**`sidebar.items.trading`**

> EN — Trading

交易

**`sidebar.items.tradingJournal`**

> EN — Trading journal

交易日志

**`sidebar.items.tradingWorkflow`**

> EN — Trading Workflow

交易工作流

**`sidebar.items.translations`**

> EN — Translations

译文

**`sidebar.items.usage`**

> EN — Where the credits went

积分用在了哪里

**`sidebar.items.verifyCode`**

> EN — Code Verification

代码验证

**`sidebar.items.verifyData`**

> EN — Data Validation

数据校验

**`sidebar.items.verifyFacts`**

> EN — Fact Checking

事实核查

**`sidebar.items.verifyOutput`**

> EN — Output Evaluation

输出评估

**`sidebar.items.verifyRedTeam`**

> EN — Red Teaming

红队演练

**`sidebar.items.verifySecurity`**

> EN — Security Testing

安全测试

**`sidebar.items.verifySources`**

> EN — Source Verification

来源核实

**`sidebar.items.videos`**

> EN — Video ideas

视频点子

**`sidebar.items.voice`**

> EN — Voice

语音

**`sidebar.items.waiting`**

> EN — Approvals waiting

待批准事项

**`sidebar.items.websiteBuilder`**

> EN — Build a site

做个网站

**`sidebar.items.websites`**

> EN — Website plans

网站计划

**`sidebar.items.workflows`**

> EN — Workflows

工作流

**`sidebar.rail.allTools`**

> EN — All tools

全部工具

**`sidebar.rail.coding`**

> EN — Coding

编程

**`sidebar.rail.ionexaChat`**

> EN — Ionexa Chat

Ionexa 聊天

**`sidebar.rail.label`**

> EN — Main

主菜单

**`sidebar.rail.pin`**

> EN — Pin {tool}

固定 {tool}

**`sidebar.rail.recentTools`**

> EN — Recent tools

最近使用的工具

**`sidebar.rail.remove`**

> EN — Remove {tool} from Recent tools

从最近使用中移除 {tool}

**`sidebar.rail.saveFailed`**

> EN — Could not save that change. Try again.

无法保存此更改，请重试。

**`sidebar.rail.settings`**

> EN — Settings

设置

**`sidebar.rail.unpin`**

> EN — Unpin {tool}

取消固定 {tool}

**`sidebar.rail.untitledChat`**

> EN — New conversation

新对话

**`sidebar.tabs.balance`**

> EN — Balance: {amount} credits

余额：{amount} 积分

**`sidebar.tabs.balanceEmpty`**

> EN — No credits left

积分已用完

**`sidebar.tabs.balanceLow`**

> EN — Low balance: {amount} credits

余额不足：{amount} 积分

**`sidebar.tabs.balanceUnlimited`**

> EN — Unlimited credits

无限积分

**`sidebar.tabs.label`**

> EN — Main navigation

主导航

### first result

**`dashboard.ideas.loadError`**

> EN — Could not load your ideas: {message}

无法加载你的创意：{message}

**`errors.boundary.section`**

> EN — This section could not be displayed.

无法显示此板块。

**`errors.boundary.sectionBody`**

> EN — The rest of the page is unaffected. Reloading usually fixes it.

页面其余部分不受影响。刷新通常可以解决。

**`dashboard.create.answeredNotFiled`**

> EN — This was a question, so nothing was filed.

这是一个问题，因此没有记录任何内容。

**`dashboard.create.answerItInstead`**

> EN — Answer it

回答它

**`dashboard.create.continueInChat`**

> EN — Continue in Chat

在聊天中继续

**`dashboard.create.loggedTo`**

> EN — Logged to:

已记录到：

**`dashboard.create.recordItAnyway`**

> EN — Record it anyway

仍然记录

**`dashboard.create.title`**

> EN — Create Anything

创建任何内容

**`dashboard.create.viewModule`**

> EN — View {module} →

查看 {module} →

**`dashboard.createAnything.accomplishPlaceholder`**

> EN — What do you want to accomplish?

你想完成什么？

**`dashboard.createAnything.attachImage`**

> EN — Attach image

附加图片

**`dashboard.createAnything.clarifyAnswerPlaceholder`**

> EN — Your answer...

你的回答...

**`dashboard.createAnything.clarifyContinue`**

> EN — Continue

继续

**`dashboard.createAnything.clarifySkip`**

> EN — Skip, log it anyway

跳过，仍然记录

**`dashboard.createAnything.clarifyTitle`**

> EN — A couple of quick questions:

几个简短的问题：

**`dashboard.createAnything.describePlaceholder`**

> EN — Describe your idea in detail...

详细描述你的想法...

**`dashboard.createAnything.removeImage`**

> EN — Remove image

移除图片

**`dashboard.createAnything.send`**

> EN — Send

发送

**`dashboard.createAnything.uploadError`**

> EN — Could not upload one or more images.

有一张或多张图片上传失败。

**`errors.creditHistory`**

> EN — See credit history

查看 credits 记录

**`errors.retry`**

> EN — Try again

重试

## Tier 3 — Further in — only if you have time (274)

_Reachable from these screens but deeper in: shared components, error states, things that may never appear. Listed so nothing is hidden, not because it is the best use of an hour._

### onboarding

**`common.close`**

> EN — Close

关闭

**`common.readMore`**

> EN — Read more

了解更多

**`common.whatIsThisPage`**

> EN — What is this page?

这个页面是什么？

**`dashboard.insights.basedOn`**

> EN — from {count, plural, one {# of your entries} other {# of your entries}}

来自你的 {count} 条记录

**`dashboard.insights.checkIt`**

> EN — Check it yourself

自己核对

**`dashboard.insights.dismiss`**

> EN — Dismiss this

忽略此项

**`dashboard.insights.dismissError`**

> EN — That could not be dismissed.

无法忽略该项。

**`dashboard.insights.hideNumbers`**

> EN — Hide the numbers

隐藏数据

**`dashboard.insights.showNumbers`**

> EN — Show the numbers

查看数据

**`promise.greeting.afternoon`**

> EN — Good afternoon

下午好

**`promise.greeting.evening`**

> EN — Good evening

晚上好

**`promise.greeting.morning`**

> EN — Good morning

早上好

**`errors.codes.conflict.next`**

> EN — Reload the page to see the current version, then redo your change.

请重新加载页面查看当前版本，然后重做你的修改。

**`errors.codes.conflict.what`**

> EN — Someone — or another tab — changed this while you were working on it.

在你操作期间，其他人或另一个标签页修改了它。

**`errors.codes.fileTooLarge.next`**

> EN — Split it, or upload a smaller version.

请拆分文件，或上传较小的版本。

**`errors.codes.fileTooLarge.what`**

> EN — That file is too big.

该文件过大。

**`errors.codes.forbidden.next`**

> EN — Open Settings › Billing to see which plan covers it.

打开「设置 › 账单」查看哪个方案包含它。

**`errors.codes.forbidden.what`**

> EN — Your plan doesn't include this.

你的方案不包含此功能。

**`errors.codes.hourlyLimit.next`**

> EN — It counts the last 60 minutes, so it opens again within the hour.

它按最近 60 分钟计算，一小时内会重新开放。

**`errors.codes.hourlyLimit.what`**

> EN — You've reached the limit of AI requests for one hour.

你已达到每小时 AI 请求的上限。

**`errors.codes.insufficientCredits.next`**

> EN — Buy credits in Settings, or wait for your monthly reset.

可在「设置」中购买 credits，或等待每月重置。

**`errors.codes.insufficientCredits.what`**

> EN — You don't have enough credits for this.

你的 credits 不足以完成此操作。

**`errors.codes.invalidInput.next`**

> EN — Check the highlighted fields and send it again.

请检查标记出的字段后重新提交。

**`errors.codes.invalidInput.what`**

> EN — Something in the form wasn't accepted.

表单中有内容未被接受。

**`errors.codes.notAuthenticated.next`**

> EN — Sign in again and repeat the action — nothing you had entered is lost.

请重新登录并再次执行该操作 — 你输入的内容都还在。

**`errors.codes.notAuthenticated.what`**

> EN — You're signed out.

你已退出登录。

**`errors.codes.notFound.next`**

> EN — It was probably deleted. Go back to the list and pick another one.

它可能已被删除。请返回列表另选一项。

**`errors.codes.notFound.what`**

> EN — This no longer exists.

该内容已不存在。

**`errors.codes.offline.next`**

> EN — Check your connection and try again.

请检查网络连接后重试。

**`errors.codes.offline.what`**

> EN — Your device couldn't reach us.

你的设备无法连接到我们。

**`errors.codes.planLimit.next`**

> EN — Delete something you no longer need, or upgrade in Settings › Billing.

删除不再需要的内容，或在「设置 › 账单」中升级。

**`errors.codes.planLimit.what`**

> EN — You've reached the limit of your plan.

你已达到当前方案的上限。

**`errors.codes.platformLimit.next`**

> EN — It opens again when the day changes, at 00:00 UTC.

日期变更时（00:00 UTC）会重新开放。

**`errors.codes.platformLimit.what`**

> EN — The AI service has reached today's limit for the whole platform.

AI 服务已达到整个平台今天的上限。

**`errors.codes.rateLimited.next`**

> EN — The limit clears by itself as time passes — try again later.

上限会随时间自动恢复——请稍后再试。

**`errors.codes.rateLimited.what`**

> EN — You've reached the request limit for this.

此操作已达到请求上限。

**`errors.codes.repeatLimit.next`**

> EN — It opens again within 15 minutes.

15 分钟内会重新开放。

**`errors.codes.repeatLimit.what`**

> EN — The same request was sent too many times in a row.

同一个请求连续发送了太多次。

**`errors.codes.serverError.next`**

> EN — It's been logged. Try again in a moment, and contact support if it keeps happening.

已记录该问题。请稍后重试，若持续出现请联系客服。

**`errors.codes.serverError.what`**

> EN — This broke on our side.

我们这边出错了。

**`errors.codes.siteDailyLimit.next`**

> EN — It counts the last 24 hours, so it opens again within a day.

它按最近 24 小时计算，一天之内会重新开放。

**`errors.codes.siteDailyLimit.what`**

> EN — You've reached the limit of new sites for 24 hours.

你已达到 24 小时内新建网站的上限。

**`errors.codes.unknown.next`**

> EN — Try again, and contact support if it happens twice.

请重试，若再次出现请联系客服。

**`errors.codes.unknown.what`**

> EN — This action didn't complete.

此操作未能完成。

**`errors.codes.unsupportedType.next`**

> EN — Convert it to PDF, DOCX, CSV or TXT and upload it again.

请转换为 PDF、DOCX、CSV 或 TXT 后重新上传。

**`errors.codes.unsupportedType.what`**

> EN — That file type isn't supported.

不支持该文件类型。

**`errors.codes.upstreamUnavailable.next`**

> EN — This is on our side and usually clears within a few minutes.

这是我们这边的问题，通常几分钟内会恢复。

**`errors.codes.upstreamUnavailable.what`**

> EN — The AI service isn't responding right now.

AI 服务当前没有响应。

**`errors.credits.charged`**

> EN — This attempt used credits.

此次尝试消耗了 credits。

**`errors.credits.notCharged`**

> EN — You were not charged.

未向你收费。

**`errors.credits.refunded`**

> EN — Nothing was charged.

没有扣除任何费用。

**`errors.credits.unverified`**

> EN — We can't confirm from here whether this was charged.

我们无法在此确认是否已扣费。

**`errors.retryAt`**

> EN — {day, select, today {You can try again after {time}.} other {You can try again tomorrow after {time}.}}

{day, select, today {你可以在 {time} 之后再试。} other {你可以在明天 {time} 之后再试。}}

### dashboard chrome

**`common.dismiss`**

> EN — Dismiss

关闭

**`common.noNotifications`**

> EN — No new notifications.

没有新通知。

**`common.notifications`**

> EN — Notifications

通知

**`common.toggleMenu`**

> EN — Toggle menu

切换菜单

**`credits.low.hint`**

> EN — top up now so nothing interrupts you.

立即充值，避免中断。

**`credits.low.none`**

> EN — No credits left this month

本月积分已用完

**`credits.low.remaining`**

> EN — {count, plural, one {# credit left} other {# credits left}} this month

本月剩余 {count} 积分

**`credits.low.topUp`**

> EN — Top up

充值

**`credits.notRight.already`**

> EN — These have already come back.

这些已经退回。

**`credits.notRight.close`**

> EN — Close

关闭

**`credits.notRight.done`**

> EN — {credits} came back. You have {left} more for this month.

已退回 {credits}。本月还可退回 {left}。

**`credits.notRight.failed`**

> EN — That did not work. Your credits have not changed. Try again.

未成功。你的积分没有变化。请重试。

**`credits.notRight.late`**

> EN — The ten minutes for this one have passed.

这一项已超过十分钟。

**`credits.notRight.limit`**

> EN — You have reached this month’s limit for getting credits back.

你已达到本月的退回上限。

**`credits.notRight.note`**

> EN — If you like, say what was missing

如果愿意，写下缺少了什么

**`credits.notRight.notReady`**

> EN — Getting credits back is not ready yet: a step in the database is missing.

退回功能尚未就绪：数据库还缺少一个步骤。

**`credits.notRight.often`**

> EN — You have returned much of what you made this month. Write to us in Help about what is going wrong, and we will look at it together.

本月你退回了很多内容。请在帮助中告诉我们哪里有问题，我们一起看看。

**`credits.notRight.part`**

> EN — {credits} of {of} came back: that was what was left of this month’s limit.

已退回 {of} 中的 {credits}：这是本月限额的剩余部分。

**`credits.notRight.reasons.ignored`**

> EN — It did not do what I asked

没有按我的要求做

**`credits.notRight.reasons.other`**

> EN — Something else

其他

**`credits.notRight.reasons.ugly`**

> EN — I do not like how it came out

不喜欢最终效果

**`credits.notRight.reasons.wrong`**

> EN — It had mistakes

有错误

**`credits.notRight.send`**

> EN — {credits, plural, one {Get # credit back} other {Get # credits back}}

{credits, plural, other {取回 # 积分}}

**`credits.notRight.title`**

> EN — What was wrong with it?

哪里不合适？

**`credits.notRight.why`**

> EN — Pick a reason and the {credits, plural, one {# credit goes} other {# credits go}} back to your account. What was made stays yours.

选择一个原因，{credits, plural, other {# 积分}}就会退回你的账户。已生成的内容仍归你所有。

**`language.label`**

> EN — Language

语言

**`language.saveFailed`**

> EN — Couldn't save your language — nothing was changed.

无法保存语言设置——没有任何更改。

**`pwa.install`**

> EN — Install

安装

**`pwa.installBody`**

> EN — Add it to your home screen — full screen, and notifications that actually reach you.

添加到主屏幕：全屏使用，通知也能真正收到。

**`pwa.installTitle`**

> EN — Install Ionexa

安装 Ionexa

**`pwa.iosBody`**

> EN — Safari never offers this on its own — it takes three taps.

Safari 从不会主动提示，三步即可完成。

**`pwa.iosGotIt`**

> EN — Got it

知道了

**`pwa.iosStep1`**

> EN — Tap the Share button in Safari's toolbar

点按 Safari 工具栏中的“共享”按钮

**`pwa.iosStep2`**

> EN — Scroll down and tap “Add to Home Screen”

向下滚动，点按“添加到主屏幕”

**`pwa.iosStep3`**

> EN — Tap Add — Ionexa appears with your other apps

点按“添加”，Ionexa 就会和其他应用放在一起

**`pwa.iosTitle`**

> EN — Add Ionexa to your Home Screen

将 Ionexa 添加到主屏幕

**`pwa.iosWhy`**

> EN — Until you do, iPhone cannot send you notifications, and Safari may clear your saved work after 7 unused days.

在此之前，iPhone 无法向你发送通知，Safari 也可能在 7 天未使用后清除已保存的数据。

**`pwa.notNow`**

> EN — Not now

以后再说

**`pwa.showHow`**

> EN — Show me how

看看怎么做

**`reports.problem.close`**

> EN — Close

关闭

**`reports.problem.errors.failed`**

> EN — It was not sent. What you wrote is still here: try again.

未发送。你写的内容还在，请重试。

**`reports.problem.errors.many`**

> EN — You have sent many at once. Try again in a while.

你连续发送了很多，请稍后再试。

**`reports.problem.errors.notReady`**

> EN — It is not ready yet. Write to us from the Contact page.

尚未就绪。请通过联系页面给我们写信。

**`reports.problem.errors.picture`**

> EN — This screenshot cannot be read. Try a JPG or a PNG.

无法读取此截图。请使用 JPG 或 PNG。

**`reports.problem.errors.short`**

> EN — Write a few more words, so we can find it.

请再多写几句，方便我们找到问题。

**`reports.problem.picture`**

> EN — The screenshot that will be sent

将要发送的截图

**`reports.problem.pictureAdd`**

> EN — Add a screenshot

添加截图

**`reports.problem.pictureOff`**

> EN — Take the screenshot off

移除截图

**`reports.problem.send`**

> EN — Send it

发送

**`reports.problem.sent`**

> EN — Sent. A person will answer you.

已发送。会有人回复你。

**`reports.problem.title`**

> EN — A problem?

遇到问题了？

**`reports.problem.what`**

> EN — What you see here is sent, with the page {page} and your browser.

将发送你在这里看到的内容、页面 {page} 以及你的浏览器信息。

**`reports.problem.why`**

> EN — Write what you wanted to do and what happened. A person reads it, and the answer comes to your bell and your email.

写下你想做什么、发生了什么。会有人阅读，回复会出现在铃铛和你的邮箱中。

**`reports.problem.words`**

> EN — What happened?

发生了什么？

**`waiting.number`**

> EN — {count, plural, one {# is waiting for your yes} other {# are waiting for your yes}}

{count, plural, other {# 项等待你决定}}

### first result

**`common.cancel`**

> EN — Cancel

取消

**`common.created`**

> EN — ✓ created

✓ 已创建

**`common.dismissSuggestion`**

> EN — Dismiss suggestion

关闭建议

**`common.error`**

> EN — error

错误

**`common.notAuthenticated`**

> EN — Not authenticated.

未登录。

**`credits.outOfCredits.buyCredits`**

> EN — Buy credits

购买积分

**`credits.outOfCredits.detail`**

> EN — This action needs more credits than you have left. Buy a credit pack or upgrade your plan to continue.

此操作所需积分超过您的余额。购买积分包或升级方案即可继续。

**`credits.outOfCredits.detailWithNumbers`**

> EN — You have {available} credits left and this needs about {needed}. Buy a credit pack or upgrade your plan to continue.

您还剩 {available} 积分，此操作约需 {needed}。请购买积分包或升级方案。

**`credits.outOfCredits.title`**

> EN — You're out of credits

您的积分已用完

**`credits.outOfCredits.upgradePlan`**

> EN — Upgrade plan

升级方案

**`dashboard.goal.change`**

> EN — Change something

改一下

**`dashboard.goal.confirm`**

> EN — Yes, do it

好，去吧

**`dashboard.goal.costsNow`**

> EN — {credits, plural, one {# credit} other {# credits}} when you press Yes. Nothing is charged until then.

按下“是”时会用掉 {credits} 积分。在此之前不收取任何费用。

**`dashboard.goal.costsThere`**

> EN — {credits, plural, one {# credit} other {# credits}} when you press the button there. Nothing is charged now.

在那里按下按钮时会用掉 {credits} 积分。现在不收取任何费用。

**`dashboard.goal.dismiss`**

> EN — Never mind

算了

**`dashboard.goal.fix`**

> EN — Fix the text

修改文字

**`dashboard.goal.freeThere`**

> EN — Nothing is charged now, and nothing is charged on arrival.

现在不收费，到达时也不收费。

**`dashboard.goal.goingTo`**

> EN — Going to

将打开

**`dashboard.goal.heard`**

> EN — I heard: “{heard}”

我听到的是：“{heard}”

**`dashboard.goal.routeAsk`**

> EN — Ionexa will read it

由 Ionexa 来处理

**`dashboard.goal.routeChange`**

> EN — change

更改

**`dashboard.goal.routeCostNow`**

> EN — ≈ {credits, plural, one {# credit} other {# credits}} on send

发送时约 {credits} 积分

**`dashboard.goal.routeCostThere`**

> EN — ≈ {credits, plural, one {# credit} other {# credits}} there

那里约 {credits} 积分

**`dashboard.goal.sendIt`**

> EN — Yes, send it

是的，发送

**`dashboard.goal.vague`**

> EN — Say a little more, so this goes to the right place.

再多说一点，这样才能送到正确的地方。

**`dashboard.goal.which`**

> EN — Which one do you mean?

你指的是哪一个？

**`dashboard.goal.willHandle`**

> EN — No tool is named, so Ionexa will read it — it may answer it or save it as an entry.

没有提到具体工具，所以由 Ionexa 读取——它可能会回答，也可能保存为一条记录。

**`dashboard.goal.willOpen`**

> EN — This goes to {destination}, with what you wrote.

这会带着你写的内容前往{destination}。

**`dashboard.ideas.competitorsLabel`**

> EN — Competitors

竞争对手

**`dashboard.ideas.competitorsPlaceholder`**

> EN — known competitors

已知的竞争对手

**`dashboard.ideas.customerLabel`**

> EN — Customer

客户

**`dashboard.ideas.customerPlaceholder`**

> EN — target customer

目标客户

**`dashboard.ideas.empty.example`**

> EN — A new service for small businesses

面向小企业的新服务

**`dashboard.ideas.empty.title`**

> EN — Every idea, in one place

所有想法，集中一处

**`dashboard.ideas.empty.why`**

> EN — Write it down while it is still rough — this page scores it, compares it against the others, and remembers the ones you decided against.

趁想法还粗糙时先写下来——这里会给它评分、与其他想法比较，即使最后放弃了也会留档。

**`dashboard.ideas.marketSizeLabel`**

> EN — Market Size

市场规模

**`dashboard.ideas.marketSizePlaceholder`**

> EN — e.g. $2B TAM

例如 TAM 20 亿美元

**`dashboard.ideas.mvpLabel`**

> EN — MVP

最小可行产品

**`dashboard.ideas.mvpPlaceholder`**

> EN — what does the MVP look like?

最小可行产品是什么样子？

**`dashboard.ideas.nameLabel`**

> EN — Name

名称

**`dashboard.ideas.namePlaceholder`**

> EN — idea name

创意名称

**`dashboard.ideas.new`**

> EN — New Idea

新建创意

**`dashboard.ideas.problemLabel`**

> EN — Problem

问题

**`dashboard.ideas.problemPlaceholder`**

> EN — what problem does this solve?

它解决什么问题？

**`dashboard.ideas.scoreLabel`**

> EN — Score (0-100)

评分（0-100）

**`dashboard.ideas.scorePlaceholder`**

> EN — score

评分

**`dashboard.ideas.verdictLabel`**

> EN — Verdict

结论

**`dashboard.ideas.verdictPlaceholder`**

> EN — e.g. pursue / kill / watch

例如 推进 / 放弃 / 观望

**`module.exportCsv`**

> EN — Export CSV

导出 CSV

**`module.noMatches`**

> EN — No matches for “{query}”

没有找到与“{query}”匹配的结果

**`module.save`**

> EN — Save

保存

**`module.saving`**

> EN — Saving...

保存中...

**`module.searchPlaceholder`**

> EN — Search...

搜索...

**`voice.costPerMinute`**

> EN — {credits, plural, one {# credit} other {# credits}} per minute of speech

每分钟语音 {credits} 积分

**`voice.draft.discard`**

> EN — Discard

丢弃

**`voice.draft.notSent`**

> EN — Nothing has been sent. Correct the text first, then send it yourself.

还没有发送任何内容。先修改文字，再由你自己发送。

**`voice.draft.title`**

> EN — What was heard

听到的内容

**`voice.draft.use`**

> EN — Use this text

使用这段文字

**`voice.errors.bad_request`**

> EN — That request could not be read.

无法读取该请求。

**`voice.errors.capacity`**

> EN — The service is busy right now. Try again shortly.

服务当前繁忙，请稍后再试。

**`voice.errors.denied`**

> EN — The microphone was not allowed. You can still type.

麦克风未获授权。你仍然可以打字。

**`voice.errors.empty`**

> EN — Nothing could be heard in that recording.

这段录音里没有听到任何内容。

**`voice.errors.ended`**

> EN — The conversation has ended.

对话已结束。

**`voice.errors.failed`**

> EN — Voice is unavailable right now. You can still type.

语音功能暂时不可用。你仍然可以打字。

**`voice.errors.insufficient_credits`**

> EN — Not enough credits.

积分不足。

**`voice.errors.no_recording`**

> EN — No recording was sent.

没有发送任何录音。

**`voice.errors.no_speech`**

> EN — Nothing was recorded.

没有录到任何声音。

**`voice.errors.not_configured`**

> EN — Voice is not set up on this deployment.

此部署尚未配置语音功能。

**`voice.errors.not_included`**

> EN — Voice is not included on your plan.

你的方案不包含语音功能。

**`voice.errors.not_ready`**

> EN — Live conversation is not set up here yet. You were not charged.

这里尚未设置实时对话。未向你收费。

**`voice.errors.out_of_minutes`**

> EN — This month's voice minutes are used up.

本月的语音分钟数已用完。

**`voice.errors.provider_error`**

> EN — The voice service could not be reached.

无法连接到语音服务。

**`voice.errors.rate_limited`**

> EN — Too many recordings in the last hour. Try again shortly.

过去一小时内录音次数过多。请稍后再试。

**`voice.errors.reserve_failed`**

> EN — Credits could not be held for this.

无法为此预留积分。

**`voice.errors.streamInterrupted`**

> EN — The connection dropped before the reply finished.

连接在回复完成前中断了。

**`voice.errors.streamInterruptedPartial`**

> EN — The connection dropped — the reply above may be incomplete.

连接中断了 — 上面的回复可能不完整。

**`voice.errors.too_large`**

> EN — That recording is too long.

这段录音太长了。

**`voice.errors.unauthenticated`**

> EN — You are signed out. Sign in and try again.

你已退出登录。请重新登录后再试。

**`voice.errors.unsupported`**

> EN — This browser cannot record audio. You can still type.

此浏览器无法录音。你仍然可以打字。

**`voice.errors.unsupported_type`**

> EN — That audio format is not supported.

不支持这种音频格式。

**`voice.errors.usage_unavailable`**

> EN — Voice minutes could not be checked right now.

目前无法查询语音分钟数。

**`voice.listening`**

> EN — Listening

正在收听

**`voice.listeningHint`**

> EN — Speak, then press Stop. Nothing is sent until you have read it.

说完后按停止。在你读过之前，什么都不会发送。

**`voice.permission.allow`**

> EN — Open the microphone

打开麦克风

**`voice.permission.cancel`**

> EN — Not now

暂不

**`voice.permission.cost`**

> EN — {credits, plural, one {# credit} other {# credits}} per minute, {minutes, plural, one {# minute} other {# minutes}} a month on your plan.

每分钟 {credits} 积分，你的方案每月 {minutes} 分钟。

**`voice.permission.editFirst`**

> EN — You read and correct the text before anything is sent.

在发送任何内容之前，由你阅读并修改文字。

**`voice.permission.notStored`**

> EN — The audio is sent for transcription and stored nowhere — not by us, not afterwards.

音频仅用于转写，不会被保存在任何地方——我们不存，之后也不存。

**`voice.permission.pressToStart`**

> EN — Recording starts only when you press, and stops when you press again.

只有你按下时才开始录音，再按一次即停止。

**`voice.permission.title`**

> EN — Before the microphone opens

在打开麦克风之前

**`voice.startListening`**

> EN — Speak instead of typing

用说的，不用打字

**`voice.stopListening`**

> EN — Stop

停止

**`common.nextPage`**

> EN — Next page

下一页

**`common.paginationNext`**

> EN — Next

下一页

**`common.paginationPage`**

> EN — Page {page} / {total}

第 {page} / {total} 页

**`common.paginationPrev`**

> EN — Prev

上一页

**`common.previousPage`**

> EN — Previous page

上一页

**`common.updated`**

> EN — ✓ updated

✓ 已更新

**`dashboard.ideas.cardCompetitors`**

> EN — Competitors:

竞争对手：

**`dashboard.ideas.cardFor`**

> EN — for: {customer}

面向：{customer}

**`dashboard.ideas.cardMarketSize`**

> EN — Market Size:

市场规模：

**`dashboard.ideas.cardMvp`**

> EN — MVP:

最小可行产品：

**`dashboard.ideas.cardProblem`**

> EN — Problem:

问题：

**`dashboard.ideas.cardScore`**

> EN — Score: {score}

评分：{score}

**`dashboard.ideas.deleteConfirm`**

> EN — Delete this idea? This can't be undone.

确定删除此创意？此操作无法撤销。

**`dashboard.ideas.edit`**

> EN — Edit Idea

编辑创意

**`dashboard.ideas.editAria`**

> EN — Edit idea: {name}

编辑创意：{name}

**`entityLinks.linked`**

> EN — Linked

已关联

**`entityLinks.mightBeRelated`**

> EN — This might be related to: {titles}. Link them?

这可能与以下内容相关: {titles}。要关联吗?

**`entityLinks.no`**

> EN — No

否

**`entityLinks.yes`**

> EN — Yes

是

**`module.edit`**

> EN — Edit

编辑

**`module.loggedAt`**

> EN — Logged {when}

记录于 {when}

**`module.sort.label`**

> EN — Sort:

排序：

**`askAi.buttonLabel`**

> EN — Ask AI

问 AI

**`common.networkError`**

> EN — Network error — please try again.

网络错误——请重试。

**`common.textActions.accept`**

> EN — Accept

采用

**`common.textActions.reject`**

> EN — Reject

放弃

**`entityLinks.buttonLabel`**

> EN — Link to...

关联到...

**`entityLinks.linkedToLabel`**

> EN — Linked to:

关联到:

**`entityLinks.unlink`**

> EN — Unlink

取消关联

**`entityLinks.unlinkAria`**

> EN — Unlink {name}

取消与 {name} 的关联

**`favorites.add`**

> EN — Add to favorites

添加到收藏

**`favorites.remove`**

> EN — Remove from favorites

从收藏中移除

**`module.delete`**

> EN — Delete

删除

**`module.deleteConfirm`**

> EN — Delete this {label}? This can't be undone.

确定删除此{label}？此操作无法撤销。

**`module.deleted`**

> EN — Deleted

已删除

**`askAi.alsoRead`**

> EN — It also read {count, plural, one {# past message} other {# past messages}} about this entry

它还读取了关于这条记录的 {count} 条历史消息

**`askAi.close`**

> EN — Close

关闭

**`askAi.emptyState`**

> EN — Ask a question about this entry — no need to explain the context, the AI already has it.

就这条记录提出一个问题——无需解释背景，AI 已经掌握了。

**`askAi.placeholder`**

> EN — Ask anything about this entry...

询问关于这条记录的任何问题...

**`askAi.send`**

> EN — Send

发送

**`askAi.streamInterrupted`**

> EN — The connection dropped before the reply finished.

连接在回复完成前中断。

**`askAi.streamInterruptedPartial`**

> EN — The connection dropped — the reply above may be incomplete.

连接已中断——上面的回复可能不完整。

**`askAi.title`**

> EN — Ask AI about this {title}

就这条 {title} 询问 AI

**`common.errorWithMessage`**

> EN — error: {message}

错误：{message}

**`common.linked`**

> EN — ✓ linked

✓ 已关联

**`common.newMessagesBelow`**

> EN — New message below

下方有新消息

**`entityLinks.modalTitle`**

> EN — Link to...

关联到...

**`entityLinks.noMatches`**

> EN — No matches.

未找到匹配项。

**`entityLinks.pickModulePrompt`**

> EN — Which module do you want to link to?

要关联到哪个模块?

**`entityLinks.searching`**

> EN — Searching...

搜索中...

**`entityLinks.searchPlaceholder`**

> EN — Search {module}...

搜索{module}...

**`aiSteps.counter`**

> EN — ({step}/{total})

（{step}/{total}）

**`dashboard.chat.blocks.again`**

> EN — Try again

再来一次

**`dashboard.chat.blocks.broken`**

> EN — This drawing did not come out right. Ask for it again.

这张图没有画好，请再问一次。

**`dashboard.chat.blocks.done`**

> EN — {done} of {all} done

已完成 {done}/{all}

**`dashboard.chat.blocks.drawing`**

> EN — Drawing it…

正在绘制…

**`dashboard.chat.blocks.fewer`**

> EN — Fewer servings

减少份数

**`dashboard.chat.blocks.finish`**

> EN — See the result

查看结果

**`dashboard.chat.blocks.minutes`**

> EN — {count, plural, one {# minute} other {# minutes}}

{count, plural, other {# 分钟}}

**`dashboard.chat.blocks.more`**

> EN — More servings

增加份数

**`dashboard.chat.blocks.next`**

> EN — Next

下一题

**`dashboard.chat.blocks.people`**

> EN — {count, plural, one {# serving} other {# servings}}

{count, plural, other {# 份}}

**`dashboard.chat.blocks.question`**

> EN — Question {at} of {all}

第 {at} 题，共 {all} 题

**`dashboard.chat.blocks.right`**

> EN — Correct.

正确。

**`dashboard.chat.blocks.score`**

> EN — You got {right} of {all} right.

你答对了 {right}/{all} 题。

**`dashboard.chat.blocks.servings`**

> EN — Servings

份数

**`dashboard.chat.blocks.wrong`**

> EN — Not this one.

不是这个。

**`dashboard.chat.keep.document`**

> EN — Document

文档

**`dashboard.chat.keep.failed`**

> EN — It was not kept. Try again.

没有保存成功，请重试。

**`dashboard.chat.keep.label`**

> EN — Keep it as

保存为

**`dashboard.chat.keep.open`**

> EN — Open: {name}

打开：{name}

**`dashboard.chat.keep.sheet`**

> EN — Sheet

表格

**`dashboard.chat.keep.slides`**

> EN — Slides

演示文稿

**`dashboard.chat.keep.tooMany`**

> EN — That is a lot in one hour. Try again in a little while.

一小时内保存得太多了，请稍后再试。
