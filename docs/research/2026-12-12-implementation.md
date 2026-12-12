# 药品查询修复与验收记录

2026-12-12 · 快照 `a77953c76859744c` · [改动前评估](2026-12-12-project-review.md) · [数据重建说明](../../Changjin/README.md#regulatory-data-release)

## 使用入口

| 操作 | 可以核对的结果 |
|---|---|
| [查 Lipitor 20 mg](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Lipitor%2020%20mg) | 名称与单一质量规格一起匹配。支持 mg、mcg、ug 和 g。名称本身有歧义时保留候选。复方与复杂浓度仍需按名称进入后选具体产品。 |
| [比较 Cialis 与 ALYQ](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Cialis%2020%20mg&first=NDA021368%2F003&second=ANDA216932%2F001&snapshot=a77953c76859744c) | 同为 20 mg，完整代码分别为 AB1 和 AB2。显示 `B3`，不显示进货成本差额。选定药对后可复制链接、下载带证据的 JSON。数据更新后旧链接需要重新选择。 |
| [查 Semglee](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Semglee) | [BLA 761201](https://purplebooksearch.fda.gov/index.cfm?blaNo=761201&event=productdetails) 指向 Lantus。监管关系与相同规格、装置和计价单位的金额证据分别核实。 |
| [浏览 C10AA](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=atc&drug=C10AA) | 直接按代码或成分查询。只解释 ATC 分类，不按不同成分的金额排名。 |
| [批量复核](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?view=review) | 每行一个公开 FDA 产品号，如 `NDA021368/003`。粘贴或导入单列 CSV / TXT，最多 200 个不同编号，文件上限 1 MB。旧版 JSON 可作为本地比较基线。当前索引缺项不能证明撤市。 |
| [结构检索](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/search) | 名称与区分大小写的 SMILES 分开处理。Aspirin 可定位到 CHEMBL25。多结构同名时先选 ChEMBL ID。结构卡片只提供 FDA 查询入口，不从相似度推断监管关系。 |

批量功能不会上传清单或把清单写入链接。重复和错误输入只按行号反馈。旧文件中的值来自使用者，未经过来源认证，不参与当前药对裁决。请勿输入患者信息。普通搜索和分享链接会保留查询参数，收藏只在当前浏览器保存 ChEMBL ID。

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

## 验证边界

1. [静态复核脚本](verify-static-snapshot.mjs)在仓库根目录用 `node docs/research/verify-static-snapshot.mjs` 运行。使用支持直接加载 TypeScript 的 Node，例如 25.2.1。355 个从当前索引合成的品牌名单一毫克查询全部命中，其中 347 个命中单组，8 个命中多组。这只检查查询规则，不衡量临床正确性、中文覆盖或真实流量的召回率。
2. [网页端到端测试](../../Changjin/frontend/e2e/browser.mjs)使用生产构建和 Chrome，检查名称歧义、SMILES 大小写、单次扫描、历史记录、属性、收藏、导出、来源失败和重试、混合版本、具体药对、ATC 和移动端批量比较。503 与混合版本由测试浏览器拦截模拟，未改动公共数据源。
3. Python 用[历史测试集](../../Changjin/EVALUATION_REPORT.md)原划分、离线 RxNorm 缓存和新 FDA 来源回放。342 个正例中 332 个仍为 A 类。其余 10 个中，5 个对应的旧产品已标记为 `DISCN`，2 个无法从当前映射还原对应产品，3 个旧标签存在装量或剂型冲突。三层负例分别为 230、36、223 个，均没有 A 类结果。其中 30 个为无法判定，不能当作已证明无关。
4. 在 342 个品牌查询中，46 个缺检索指纹，5 个旧产品已离开在售处方药集合。其余 291 个中 287 个首位结果符合原 AB 关系。4 个没有返回候选，包含 2 个查询标识与产品冲突的样本，仍计入分母。仅 114 个查询按同一计价单位的可验证金额排序，其余有结果的查询按 FDA 编号排序。指标只说明这批历史标签的标识符和产品匹配情况。冻结的原始缓存未提交，干净环境会跳过依赖原始数据的测试。

## 模型决策

本版本不部署 MedGemma 2，也没有向托管模型发送查询。权重访问受限，未进行模型推理或项目精度测量。若日后需要试验非结构化录入，可独立评估原文字段抽取和人工校对耗时。产品身份、关系与金额仍需逐项核实。[模型依据与评估设计](medgemma-2.md)
