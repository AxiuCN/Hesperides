# AGENTS.md — Hesperides

本文件为 Hesperides 项目的 AI 协作指引。通用协作原则见用户级指令（`~/.dsh/AGENTS.md`）；本项目是 Atlas-Plugin 的数据子模块，插件侧约定见 `../AGENTS.md`。

## 项目概况

Hesperides（赫斯珀里得斯）— 多源游戏数据采集引擎，为 [Atlas-Plugin](../../../../AGENTS.md) 提供规范化数据。

- **单入口之一**：`src/cli.mjs`（命令行）；库入口按需 import `src/export/index.mjs`、`src/sources/**`
- **ESM**，`"type": "module"`，GPL-3.0-only
- **数据源（各源对等、可插拔）**：当前注册 **nanoka.cc**（绝区零全部 + 原神/星铁全部，含终局页）、**玉璃**（alioth.wiki，原神/星铁全量页面，含终局期）、**Lunaris**（lunaris.moe，原神目录与中文详情）与 **Gensri**（原神角色、武器、圣遗物及幽境危战）。可抓的页面都抓、重叠部分**不裁剪**，本仓库不判断谁更权威、也不替消费者选源——取哪些由调用方决定（Atlas-Plugin 取 nanoka 全量除 gi 深渊/危战 + 玉璃终局 + 前瞻源 + 口径辅助页，那是它的取舍，不是源的属性）。**新增备用源只改 `registry.mjs` 的 `SOURCES` 加一项 + `sources/<源>/` 两个文件**（有图片再加 `SOURCE_IMAGE_RULES` 一条），产物按 `<source>` 分段所以不需要改抓取/导出/去重逻辑
- **Lunaris**：原神目录、中文详情与终局期表（频道以 `--list-channels` 为准），版本来自 `api.lunaris.moe/data/version.json`，中文详情使用 `chs`。独立记录放 `records/gi/lunaris/`，详情由调用方通过 `withDetails` 选择，范围见 `docs/源适配.md`
- **Gensri** 提供原神角色/武器/圣遗物数据库与幽境危战频道（以 `--list-channels` 为准），数据来自 `db.gensri.wiki` 与 `www.gensri.wiki/985/`。角色键取目录 `file`，最新详情取 `versions.json` 的每条首项文件。图片规则的 `normalize` 处理前端主图覆盖，`fields` 声明扩展图片字段，`assetBases` 声明同源的其他资源域
- **产物不入库**：`data/`（抓取结果，体积大且数据版权归原权利人）

## 核心约定

1. **抓取决策权在调用方，且不做业务裁剪** — 本仓库不提供"默认频道集合"，也没有频道开关；也**不因为"与另一源重复"或"某消费者用不到"而删除频道**（多消费者可各自取舍）。`plan` / `channels` 由调用方筛选后传入；CLI 的 `--all` 才是全部
2. **失败不删旧数据** — 任何状态（`failed` / `absent` / `unverified`）都必须保留上一轮记录，供插件降级展示
3. **原子写** — 记录、manifest、导出文件一律「临时文件 + rename」
4. **每频道结束即写 manifest** — 中断可续跑，这是与旧后端（nanoka-atlas-backend）最关键的区别
5. **不改口径** — 玉璃的 `Ver` 是"覆盖版本"，**不换算成开启版本**；期归属由调用方按 `begin` 判定
6. **上游缺陷可修但必须可审计** — 时间年份纠错要标 `timeCorrected` 并保留 `rawTime`
7. **日志中文、无依赖** — 用 `core/io.mjs` 的 `log`，不引入第三方库
8. **契约先行** — 改产物结构必须同步三处：`src/schema/index.mjs` 的 `SCHEMA_VERSION`、`docs/数据契约.md`、`CHANGELOG.md`
9. **源是路径维度（v2）** — 产物路径一律 `<game>/<source>/<page>`，跨源同名页（`weapon`/`monster`/`item`）各写各的，不靠抓取顺序保证；路径统一由 `core/paths.mjs` 推导，别手拼
10. **图片按 URL 去重，候选按「格式」排序** — 一个远程 URL 只落一个文件；候选由 `SOURCE_IMAGE_RULES` 按源生成（玉璃 `img.alioth.wiki` / nanoka `static.nanoka.cc` / Lunaris `api.lunaris.moe`，游戏路径段与目录命名各不相同；CDN 不含游戏段的源用 `fixedGame` 声明）。**候选顺序按格式体积排**（webp 组的 nanoka、Lunaris 在前，玉璃的 png 在后），与记录所属源无关——排序依据是**格式体积**（webp 通常更小），**不是源的等级**。若各按「记录所属源优先」，同一条资源会落成 `<名>.webp` 与 `<名>.png` 两份（实测多存 1,319 个 / 150 MB）；统一后两边命中的是同一个 URL，落盘路径一致、天然去重，玉璃独有的资源 nanoka 候选为空，自然回落到 png。失败候选写进 `image-failures.json`，下一轮默认不再探测；候选全失败落占位图，**不删旧图**。历史遗留的多余文件用 `--prune-images` 清理（会同时修正 `imagerefs` 的 `localPath`）

