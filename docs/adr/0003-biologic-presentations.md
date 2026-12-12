# 0003 生物制品的许可关系与具体规格分开核实

2026-12-12 · 已采用 · 补充 [ADR-0002](0002-unknown-is-not-a-grade-d.md)

同一份生物制品许可可以有多个规格和装置。查询产品号时，使用者选定的是其中一个。只核对参照产品名称，会把许可层面的结论错误地套用到两条具体记录。例如 [Humira](https://purplebooksearch.fda.gov/index.cfm?blaNo=125057&event=productdetails) 与 [Amjevita](https://purplebooksearch.fda.gov/index.cfm?blaNo=761024&event=productdetails) 各自的 001 号记录，在这次快照里分别为 40 mg/0.8 mL 自动注射器和 20 mg/0.4 mL 预充针。

## 决策

- 许可关系继续按 Purple Book 的参照产品通用名、商品名与不同许可号核实。对后续产品与指定参照产品，保留许可规则 `A3` 或 `B4`。
- 在具体产品间比较时，要求在售处方药记录的规格、剂型、给药途径和装置完整且一致。Python 另核对 RxNorm 给出的浓度、装量与明确的装置信息。未能核实的药对用新增的 `U3` 表示这项证据缺口。即使许可字段为 `A3`，也不为该药对显示差额。
- 与上面两个层次分开，`B5` 表示同一参照产品的不同后续许可，`B6` 表示同一通用名的不同原研许可。均不据此计算差额。
- 金额还需有可核对的不同包装号、有效日期和共同计价单位。匹配到的金额仅描述药房进货成本。

## 后果

`U3` 加入[规则目录](../../Changjin/subst_data/grade.py)与 Purple Book 快照。网页证据 JSON 的 `result.rule` 是选定药对的结果，`result.licenseRule` 另存适用的许可关系。Python 通过 `rule_id` 与 `details.license_rule` 区分两者。原始记录中没有给出确定产品号的 RxNorm 概念仍然只能用来核对候选记录，无法确认实际用药的包装。

只隐藏金额会留下容易误解的关系徽章。完全丢弃许可证据又会妨碍核对。单列 `U3` 可以提示复核具体产品，并让使用者追溯为何没有药对结论。
