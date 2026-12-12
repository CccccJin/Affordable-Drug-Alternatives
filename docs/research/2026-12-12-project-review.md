# Affordable Drug Alternatives 改动前评估与功能优先级

> 本文记录旧版 `fc565db` 的现场结果和当时的建议。文中的线上链接会打开当前版本，原代码链接固定在历史提交。请以[本次修复与验收记录](2026-12-12-implementation.md)了解更新后的功能、数据口径和限制。

2026-12-12 · [main 的 fc565db](https://github.com/CccccJin/Affordable-Drug-Alternatives/tree/fc565db9da38d40cba93d3f4cc500a34a1c30bac) · 美国 FDA / CMS 数据 · 产品与工程评估

**建议下一版让用户选定具体药品，核对另一产品与它的监管关系，再判断两者的药房进货成本能否比较。** 当前最紧急的是暂停展示缺少配对证据的等效结论和差额。新增功能先做“药名＋规格”查询、两产品并排核对和证据导出。MedGemma 2 留给独立的批量录入试验。

## 当前用户能做什么

[GitHub Pages](https://cccccjin.github.io/Affordable-Drug-Alternatives/) 上有两条路径。[结构搜索](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/services/api/staticSearchApi.ts)在浏览器内用 Morgan 指纹和 Tanimoto 发现候选，已有属性筛选、聚类、历史、CSV / JSON 导出。[监管查询](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/hooks/useAlternatives.ts)从静态文件按名称找产品分组。[Python 药对裁决器](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/grade.py)可接收两个 RxNorm 标识符，线上页面没有逐对调用它。[FastAPI 和 ChemBERTa](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/README.md)也未接入网站。

| 当前快照 | 实测范围 | 页面上应说清的事 |
|---|---|---|
| ChEMBL 结构检索 | 84,818 条记录。用每条首选名精确查现有索引，971 条命中 Orange Book，0 条命中 Purple Book | 这是两个数据集之间的名称命中数。用户直接查生物药品牌仍可命中，不能据此推算 FDA 覆盖率或真实查询成功率 |
| Orange Book | 2,381 个导出分组。419 个算出了品牌与仿制药的进货成本差额，约 17.6% | 其中 412 个差额为正，7 个为负。419 是计算数量，实际可比性仍需下文核验 |
| Purple Book | 20 个导出生物药家族，其中 7 个展示进货成本差额 | 仅对特定参照产品核验关系，需重新审查这 7 个差额 |
| WHO ATC | 397 个 ATC 类，305 个含至少一项进货成本 | 同类只说明分类。三种分组的成员定义不同，计数不可相加 |

分母来自[现有静态文件](https://github.com/CccccJin/Affordable-Drug-Alternatives/tree/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/public/data/)。按[项目词汇表](../../CONTEXT.md)，结构相似度只用于发现候选。[CMS 对 NADAC 的说明](https://www.medicaid.gov/medicaid/prescription-drugs/retail-price-survey)将其定义为零售社区药房采购发票的调查均值。页面不能据此估算患者支付额或报销率。

## P0 · 先处理会改变用户结论的问题

### 1. 生物药参照产品错配

[线上查询 Semglee](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Semglee) 时，关系徽章指向 Basaglar，进货成本差额用 Toujeo 作基准。[FDA Purple Book 的 BLA 761201](https://purplebooksearch.fda.gov/index.cfm?blaNo=761201&event=productdetails) 指定的参照产品是 **Lantus**。这三处名称应当一致。逐行比对导出文件后，5 个家族共 17 行的参照名称与家族表头不同。名称差异可能包含别名，这 17 行是复核清单，不能直接算作 17 个已确认错误。

[生物药导出](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/export_biologics.py)按通用名聚合，先取第一条 351(a) 记录作表头，再挑同计价单位中进货成本最高的原研产品作基准。将 Semglee 分别与上述三者配对，[关系判断](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/grade.py#L412)都给出 `A3`。[现有自检](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/biologic_sanity.py)复用该判断，因而报告零分歧。同一 BLA 下各规格也会拿到该申请同一计价单位的最低金额。

第二处风险出现在报价。追溯本地 NADAC 快照，Humira 和 Simlandi 被选中的每件进货成本分别来自 `20 MG/0.2 ML` 与 `40 MG/0.4 ML` 的记录（NDC `00074061602`、`51759041222`）。即使两条记录的计价单位都是 `EA`，也不能据此展示相同规格的差额。

**处理与验收**　先隐藏参照或规格未核实的关系徽章、差额和榜单条目。按 FDA 指定的参照产品名、许可号及产品号核实两端，保留规格、给药途径、包装和对应 NADAC 记录。关系与金额分开验证，缺少可比金额时仍能查到已核实的关系。测试直接对照原始参照字段，Semglee 只指向 Lantus，两个后续产品之间不能借参照产品推导出 `A3`。

### 2. Orange Book 分组把不同等效代码混在一起

[静态导出](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/export_frontend.py#L83)按成分、剂型、途径、规格分组后只要求代码以 `AB` 开头。[前端选取药对](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/components/substitutability/groups.ts)再按进货成本取两端。[FDA Orange Book 前言第 1.7 节](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface)要求核对完整代码。同一条件下，`AB1` 与 `AB2` 没有交集，含多个代码的产品要逐对比对。

**65 个分组**至少含一对代码无交集的成员。**419 个差额摘要中有 8 个**实际选中了这种药对。以[线上 Cialis 查询](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Cialis)的 20 mg 行为例，Cialis 的 `NDA021368/003` 为 `AB1`，ALYQ 的 `ANDA216932/001` 为 `AB2`。按申请号和产品号复核 [FDA 原始下载](https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files)，压缩包内 `products.txt` 的文件日期为 12 月 11 日，这 8 对的代码仍然不相交。只更新数据无法修复。

**处理与验收**　保留分组作为浏览入口。先以用户选择的具体产品为基准，核验每个候选的完整代码交集，再按同一计价单位比较金额。多代码产品可出现在多个子组，不能把彼此无交集的两端连成一个等效组。每条 `A1` 都应能指回两个产品号和共享代码。有差额时还需附上双方金额出处。上述 8 对不得继续显示为等效。

### 3. 进货成本方向和结构搜索误导

- **金额方向。** [Daytrana 页面](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Daytrana)出现“降低 −22.0%”。[摘要](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/components/alternatives/SwitchSummary.tsx)应区分更低、更高、相同、不可比。负差额不进入节省榜。缺少用户所选品牌的金额时，不能悄悄换成组内最贵品牌。
- **结构索引。** [线上搜 Benzene](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/results?query=Benzene&type=name) 返回 5 个环烷烃，缺少苯本身。[SMILES 索引](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/services/api/staticSearchApi.ts#L139)转小写后把苯 `c1ccccc1` 和环己烷 `C1CCCCC1` 合并。[Daylight 的 SMILES 示例](https://www.daylight.com/dayhtml_tutorials/languages/smiles/index.html)展示了两者的区别。全库有 307 个这样的冲突键，309 条记录按当前首条命中逻辑会取到不同指纹。保留 SMILES 大小写，名称和结构各用自己的索引。回归测试须覆盖名称、SMILES、属性查询三条路径。
- **结果卡。** [线上 Atorvastatin 搜索](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/results?query=Atorvastatin&type=name)在结构百分比旁给出药房可替换和最高节省提示。[卡片逻辑](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/hooks/useSubstitutabilitySummaries.ts)只查询候选自身的分组，完全没比较它和原查询。改成“查看该产品的 FDA 记录”，带名称进入已有 `#/alternatives` 页面，选定两个产品后才显示完整规则编号。

### 4. 数据已经过期，重新导出还可能掩盖过期

三份监管和分类文件均生成于 **2026-09-06**，到评估日已 97 天。[新鲜度检查](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/check_data_freshness.py)设定 90 天阈值，只检查前两份。页面已显示过期警告。用本地缓存只读重算 Orange Book 与 Purple Book，分组和索引完全相同，仅生成日期变成今天。[下载逻辑](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/sources.py)与 [NADAC 下载](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/nadac.py)默认复用缓存。当前 NADAC 最新生效日为 2026-08-26。

**处理与验收**　实际刷新 FDA、openFDA、CMS 和 ATC 映射，记录源版本、有效日期、下载日期与摘要，分别校验三份导出。按 FDA 层、NADAC 层、导出、独立核验的顺序构建。统一一次发布的快照标识，重新打包旧缓存仍应触发过期告警。保留现有测试阈值，提前预警，避免等到下次部署才发现失败。

## 建议新增的功能

| 顺序 | 用户得到什么 | 第一版验收 | 相对工作量 |
|---|---|---|---|
| 1 | **药名＋规格查询**。并列提供结构探索和 FDA 查询入口，首页保留跳过介绍 | `Lipitor` 显示四个规格。`Lipitor 20 mg` 直接筛到对应分组。缺失或歧义字段保留给人选择，未命中不推断 FDA 无记录 | 小至中 |
| 2 | **两个产品并排核对**。选择明确的产品后标出相同字段和冲突字段 | 显示规格、剂型、途径、完整规则编号、来源字段与日期。`B3` 能解释代码不相交。分开显示查询未命中、无法判定、已有关系但无可比金额。支持带产品标识和快照版本的分享链接 | 中至大 |
| 3 | **可导出的证据单**。用于人工复核与研究引用 | 复用现有导出界面，附产品号、TE 或参照字段、NDC、进货成本、计价单位、有效日期和来源链接。允许只导出证据，避免把缺失金额填零 | 中 |
| 4 | **独立 ATC 类查询**。按成分或类代码浏览 | [现有入口](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/components/alternatives/CheaperAlternatives.tsx#L139)仅从 Orange Book 命中结果提取成分。遍历全部分组，现有函数可到达 282 / 397 类。单独入口可利用余下 115 类，仅展示分类，不排名、不算跨成分差额 | 小至中 |
| 5 | **扩展到已有 `A2` 规则的产品**。当前静态导出仅筛选 `AB` 开头的代码 | 先抽查 `AA` 口服产品，按完整代码逐类验证。把新增监管覆盖量和能比较进货成本的数量分别披露 | 中至大 |
| 6 | **批量复核与快照差异**。本地导入公开药品清单 | 逐行确认产品，列出本次新增、撤回、代码或进货成本变化，保留前后版本。对未匹配行输出原因。先支持结构化表格，再决定是否试验模型 | 中至大 |

**功能 1 的小实验**　实测[查 Lipitor](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Lipitor) 有四个规格，[加上 20 mg](https://cccccjin.github.io/Affordable-Drug-Alternatives/#/alternatives?drug=Lipitor%2020%20mg) 反而查不到。从当前索引取带品牌标记且为单一毫克规格的产品，合成 356 条不重复的“品牌名＋毫克数”查询。整串精确匹配为 0 条。拆开名称和规格后，345 条落到一个分组，11 条仍有多个分组。这些正样本来自同一索引，只能说明简单规则能处理这种格式。一个分组仍可能有多个产品。真实输入、中文、复方及浓度写法要另测。

**功能 5 的规模估计**　按本地 [Orange Book 数据表](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/subst_data/build_db.py#L47)的原始成分、剂型及途径、规格、完整代码分组，仅保留 `RX` 且至少有两个不同申请号的组合，得到 1,062 个待核验的候选分组（`AA` 197、`AN` 23、`AO` 12、`AP` 717、`AT` 113）。这个数量用于估算工作量。上线前仍需按 [FDA 第 1.7 节的各类限制](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface)单独复核，尤其是注射剂。

## 工程优化与现有待办

1. **同一份证据服务网页和 Python。** [已有评测](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/EVALUATION_REPORT.md)的 290 / 293 是 [Python 路径](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/evaluate.py#L271)的结果，不能外推到网页。把真实导出、页面选中的两端和独立原始字段一起纳入发布检查。[剂型模块](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/dose_form/LIMITATIONS.md)尚未接入主流程，先并行对比旧结果，回放 AFINITOR DISPERZ、DOXIL、AZULFIDINE EN-TABS 三个失败样例，量化误判与无法判定的变化。
2. **一次提交只扫描一次。** 本地生产构建实测，首页提交 Aspirin 触发两次全库评分，直接打开结果页一次。[搜索表单](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/components/search/SearchForm.tsx#L67)和[结果页](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/components/results/SearchResults.tsx#L98)分别执行搜索。统一查询状态，把类型、查询、筛选和语料版本纳入缓存键，移除名称解析的 120 ms 模拟等待。验收时同时测刷新、历史重跑、参数改变。
3. **数据源分别处理失败。** 本地模拟 `biologics.json` 返回 503，四次请求后 Lipitor 仍停在加载中。修正 [useAlternatives](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/hooks/useAlternatives.ts#L40)，保留已加载的 Orange Book 结果，明确提示生物药来源不可用，允许单独重试。
4. **按代码现状整理工单。** [#2](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/2) 下已有规则目录、`U0/U1/U2` 和金额字段迁移成果。沿用 [ADR-0002](../adr/0002-unknown-is-not-a-grade-d.md)，静态索引未命中时不虚构 `U2` 或 `D1`。优先补齐 [#9 结果入口](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/9)、[#10 覆盖率](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/10)、[#13 构建统计](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/13) 和 [#14 NADAC 声明](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/14)。[#12 研究材料](https://github.com/CccccJin/Affordable-Drug-Alternatives/issues/12)提出的独立路由和当前词汇表存在范围冲突。建议先保留在研究文档，移除[跨基准平均数、旧语料计数和方法误归因](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/frontend/src/data/researchData.ts#L157)。

## MedGemma 2 的取舍

**当前核心查询无需模型。** 先完成前两项功能，再用 E4B 试验从公开或合成清单预填药名、规格、剂型和途径。要求能定位到原文，缺项留空，人工确认。产品标识符由索引提供，规则和金额由确定性代码给出。Google [模型卡](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card)的内部处方转 JSON 任务中，E4B 的宏 F1 为 83.3，与基础 Gemma 4 E4B 持平，无法证明它对本项目有增益。

比较词典规则与 E4B 时，按语言及复杂程度分层，用独立样本记录错误产品确认率、全字段正确率、人工纠正次数和用时。错误率不升且减少人工时间才考虑扩展。详见[模型选型、部署与授权](medgemma-2.md)。本次未运行模型推理。

## 复核记录

- 线上 `substitutability.json`、`biologics.json`、`atc_classes.json`、`metadata.json`、`compounds.json`、`fingerprints.bin` 的 SHA-256 分别与本地一致。用 Chrome 实测上述线上案例，503 和扫描次数在隔离的本地生产构建中复现。
- 在 `Changjin/` 运行 `python -m pytest tests/ -q -rs`，525 项通过，2 项失败，均为[仓库快照时效断言](https://github.com/CccccJin/Affordable-Drug-Alternatives/blob/fc565db9da38d40cba93d3f4cc500a34a1c30bac/Changjin/tests/test_data_freshness.py#L82)。在 `Changjin/frontend/` 运行 Jest，21 组共 233 项通过，lint、类型检查、生产构建均通过。测试结果只代表现有断言覆盖的行为。
- 从仓库根目录运行 `node docs/research/verify-static-snapshot.mjs` 可核验当前分支。该脚本已纳入口服 AA 等新规则，运行结果不再代表旧版。[脚本](verify-static-snapshot.mjs)使用 Node 原生 TypeScript 支持，本次使用 Node 25.2.1，仅读本地静态文件。它不访问 FDA，也不替代独立的产品级验证。