## 目录

| 目录 | 职责 |
|---|---|
| `src/core/` | HTTP、限速、并发池、原子写、日志、产物路径约定（`paths.mjs`，v2 起带 `<source>`） |
| `src/schema/` | `SCHEMA_VERSION`、产物骨架、校验 |
| `src/sources/<源>/` | 频道表、抓取、规范化（一源一目录） |
| `src/images/` | 图片引用规则、候选 URL、下载与增量、`imagerefs` 产物 |
| `src/export/` | 产物汇总（`index.json` / `periods.json` / entries 图片元数据） |
| `test/` | 离线回归套件（`pnpm test`） |
| `docs/` | 架构 / 数据契约 / 源适配 / 抓取协议 / 测试 |

## 文档索引

| 想了解 | 先读 |
|---|---|
| 分层、数据流、职责边界 | [`docs/架构.md`](docs/架构.md) |
| 产物结构、`schemaVersion` 规则、与插件/补丁的对应 | [`docs/数据契约.md`](docs/数据契约.md) |
| 各源的端点、频道形态、ID 来源实测、图片规则、上游缺陷与覆盖范围，以及新增源的接入点 | [`docs/源适配.md`](docs/源适配.md) |
| 增量模型、状态语义、限速、期规范化、CLI | [`docs/抓取协议.md`](docs/抓取协议.md) |
| 套件与加套件约定 | [`docs/测试.md`](docs/测试.md) |
| CI 源监控（每日消费范围 / 每周全引擎，只看条数） | [`docs/源监控.md`](docs/源监控.md) |
| 版本变更记录（产物契约变更） | [`CHANGELOG.md`](CHANGELOG.md) |

## 测试

```bash
pnpm test                     # 全部离线套件
node test/run.mjs --list      # 列出套件
node test/run.mjs --filter=harvest
```

约定：离线（注入 `fetchImpl`，**不访问网络**）、临时产物只写 `test/.test-tmp/`、断言必须能真的失败。

## 数据抓取（人工）

```bash
node src/cli.mjs --list-channels
node src/cli.mjs --channels alioth:gi:abyss,alioth:hsr:as
node src/cli.mjs --all --mode full
node src/cli.mjs --export      # 只重建索引
node src/cli.mjs --verify      # 只读体检（索引 / 期表 / 记录文件 / 图片引用），不修数据
```

默认产物目录 `data/`；`--json` 给机器读摘要，退出码 0/1。`--verify` 的硬失败只有「产物读不了 / 指向不存在的东西」，数量不符、上一轮失败频道、占位图只报告——别把这类瑕疵判死，真实产物里本来就有上千条占位引用。

CI 源监控与人工抓取分开：`node tools/validate-sources.mjs --scope runtime|all` 会完整重抓一遍、只记录每频道条数（红＝频道失败、黄＝0 条），详见 [`docs/源监控.md`](docs/源监控.md)。

## Git 约定

- **助手不执行任何 git 操作**（add / commit / push 一律由用户手动完成）
- 提交摘要格式：`prefix: 中文描述` + 每条改动一行 `- `
- 数据目录、`node_modules/`、`config/*.yaml`、`docs/private/` 不入库
