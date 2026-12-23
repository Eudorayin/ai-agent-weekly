# AI Agent Weekly（基于 learn-from-github 二次开发）

> **🔴 在线预览：[Live Demo（中英双语站点，随定时任务自动更新）](https://eudorayin.github.io/ai-agent-weekly/)** ｜ 中文版：[/zh/](https://eudorayin.github.io/ai-agent-weekly/zh/) ｜ 历史静态预览：[WorkBuddy Demo](https://ai-agent-weekly-87940.app.workbuddy.host/?sharecode=KYADND5YRV)（不随定时任务更新）

> 把 GitHub 本周热门项目、arXiv 前沿论文与 Hacker News 热门讨论三处数据源，用 AI 加工成「学习材料」，生成中英双语周刊并展示在网页上。

本项目基于开源项目 [viviannnl/learn-from-github](https://github.com/viviannnl/learn-from-github) 二次开发，在其「trending 仓库 → AI 分析 → 周刊 → 网页」骨架上做了本土化与工程稳定性改造。原始项目版权归原作者所有。

## 与原项目的差异（本次改造）

| 方面 | 原项目 | 本项目 |
|---|---|---|
| AI 大脑 | Claude（Anthropic SDK，`@anthropic-ai/sdk`） | 国产大模型 **hy4-flash**（腾讯云 TokenHub，OpenAI 兼容协议） |
| 协议适配 | Anthropic 专有结构化输出 | 改为 `chat/completions` + `response_format: json_object`，schema 注入 system prompt |
| 模型稳定性 | — | ① 传 `reasoning_effort: no_think` 关闭深度思考，避免输出被思考耗尽；② 长结构化输出拆成两次请求（主体 + clone），解决偶发字段缺失 |
| 环境变量加载 | 依赖 Next.js 加载 | `ai.ts` 内置轻量 `.env` 读取，CLI 脚本也能读到密钥 |
| 界面语言 | 英文 | 中英双语，EN / 中文 切换（英文存 `Repo`，中文存 `RepoLocale`，非翻译而是各自生成） |
| 文案 | 日志/提示写 Claude | 改为 hy4-flash / TOKENHUB_API_KEY |
| 数据源 | 仅 GitHub trending | 新增 arXiv 论文线（`/papers`）与 Hacker News 讨论线（`/stories`），三条数据流水线共享同一套 AI 与双语机制 |
| 周刊架构 | 写死「项目」单板块 | 各数据源先翻成统一素材 `DigestItem[]`（`lib/digest.ts`），由**唯一的通用函数**按板块标签写周刊；新增源只加一段翻译，周刊函数不动 |

核心改造在 `lib/ai.ts`（换协议 + 稳定性）；新增论文线与资讯线复用同一 `chat()` 层与双语方案。三条采集线已抽成 `lib/collect.ts` 里的进程内函数（`collectRepos` / `collectPapers` / `collectStories`），总调度直接 await 调用，不启子进程。周刊写作收敛到 `writeNewsletterFromDigest(items, week)`——它只认识统一素材，不认识数据来源，这是「多源聚合」能低成本扩展的关键。

## 它能做什么

每个热门仓库会得到三个 AI 生成的板块：

- **Why it matters** — 它代表什么趋势 / 解决什么问题（不是功能罗列）
- **Learn from it** — 要理解或复刻它，需要学哪些概念，附难度评级与学习路径
- **Clone this idea** — 一个周末能做完的缩小版项目，附技术栈与时间估计

然后聚合成一期周刊，渲染成网页 + 邮件 HTML。

**论文板块**（`/papers`）从 arXiv 抓取最新论文（默认 `cs.RO` 机器人 / 具身智能），每篇生成：

- **Core idea** — 用大白话讲清核心方法，不是抄实验表格
- **Before you read** — 读之前需要掌握的概念与建议顺序
- **Try it yourself** — 一个能验证核心思路的小实验，附步骤与耗时

数据由 `npm run papers` 独立生成，同样支持中英双语与「本周新上榜」标记。

**资讯板块**（`/stories`）从 Hacker News front page 抓热门讨论（免密钥 Algolia API），每条生成：

- **Key takeaways** — 这场讨论的关键看点，不是标题党复述
- **Community debate** — 社区真正的分歧点，保持批判而非耸动
- **Something to try** — 一个可以顺着讨论动手验证的小方向

数据由 `npm run stories` 独立生成，同样支持中英双语与「本周新上榜」标记。

## 技术栈

| 部分 | 选型 |
|---|---|
| 前端 | Next.js 15（App Router）+ React 19 + Tailwind CSS |
| AI | 腾讯云 TokenHub / hy4-flash（OpenAI 兼容），结构化 JSON 输出 |
| 存储 | SQLite + Prisma |
| 邮件 | Resend（默认空跑，不真发） |
| 定时 | GitHub Actions cron → 三源采集 → 静态导出 → GitHub Pages 自动发布（另可独立运行 CLI 脚本） |

## 本地运行

需要 Node 18.18+（推荐 20+）。

```bash
npm install
cp .env.example .env      # 填入 TOKENHUB_API_KEY（腾讯云 TokenHub 申请，新用户有免费额度）
npm run db:push           # 建 SQLite 数据库
npm run weekly            # 总调度：项目线 + 论文线 + 生成双板块周刊（推荐入口）
npm run dev               # http://localhost:3000
```

- `TOKENHUB_API_KEY` 是唯一必填项。申请地址：<https://cloud.tencent.com/product/tokenhub>（需实名认证）。
- 不配 `GITHUB_TOKEN` → 走匿名 GitHub API（60 次/小时，够约 10 个仓库）。
- 不配 `RESEND_API_KEY` → 邮件为空跑，只打印收件人、不真发。

## 流水线

```
github.com/trending  →  GitHub REST API  →  hy4-flash  →  SQLite  →  网页
     (抓取)              (元数据/README)    (分析/周刊)      (+周刊)
```

GitHub 没有官方 Trending API，周榜从 `github.com/trending?since=weekly` 页面解析；每个仓库再通过 REST API 补全元数据与 README。若 GitHub 改版，改 `lib/github.ts` 里的解析规则——抓取失败会直接报错，而不是返回空列表。

```bash
npm run pipeline                     # 分析 10 个仓库、生成周刊、邮件空跑
npm run pipeline:send                # 同上，但真发邮件（需 RESEND_API_KEY）
npm run pipeline -- --limit 5        # 只分析 5 个
npm run pipeline -- --force          # 强制重分析、重新生成周刊
```

本周已分析过的仓库默认跳过，因此中途失败后重跑只会补做剩下的部分。

论文线是同构的第二条流水线，替换的只是「抓取」和「分析 schema」两节：

```
arXiv Atom API  →  解析 entry  →  hy4-flash  →  Paper / PaperLocale  →  /papers
   (摘要自带)       (无需补全)      (论文 schema)      (双语)             (网页)
```

```bash
npm run papers                         # 抓 10 篇 cs.RO 最新论文并分析
npm run papers -- --limit 5            # 只分析 5 篇
npm run papers -- --category cs.AI     # 换一个 arXiv 分类
npm run papers -- --force              # 强制重分析
npm run papers -- --no-zh              # 跳过中文版
```

资讯线是同构的第三条流水线，数据源换成 Hacker News Algolia API：

```
HN Algolia API  →  解析 hit  →  hy4-flash  →  Story / StoryLocale  →  /stories
  (免密钥 JSON)     (url 兜底)    (资讯 schema)      (双语)              (网页)
```

```bash
npm run stories                        # 抓 5 条 HN front_page 讨论并分析
npm run stories -- --limit 10          # 更多讨论（最多 50）
npm run stories -- --force             # 强制重分析
npm run stories -- --no-zh             # 跳过中文版
```

三条流水线共用 `chat()` 调用层、`weekOf` 周次与双语方案；论文与资讯线都无需 GitHub token。

**总调度（推荐入口）**：`run-weekly.ts` 是周刊的唯一所有者。它在**同一进程内**直接调用 `lib/collect.ts` 的采集函数（不启子进程、凭证只预检一次），读回本周 Repo + Paper + Story，`lib/digest.ts` 把三类行**翻译成同一种 `DigestItem`**（统一素材），再交给唯一的 `writeNewsletterFromDigest` 按板块标签写出周刊。周刊函数不认识 repo / paper / story——**实证：加入 Hacker News 第三源时，只新增了一个 `storyToDigest` 转换 + 总调度接线，周刊函数与页面一个字未改，周刊就自动多出 `## From Hacker News` 板块**。采集函数只负责入库、不写周刊，职责天然分离。`--rebuild-issue` 只重建周刊、跳过采集，网络不通也能用。单独跑 `npm run pipeline` 仍生成项目单板块周刊，作为旧入口保留。

```bash
npm run weekly                          # 三条线都采集 + 生成三板块周刊
npm run weekly -- --limit 10 --papers 5 --stories 5  # 分别控制三条线数量
npm run weekly -- --category cs.AI      # 换论文分类
npm run weekly -- --force               # 重新分析 + 重建周刊
npm run weekly -- --rebuild-issue       # 只重建周刊，不重新采集（省 token）
npm run weekly:send                     # 生成后真发邮件（需 RESEND_API_KEY）
```

## 测试与 CI

```bash
npm test           # 一条命令跑完全部自动化测试，无需额外配置
npm run typecheck  # TypeScript 类型检查
```

使用 Node 内置 `node:test` + 仓库已有的 `tsx` 直接跑 TypeScript 测试，**零新增依赖**；`npm test` 会自动前置 `prisma generate`，因此干净 clone 后 `npm ci` 完直接运行即可，不需要手工生成 Prisma Client，也不需要 `TOKENHUB_API_KEY`、数据库或网络（测试全部使用内存样本，不写库、不调 AI）。

测试覆盖（见 `tests/`）：

| 文件 | 守护对象 |
|---|---|
| `validate.test.ts` | `lib/validate.ts` 边界：空标题、非数值 points、非法 URL、`takeaways` 截到 8 条 / 单条文本 2000 字、阈值常量 |
| `digest.test.ts` | `lib/digest.ts` 三类数据源的字段映射、`toDigestItems()` 汇总与出口截断 |
| `ai-output.test.ts` | AI 畸形输出兜底：字段缺失、`takeaways` 爆炸成 525 条、超长文本、非数组 JSON |
| `views.test.ts` | NEW 标记透传（`isNew`）与语言版本缺失时回退英文 |
| `observability.test.ts` | 异常判定、指标汇总、webhook 适配与告警通道失败降级 |

CI 分两处，均由 GitHub Actions 自动执行：

- `.github/workflows/ci.yml`：每次 `push` 与 `pull_request` 跑 `npm ci` + `npm test`，再用最小样本数据验证一次带 Pages `basePath` 的静态导出；
- `.github/workflows/weekly-pipeline.yml`：每周定时与手动触发时，在采集前先跑 `npm test`，测试不过则整条流水线停止，不带病采集。

## 定时自动运行与发布闭环（采集 → 发布）

`.github/workflows/weekly-pipeline.yml` 每周一 13:00 UTC 自动跑一次，也可在 Actions 标签手动触发（`workflow_dispatch` 支持配置 `limit` 与是否发信）。完整链路：

```
下载上一期 SQLite artifact → npm test 门禁 → 三源并行采集（run-weekly.ts）→ SQLite → next build 静态导出 → GitHub Pages 发布
```

- **线上地址**：`https://eudorayin.github.io/ai-agent-weekly/`（仓库 Pages 源设为 GitHub Actions）。构建时的 `NEXT_PUBLIC_BASE_PATH` 优先取仓库变量 `BASE_PATH`，否则从仓库名推导（本项目即 `/ai-agent-weekly`），据此注入 `basePath` / `assetPrefix`，本地开发与根路径部署不受影响；`SITE_URL` 默认指向该地址，可用仓库变量覆盖。依赖与 Actions 版本由 `.github/dependabot.yml` 每周检查并自动提 PR。
- **Secret / 变量**：要把 `TOKENHUB_API_KEY` 加为仓库 Secret；要发邮件再加 `RESEND_API_KEY`（Secret）与 `NEWSLETTER_FROM`（变量）；`SUBSCRIBERS` 为逗号分隔的订阅邮箱（见下）；`SITE_URL` 为可选变量。本地直接运行不需要任何 Secret。
- **失败保留上一版**：测试失败、采集/构建失败、采集后三类数据合计为 0 条、或 AI 输出出现严重异常（空标题/空正文等，见 `hasBlockingAnomaly`）时，`deploy` job 都不会执行，Pages 保持在线的上一个成功版本；`concurrency: cancel-in-progress: false` 避免并发部署相互覆盖。
- **跨次保留历史**：每次运行开头会从最近一期成功的 `learn-from-github-db` artifact 恢复 SQLite（首次运行无 artifact 时从空库开始），因此往期周刊页面会逐期累积，而不是被下一期覆盖。数据库仍不提交进仓库；若需要更强的并发与备份能力，再把 `DATABASE_URL` 指向托管 Postgres 并将 `prisma/schema.prisma` 的 `provider` 改为 `postgresql`（列表字段以 JSON 字符串存储，这一步只需改一行）。
- **订阅名单**：线上是静态站点，订阅表单用 `mailto:` 把订阅请求发到维护邮箱，不会写入数据库。维护者把确认后的邮箱加入仓库变量 `SUBSCRIBERS`（多个用英文逗号分隔）；发信时代码会合并该变量与数据库中尚存的订阅者，去重后投递，因此名单不随 runner 数据库重建而丢失。定时运行（`schedule`）会自动发信，手动运行只有显式勾选 `send` 才发。
  - **隐私提示**：`SUBSCRIBERS` 是仓库级变量，对仓库协作者可见，且随 workflow 运行日志存在暴露面。邮箱属于个人信息（PII），请只加入已明确同意订阅的地址；若名单敏感，优先考虑受控的邮件服务或私有名单托管，而不是把它长期明文放在仓库变量里。数据库 artifact 同样含订阅者数据，note 其 30 天保留期与下载权限。
- **采集并行**：repos / papers / stories 三源在 `run-weekly.ts` 中并行采集，各自写独立的数据表并独立容错；单源失败不会拖停其余两源，但会记为 `COLLECTION_FAILED` 异常。

## 可观测性与告警（P2）

每次 pipeline 都会记录关键指标（采集条数、耗时、异常数与异常码），写入 `$GITHUB_STEP_SUMMARY` 与 `pipeline-metrics` artifact；`notify` job 以 `if: always()` 运行，覆盖采集失败、AI 输出异常、数据量为 0、构建或发布失败的完整链路，并在异常时推送告警。告警通道未配置时只打 warning，永不阻断主流程。

配置任一通道即可收到通知（可同时配置）：

| 配置项 | 类型 | 说明 |
|---|---|---|
| `ALERT_WEBHOOK_URL` | Secret | 接收 POST JSON 的 webhook 地址 |
| `ALERT_WEBHOOK_FORMAT` | 变量 | `generic`（默认）/ `feishu` / `dingtalk`，自动适配飞书、钉钉文本消息格式 |
| `ALERT_EMAIL_TO` | 变量 | 告警收件邮箱，多个用英文逗号分隔 |
| `RESEND_API_KEY` | Secret | 邮件通道所需（与订阅发信共用） |
| `NEWSLETTER_FROM` | 变量 | 发件人；若用 Resend 沙箱 `onboarding@resend.dev`，只能发往注册邮箱，其他收件人需先验证自有域名 |

异常码固定为 `COLLECTION_FAILED`、`AI_OUTPUT_ANOMALY`、`NO_DATA`、`WORKFLOW_FAILURE`，便于按码检索与过滤。要验证告警链路，可在 `workflow_dispatch` 时临时制造一次数据源失败（例如把 `TOKENHUB_API_KEY` 留空），观察 `notify` job 是否按配置通道发出通知。

已实测：2026-12-22 手动 `workflow_dispatch`（留空 `TOKENHUB_API_KEY` 制造失败，run `51001182049`），`notify` job 在约 1 分钟内成功投递告警邮件，链路 `失败 → 指标 artifact → 告警通知` 打通。

### 心跳检查：谁在监控监控者（B2）

上面的告警只有在 workflow 真的跑起来时才会发出。GitHub 会停用长期无活动仓库的定时任务，一旦 cron 被暂停，站点和告警会一起安静下来——**不能再写一个 GitHub cron 去盯它，因为会一起被停**。因此检测必须来自「不归 GitHub 管」的外部时钟：

- **已启用：反向心跳（Healthchecks.io）**——GitHub 每次跑完只负责发一个「我还活着」的 ping，**计时与报警全在外部服务**，不依赖 GitHub 的调度器。配置方法：
  1. 在 https://healthchecks.io 建一个 check：Schedule 选 Simple，Period **8 days**、Grace Time **2 days**（合计 10 天，对齐 `HEARTBEAT_MAX_AGE_DAYS = 10`），在 Integrations 里配好 Email / webhook。
  2. 把该 check 的 Ping URL 存为仓库 Secret `HEARTBEAT_PING_URL`（Settings → Secrets and variables → Actions）。它等同于密码，不能写进公开 workflow，否则别人也能替你「报平安」。
  3. `weekly-pipeline.yml` 的 `notify` job 末尾会在正常/跳过时 `curl` 该 URL 报平安，在 `run`/`deploy` 失败或取消时请求 `${HEARTBEAT_PING_URL}/fail` 立即报警。B4 拦截导致 `deploy: skipped` 时流水线确实跑过，仍照常报平安；只有整个 cron 没跑才会超时告警。
  4. Secret 未配置或 ping 请求失败时输出 `::warning::` 而不让 job 变红；此时外部时钟收不到 ping 仍会超时报警，不会形成新的静默盲区。
- **备选：外部定时环境主动拨测**：在自有服务器 crontab / 云函数每天跑下面这段脚本，读 GitHub 公开 REST API，超阈值时由**外部机器自己的通道**发通知。
- **人工兜底**：每周二看一眼线上首页的最新一期日期；或在本地执行同样的发布时间检查。

判定阈值与 `HEARTBEAT_MAX_AGE_DAYS = 10`（`lib/observability.ts` 的 `heartbeatStatus()`）一致：每周一 13:00 UTC 跑一次，7 天周期 + 容忍漏跑一周 + 3 天缓冲 = 10 天；单次偶发延迟不会误报，真正停摆则在错过一周后几天内被发现。

```bash
#!/usr/bin/env bash
# 放在外部定时环境每天执行一次（Linux / GNU date）
set -euo pipefail
REPO="Eudorayin/ai-agent-weekly"
MAX_AGE_DAYS=10
LAST=$(curl -fsS "https://api.github.com/repos/$REPO/actions/workflows/weekly-pipeline.yml/runs?status=success&per_page=1" \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
      const r=JSON.parse(s).workflow_runs?.[0];
      if(!r){console.error('no successful weekly-pipeline run');process.exit(1)}
      console.log(r.created_at);
    })")
AGE=$(( ( $(date -u +%s) - $(date -u -d "$LAST" +%s) ) / 86400 ))
if [ "$AGE" -gt "$MAX_AGE_DAYS" ]; then
  echo "HEARTBEAT STALE: weekly-pipeline 上次成功运行在 $AGE 天前 ($LAST)" >&2
  # 在此接外部通知渠道（邮件 / webhook / 手机推送）
  exit 1
fi
echo "HEARTBEAT OK: $AGE 天前 ($LAST)"
```

`curl` 失败、无成功运行记录、时间戳损坏都会让脚本非 0 退出，按「需要人工检查」处理，不伪装成健康。若要把阈值改得更紧或更松，同步修改 `HEARTBEAT_MAX_AGE_DAYS` 与脚本里的 `MAX_AGE_DAYS`。

## 目录结构

```
app/                    网页、周刊页、论文页、资讯页（订阅表单为 mailto 形式）
components/             RepoCard、PaperCard、StoryCard、SubscribeForm、LocaleToggle
lib/
  ai.ts                 hy4-flash 分析 + 通用周刊函数 + 论文/资讯分析（本次改造核心）
  digest.ts             翻译层：各数据源的行 → 统一素材 DigestItem（新增）
  collect.ts            共享采集函数：collectRepos / collectPapers / collectStories
  github.ts             trending 解析 + REST 补全
  arxiv.ts              arXiv Atom 抓取解析（新增）
  hackernews.ts         HN Algolia API 抓取解析（新增）
  markdown.ts           极简 Markdown → HTML
  email.ts              Resend 发送 + 邮件模板 + 订阅名单合并（collectRecipients）
  observability.ts      指标汇总、异常判定与告警消息构造（纯逻辑 + 落盘）
  alert.ts              webhook / 邮件告警投递，无配置时优雅降级
  validate.ts           共享校验规则：hasText / safeNumber / safeUrl / clampList / clampText
  db.ts, week.ts        Prisma 客户端、周次工具
  locale.ts             语言切换（cookie）
prisma/schema.prisma    Repo / Paper / Story 三套（各含 Locale）/ Issue / Subscriber
scripts/run-weekly.ts   总调度：进程内调三条采集函数 + 生成三板块周刊（新增，推荐入口）
scripts/run-pipeline.ts 项目 CLI 薄封装（采集 + 项目单板块周刊，旧入口保留）
scripts/run-papers.ts   论文 CLI 薄封装（新增）
scripts/run-stories.ts  资讯 CLI 薄封装（新增）
scripts/report-alert.ts  always-on 告警上报：读取指标并按异常推送通知
scripts/verify-validation.ts  只读校验验证器：不写库、不调 AI，验证两层校验与边界行为
tests/                  node:test 自动化测试套件（npm test，零新增依赖）
  validate.test.ts      共享校验阈值与边界行为
  digest.test.ts        三类数据源 → DigestItem 转换与出口截断
  ai-output.test.ts     AI 畸形输出兜底
  views.test.ts         NEW 标记透传与语言回退
  observability.test.ts 异常判定、指标汇总与告警降级
  email.test.ts         订阅名单合并：去重、大小写、非法地址过滤
.github/workflows/
  ci.yml                push / PR 回归测试 + 静态导出检查
  weekly-pipeline.yml   每周采集 → 静态重建 → GitHub Pages 发布 + 异常告警
```

## 数据校验（两层守门）

模型偶发会吐出畸形内容（曾有一条 HN 讨论被拆成 525 条 takeaways）。校验没有层层都加，而是只设两道关，规则统一放在 `lib/validate.ts`，抓取层与翻译层 import 同一份——改一处即全链路生效：

- **第一层 抓取层（入口，防"垃圾进"）**：标题为空的条目丢弃；`points/comments/stars` 等非数值归零；URL 非法退回可用链接。因为数据入库后会被很多消费者直接读取（如 `/stories` 页直读数据库，绕过翻译层），入口守门才能保护所有下游。
- **第三层 翻译层（出口，防"垃圾出"）**：所有源汇入 `DigestItem` 时统一收口——数组字段（takeaways / concepts 等）截到 8 条、单条文本截到 2000 字。这一刀保护的是"写周刊"这条路。
- **第二层 分析层刻意不加硬校验**：模型输出本就不规整、容易误伤，且下游两层已能兜住，重复设卡只增成本。

阈值（`MAX_LIST_ITEMS` / `MAX_TEXT_CHARS`）是单一来源：页面 `StoryCard` 的展示截断和周刊出口用的是同一个数字，不会出现"页面截 8 条、周刊截 10 条"的漂移。跑 `npx tsx scripts/verify-validation.ts` 可只读验证边界行为与真实数据的收敛效果，不写库、不调 AI；可回归的自动化测试套件见「测试与 CI」的 `npm test`。

## 已知限制与后续方向

- 单次流水线默认分析 10 个仓库； anonymity GitHub API 有 60 次/小时限制，配 `GITHUB_TOKEN` 可提到 5000 次。
- upsert 不会删除已不在本周榜单的旧仓库记录（周榜按周分抽屉，保留历史是刻意设计）；增量重跑时新数据从本周最大 rank 续排，不会和旧记录撞号。如需纯净数据可手动清理。
- 三条数据线均已实现：GitHub trending、arXiv 论文（默认 `cs.RO`）、Hacker News 讨论。HuggingFace 模型、个性化与趋势分析暂未实现。由于周刊已改为统一素材接口，新增数据源只需在 `lib/digest.ts` 加一段翻译，无需改动周刊函数或页面。
- HN 的 `front_page` 是实时榜单，每周同一讨论可能重复出现；`isNew` 标记以「历史任意周都没出现过」为准，回头客不会被误标为新。个别讨论的 AI 分析偶发异常（如 takeaways 拆成过多条目），由共享校验层统一截断（见上节），页面与周刊阈值一致，不影响其余内容。
