# 药品查询修复与验收记录

2026-12-12 · 快照 `bd303451b1205848` · [改动前评估](2026-12-12-project-review.md) · [数据重建说明](../../Changjin/README.md#regulatory-data-release)

> **历史版本**　本文记录快照 `bd303451b1205848`。当前的药品查询、包装选择、验证结果与限制见[新版发布核对记录](2026-12-12-quality.md)。下方带旧快照的链接保留作历史记录，打开后需要重新选择产品。

## 使用入口

| 操作 | 可以核对的结果 |
|---|---|
| [查 Lipitor 20 mg](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Lipitor%2020%20mg) | 名称与单一质量规格一起匹配。支持 mg、mcg、ug、µg、μg、g 和 gm。支持带前导小数点的质量数值。名称本身有歧义时保留候选。复方与复杂浓度仍需按名称进入后选具体产品。 |
| [比较 Cialis 与 ALYQ](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Cialis%2020%20mg&first=NDA021368%2F003&second=ANDA216932%2F001&snapshot=bd303451b1205848) | 同为 20 mg，完整代码分别为 AB1 和 AB2。显示 `B3`，不显示进货成本差额。选定药对后可复制链接、下载带证据的 JSON。数据更新后旧链接需要重新选择。 |
| [查 Semglee](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Semglee) | [BLA 761201](https://purplebooksearch.fda.gov/index.cfm?blaNo=761201&event=productdetails) 指向 Lantus。监管关系与相同规格、装置和计价单位的金额证据分别核实。 |
| [核对 Humira 与 Amjevita](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Humira&first=BLA125057%2F001&second=BLA761024%2F001&snapshot=bd303451b1205848) | 这两个产品的规格和装置不同。具体药对显示 `U3`，单独保留 `A3` 许可关系。详见 [ADR-0003](../adr/0003-biologic-presentations.md)。 |
| [浏览 C10AA](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=atc&drug=C10AA) | 直接按代码或成分查询。只解释 ATC 分类，不按不同成分的金额排名。 |
| [批量复核](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=review) | 每行一个公开 FDA 产品号，如 `NDA021368/003`。粘贴或导入单列 CSV / TXT，最多 200 个不同编号，文件上限 1 MB。旧版 JSON 可作为本地比较基线。当前索引缺项不能证明撤市。 |
| [结构检索](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/search) | 名称与区分大小写的 SMILES 分开处理。Aspirin 可定位到 CHEMBL25。多结构同名时先选 ChEMBL ID。结构卡片只提供 FDA 查询入口，不从相似度推断监管关系。 |

批量功能不会上传清单或把清单写入链接。导出会列出重复和错误输入的总数，并记录前 1,000 个排除行的行号与原因，不包含被排除的输入原文。旧文件中的值来自使用者，未经过来源认证，不参与当前药对裁决。请勿输入患者信息。普通搜索和分享链接会保留查询参数，收藏只在当前浏览器保存 ChEMBL ID。

## 证据范围

[Orange Book](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-data-files) 与 [openFDA NDC](https://open.fda.gov/data/ndc/) 的日期均为 2026-12-11。[CMS NADAC](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey) 使用 12 月 9 日的周表，RxNav 版本为 12 月 7 日。[Purple Book 下载页](https://purplebooksearch.fda.gov/downloads)本次可用的月度文件为 2026 年 10 月，时效检查按月初计算。到验收日已 72 天，达到 60 天复核提示期。90 天阻断阈值不变。

| 数据 | 本次可检索范围 | 可比金额或属性 |
|---|---|---|
| Orange Book | 2,706 个完整代码分组，按申请号和产品号去重后为 17,262 个产品 | 317 组有可核对的品牌与仿制药进货成本差额。其中口服 `AA` 对应 `A2`，新增 193 组，8 组有可比金额。 |
| Purple Book | 22 个按指定参照产品划分的家族，293 个产品记录 | 2 个家族各有 1 对规格与包装可比。详见[源字段核对报告](../../Changjin/BIOLOGIC_SANITY_CHECK.md)。 |
| WHO ATC | 397 个四级分类均可按代码查询。其中仅 296 个可经本次 Orange Book 索引的成分名称间接到达 | 254 类至少有一项 NADAC 记录。成员的效价和规格不同。 |
| ChEMBL 35 | 84,818 条结构记录，增加 61,994 个别名或同名候选索引键 | 分子属性按需加载，缺失显示为横线，实测零值保留。导出包含所选属性。 |

三类药品索引的成员口径不同，不能相加。FDA 查询只覆盖导出的子集，未命中不代表 FDA 没有该产品。结构语料与 FDA 的交集也很有限。按 ChEMBL 首选名直接查两份索引，分别命中 977 和 0 条，因此生物药应直接查 FDA 品牌名。

## 为什么少显示了一些差额

- [FDA 对 TE 代码的说明](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface)要求区分子组。成分、剂型、途径、规格相同仍须检查完整代码交集。多代码产品可出现在多个子组，不能通过它推导两端等效。旧版有 65 个分组含不相交成员，8 个差额摘要选中了不相交的药对。本版这两项均为 0。
- [openFDA 的产品与包装字段](https://open.fda.gov/apis/drug/ndc/understanding-the-api-results/)分开核对。9 位产品码用于建立候选，金额需要完整 11 位 NDC、样品标记、上市窗口、申请号、名称、成分、剂型、规格、途径和计价单位等字段支持。无法唯一匹配时保留产品，不填零。小分子复方暂不附金额，部分水合物名称只在同一申请和其余字段一致时匹配。
- 本周 30,136 个 NADAC 包装号中有 26,200 个在调查日期能匹配到符合条件的目录包装。进一步核对后，全部在售处方药中 7,302 / 24,972 个 Orange Book 产品保留了金额。这里分母包含没有同组产品的记录，详见[覆盖报告](../../Changjin/COVERAGE_REPORT.md)。网页的 Orange Book 与 Purple Book 文件实际引用 7,061 个不同的 11 位 NDC，逐一核对原始目录均有唯一对应包装。
- 公开页面与命令行明确标出差额方向。双产品导出中的 `changePercent` 从第一项算至第二项，正值表示第二项较高。旧 Python 接口 `savings_pct` 保持兼容，正值表示仿制药较低。所有金额都是药房进货成本，不能据此推算自付额、报销率、疗程费用或治疗选择。[23 个固定查询](../../Changjin/PRICE_SANITY_CHECK.md)中 16 个有可比金额，7 个说明缺口。

## 全量产品配对检查

按申请号和产品号去重后，核对同一成分、规格、剂型、途径下不同申请的 74,488 对 Orange Book 产品。其中 68,269 对属于 `A1`，3,250 对属于 `A2`，2,969 对没有共同完整代码，显示 `B3` 且没有差额。

同一 Purple Book 家族内不同许可的 3,407 个药对也逐一核对。907 对由指定参照产品和后续产品组成，其中 125 对满足 `A3` 的显示条件，63 对属于 `B4`，另 719 对不能确认规格或装置匹配，显示 `U3`。余下的 2,491 对后续产品适用 `B5`，9 对同名原研产品适用 `B6`。这项检查覆盖网页计算与索引字段的一致性。每一项许可关系的适用范围仍以 [FDA 原始记录](https://purplebooksearch.fda.gov/)为准。

## 验证边界

发布前本地完整环境通过 586 项 Python 测试，另有 179 条警告，主要来自旧版 FastAPI 与 Pydantic 接口。在只含仓库文件、Python 3.11、pytest 和 RDKit 的独立环境中，469 项通过、71 项跳过。两套环境收集的测试不同。Node 20.20.2 的静态检查、类型检查、257 项前端测试、生产构建及 15 项 Chrome 端到端测试通过。

1. [静态复核脚本](verify-static-snapshot.mjs)在仓库根目录用 `node docs/research/verify-static-snapshot.mjs` 运行。使用支持直接加载 TypeScript 的 Node，例如 25.2.1。355 个从当前索引合成的品牌名单一毫克查询全部命中，其中 347 个命中单组，8 个命中多组。这只检查查询规则，不衡量临床正确性、中文覆盖或真实流量的召回率。
2. [网页端到端测试](../../Changjin/frontend/e2e/browser.mjs)使用生产构建和 Chrome，检查名称歧义、SMILES 大小写、单次扫描、历史记录、属性、收藏、导出、来源失败和重试、混合版本、具体药对、ATC 和移动端批量比较。503 与混合版本由测试浏览器拦截模拟，未改动公共数据源。
3. Python 用[历史测试集](../../Changjin/EVALUATION_REPORT.md)的 test 划分、离线 RxNorm 缓存和新 FDA 来源回放。342 个正例中，314 个得到 `A1`，其余 28 个为 `B7`。逐条核对后，17 个复方样本的两个 RxCUI 实际剂量不同，5 个旧产品已标记为 `DISCN`，2 个无法从当前映射还原，3 个旧标签存在装量或剂型冲突，另 1 个 Pylera 样本的铋盐名无法严格对齐。得到 `A1` 的复方中也有 8 个样本，两边概念的剂量相同，却与标签的剂量不符。上述计数保留原始标签，不能视为临床准确率。新建样本会按成分名称和各自的剂量逐项匹配。
4. 三层负例分别为 230、36、223 个，均没有 A 类结果。各有 3、3、24 个无法判定。新报告将这 30 个样本从真阴性和特异度分母中剔除，仍显示它们的数量。
5. 在 342 个品牌查询中，46 个缺检索指纹，5 个旧产品已离开在售处方药集合。其余 291 个中 287 个首位结果符合原 AB 关系。4 个没有返回候选，包含 2 个查询标识与产品冲突的样本，仍计入分母。仅 114 个查询按同一计价单位的可验证金额排序，其余有结果的查询按 FDA 编号排序。指标只说明这批历史标签的标识符和产品匹配情况。冻结的原始缓存未提交，干净环境会跳过依赖原始数据的测试。

在保留本次本地原始数据的环境中，从仓库根目录运行 `python docs/research/replay-regulatory-checks.py` 可复查历史回放和 7,061 个包装号。[回放脚本](replay-regulatory-checks.py)核对旧测试集摘要、禁止联网补查，且不改写原始样本或历史报告。它需要原有 `evalset.json`、`rxnav_cache.sqlite`、`structures.pkl`、监管数据库与 openFDA 原始目录。网页、前端单元测试和静态复核无需这些缓存。

## 模型决策

本版本不部署 MedGemma 2，也没有向托管模型发送查询。权重访问受限，未进行模型推理或项目精度测量。若日后需要试验非结构化录入，可独立评估原文字段抽取和人工校对耗时。产品身份、关系与金额仍需逐项核实。[模型依据与评估设计](medgemma-2.md)

以下为相对 [fc565db](https://github.com/CccccJin/Affordable-Drug-Alternatives/tree/fc565db9da38d40cba93d3f4cc500a34a1c30bac) 的两项独立审查。文件位置对应[第一轮修复](https://github.com/CccccJin/Affordable-Drug-Alternatives/tree/e92b5d4355393f24f97b9fbd4b2936819a908902/Changjin)，每项附最终处理结果。

## Standards

**项目规范**

1. [项目词汇表](../../CONTEXT.md)与 [ADR-0002](../adr/0002-unknown-is-not-a-grade-d.md) 要求共用规则目录。原先 `EquivalenceGroupCard.tsx:22` 与 `BiologicFamilyCard.tsx:58–70` 通过代码或等级重复推导规则，`compareProducts.ts:61–77` 另写释义。现校验导出的规则编号，药对页面及下载内容引用同一快照的 `meta.rules` 释义。
2. `CheaperAlternatives.tsx:68–79` 的示例缺少完整规则编号。现同时展示编号和 TE 代码，汇总与图表也保留编号。
3. `export_frontend.py:31`、`export_biologics.py:108` 与原 `PriceSpread.tsx:198,263` 中的金额用词含糊。现明确标注药房进货成本。为兼容调用方，Python 保留旧类名以及 `price_min`、`price_max` 字段，新调用可使用 `min_acquisition_cost`、`max_acquisition_cost`。

**建议复核**

4. `BatchReview.tsx:117–122` 的两端金额原先缺少计价单位。现分别标注，单位变化会提示不可比较。
5. `biologicsApi.ts` 和 `compareProducts.ts` 重复校验许可类型与规则。现共用[核验函数](../../Changjin/frontend/src/services/api/biologicRelationship.ts)。

## Spec

**影响判断的两项问题**

1. `subst_data/grade.py:606–610` 曾按任一剂量相交配对，导致 `197443 / 197444` 和 `1000000 / 1000001` 两对不同剂量复方得到 `A1`。裁决与新标签生成已同步改为逐成分匹配。单一成分也分别检查浓度和装量。
2. `compareProducts.ts:69–76` 曾把 Humira 40 mg 自动注射器与 Amjevita 20 mg 预充针直接标为 `A3`。现将许可关系与具体产品分开，网页和 Python 都返回 `U3` 描述此类缺口。

**导出完整性**

3. `BatchReview.tsx:45–58` 曾只在界面提示无效或重复行。现按行号和原因导出，并省去原始输入。

规范审查共 5 项，首要问题是规则来源分散。需求审查共 3 项，最高优先级为复方剂量与生物制品规格误配。
