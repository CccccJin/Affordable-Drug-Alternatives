# MedGemma 2 在药品查询中的适用性

2026-12-12 · 依据 Google 官方资料和仓库 `fc565db` 评估。网站修复后的生物制品判断另见 [ADR-0003](../adr/0003-biologic-presentations.md)。

> **本次结论为暂不部署。** 官方 E4B 和 LiteRT-LM 权重均要求访问授权，此次访问返回 HTTP 403。没有可用的托管推理端点，未下载权重，也未完成本项目推理基准。下文引用的质量数据来自发布方。网站的[批量复核](2026-12-12-implementation.md)可以在浏览器本地处理结构化产品号，不调用模型。

**建议先保留现有查询路径，只在有批量录入需求时试验 E4B。** 最值得验证的是从杂乱的药品清单中预填搜索字段，让人确认后再查产品。监管可替代性、证据、计价单位和进货成本都由确定性代码处理。若只需解释固定规则，直接用[规则目录](../../Changjin/subst_data/grade.py)生成经审核的双语文案即可。

## 官方证据

Google 于 2026-12-03 [发布 MedGemma 2](https://research.google/blog/introducing-medgemma-2-our-most-capable-open-model-for-health-ai-developers/)，基于 Gemma 4。两款模型均支持文本和视觉输入、工具调用和引用给定材料，输出文本，只有 E4B 原生支持音频。[模型规格与输入输出](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#inputs_and_outputs)

| 与项目接近的任务 | 官方结果 | 对选型的意义 |
|---|---|---|
| [内部处方转 JSON](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#document_understanding_evaluations_optimized_for_4b) | MedGemma 2 E4B 的宏 F1 为 83.3，基础 Gemma 4 E4B 同为 83.3。微 F1 分别为 83.8、83.7 | 没有明显领先。这个指标无法说明整张处方所有字段都正确，也未单列中文药名或规格的表现 |
| [依据所给资料回答临床问题](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#grounding_evaluations) | 内部评测准确率为 E4B 94.8%、26B MoE 95.6% | 可以研究证据解释。公开结果无法证明模型能可靠完成 RxNorm 产品映射、FDA 规则判断或 NADAC 进货成本比较 |

Google 的[安全评测以英文提示为主](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#evaluation_results)。[模型卡](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#usage_and_limitations)提醒，即使提供了参考资料，输出仍可能缺乏依据。模型需要针对具体用途适配和独立核验，原始输出不应直接指导治疗、患者管理或临床计算。

## 在这个项目里怎样试

1. **只预填可核对的字段。** 先用公开药品说明文字或合成清单，抽取药名、规格、剂型、给药途径和各自对应的原文。缺项留空，保留复方成分与规格的对应关系。例如[项目端到端失败样例](../../Changjin/EVALUATION_REPORT.md)中的 `50MG/25ML` 与 `20MG/10ML` 都标有 `2MG/ML`，必须分别保留原规格供人核对。可从[剂型模块局限](../../Changjin/dose_form/LIMITATIONS.md)补充回归样本。
2. **让用户确认产品。** 用[现有名称索引](../../Changjin/frontend/src/services/api/substitutabilityApi.ts)查候选。多条命中时明确展示差异，缺少唯一匹配时保留人工搜索。模型不能补造 RXCUI。将来接入[药对裁决](../../Changjin/substitutability.py)时，只传经过核验的产品级标识符。
3. **保留原始裁决与证据。** 规则编号、行动说明、来源字段和金额直接从数据渲染。按[项目词汇表](../../CONTEXT.md)和 [ADR-0002](../adr/0002-unknown-is-not-a-grade-d.md)，`C2` 只说明同属 ATC 类，`U0`、`U1`、`U2` 保留各自的无法判定原因。禁止自动给出换药、剂量换算或患者节省额。模型不可用时，原查询照常工作。

**试验的去留标准**　用独立标注的同一批样本比较人工搜索、词典加规则、E4B 预填三种流程，按语言、复方、缓释剂型、单位歧义和缺失字段分层。记录全字段完全正确率、错误产品确认率、人工纠正次数、完成时间和第 95 百分位延迟。只在错误率未上升且能节省人工时间时扩大试验。发现擅自补全缺失规格、跳过确认、改写裁决或虚构来源，先停止该流程并补回归测试。

## 部署和授权

[当前部署](../../.github/workflows/deploy.yml)只将静态前端发布到 GitHub Pages。按 [Google AI Edge 规格](https://developers.google.com/edge/litert-lm/models/medgemma-2)，E4B 的 LiteRT-LM 混合精度版支持 WebGPU，下载量约 4.69 GB，运行时约占 4–5 GB 内存。使用共享内存的完整应用建议设备总内存至少 12 GB。建议仅在用户明确启用的独立录入工具中试验，避免把模型放进网页首屏或每次查询的必经步骤。

按 [Google 部署指南](https://developers.google.com/health-ai-developer-foundations/medgemma/get-started)，16 位 [E4B](https://huggingface.co/google/medgemma-2-E4B-it) 的参考设备为 24 GB 显存的 GPU 或 24 GB 及以上内存的 MacBook Pro，[26B MoE A4B](https://huggingface.co/google/medgemma-2-26B-A4B-it) 为 80 GB 及以上显存的 GPU。首轮只评估 E4B，并[单独验证量化效果](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card#limitations)。仅当错误分析指出需要更复杂的长文档理解，且具备服务端资源时，再比较 26B 的增益。

[HAI-DEF 条款第 1.1、3 节](https://developers.google.com/health-ai-developer-foundations/terms)把向第三方提供托管网页或 API 功能也纳入分发。公开前需核对协议副本、使用限制告知及适用的监管授权等义务。[禁止使用政策](https://developers.google.com/health-ai-developer-foundations/prohibited-use-policy)涵盖影响个人权益或福祉的医疗自动决策、无资质执业及未经所需授权处理敏感个人信息。首轮试验建议排除真实患者资料。
