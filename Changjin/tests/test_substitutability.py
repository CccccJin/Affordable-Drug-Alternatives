"""Tests for the substitutability adjudication module.

The integration tests are pinned to real RXCUIs and assert the *grade and rule*
the authoritative data should produce.  They need `substitutability.sqlite` to
have been built; they skip cleanly when it has not.

    python substitutability.py fetch && python substitutability.py build
    python -m pytest tests/test_substitutability.py -v
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from subst_data.ndcutil import (  # noqa: E402
    normalize_appl_no, normalize_ndc9, normalize_ndc11, orange_book_appl_no,
)
from subst_data.grade import DB_PATH, parse_strength, te_subgroups  # noqa: E402

needs_db = pytest.mark.skipif(
    not DB_PATH.exists(),
    reason="run `python substitutability.py fetch && python substitutability.py build`",
)


# --------------------------------------------------------------- identifiers
@pytest.mark.parametrize("raw,expected", [
    ("0093-5058", "000935058"),        # openFDA, 4-digit labeler
    ("00093505810", "000935058"),      # RxNav, 11-digit 5-4-2
    ("50090-5208", "500905208"),       # openFDA, 5-digit labeler
    ("12345-678", "123450678"),        # 5-3 segments
    ("0002-3227-30", "000023227"),     # package form, package digits dropped
    ("", None),
    (None, None),
    ("garbage", None),
])
def test_normalize_ndc9(raw, expected):
    assert normalize_ndc9(raw) == expected


def test_ndc9_reconciles_openfda_and_rxnav_spellings():
    """The whole mapping table rests on these two spellings agreeing."""
    assert normalize_ndc9("0093-5058") == normalize_ndc9("00093505810")


def test_normalize_ndc11():
    assert normalize_ndc11("0002-3227-30") == "00002322730"
    assert normalize_ndc11("00002322730") == "00002322730"
    assert normalize_ndc11("0002-3227") is None


@pytest.mark.parametrize("raw,expected", [
    ("ANDA209288", "ANDA209288"),
    ("NDA021436", "NDA021436"),
    ("ANDA 9288", "ANDA009288"),
    ("BLA125057", "BLA125057"),
    ("BN761088", "BLA761088"),
    ("OTC MONOGRAPH", None),
    (None, None),
])
def test_normalize_appl_no(raw, expected):
    assert normalize_appl_no(raw) == expected


def test_orange_book_appl_no_matches_openfda_spelling():
    assert orange_book_appl_no("A", "209288") == normalize_appl_no("ANDA209288")
    assert orange_book_appl_no("N", "020702") == normalize_appl_no("NDA020702")
    assert orange_book_appl_no("X", "1") is None


# ----------------------------------------------------------------- strengths
def test_parse_strength_folds_units_to_mg():
    assert parse_strength("EQ 40MG BASE") == parse_strength("40 mg/1")
    assert parse_strength("atorvastatin 40 MG") == parse_strength("EQ 40MG BASE")
    assert parse_strength("1 G") == parse_strength("1000 MG")


def test_parse_strength_distinguishes_different_strengths():
    assert parse_strength("EQ 10MG BASE") != parse_strength("EQ 40MG BASE")


def test_parse_strength_handles_combinations_and_blanks():
    assert parse_strength("10MG;12.5MG") == frozenset({(10.0, "MG"), (12.5, "MG")})
    assert parse_strength("") == frozenset()
    assert parse_strength(None) == frozenset()


# ------------------------------------------------------------------ TE codes
def test_te_subgroups_splits_multi_codes():
    assert te_subgroups("AB1,AB2,AB3,AB4") == {"AB1", "AB2", "AB3", "AB4"}
    assert te_subgroups("AB") == {"AB"}
    assert te_subgroups("") == set()
    assert te_subgroups(None) == set()


def test_ab_subgroups_do_not_intersect():
    """AB1 and AB2 mark different reference drugs and must NOT be equivalent."""
    assert not (te_subgroups("AB1") & te_subgroups("AB2"))
    assert te_subgroups("AB1,AB2,AB3") & te_subgroups("AB2")


# --------------------------------------------------------------- adjudication
@pytest.fixture(scope="module")
def adj():
    from subst_data.grade import Adjudicator
    return Adjudicator()


#: (rxcui_a, rxcui_b, expected grade, expected rule, description)
CASES = [
    ("617311", "617320", "A", "A1",
     "atorvastatin 40 MG generic vs Lipitor -- Orange Book AB"),
    ("2563977", "285018", "A", "A3",
     "Semglee vs Lantus -- Purple Book 351(k) Interchangeable"),
    ("2273517", "1657864", "B", "B4",
     "Ruxience vs Rituxan -- 351(k) Biosimilar, not interchangeable"),
    ("2105831", "2273517", "B", "B5",
     "Truxima vs Ruxience -- two follow-ons of one reference product"),
    ("1801289", "993518", "B", "B3",
     "bupropion ER 150 MG -- different AB subgroups, different RLDs"),
    ("866514", "866436", "C", "C1",
     "metoprolol tartrate vs succinate -- same ATC5, different salt"),
    ("617311", "198211", "C", "C2",
     "atorvastatin vs simvastatin -- same ATC4 statin subgroup"),
    ("617311", "308191", "D", "D1",
     "atorvastatin vs amoxicillin -- unrelated"),
]


@needs_db
@pytest.mark.parametrize("a,b,grade,rule,desc", CASES, ids=[c[4][:40] for c in CASES])
def test_grade(adj, a, b, grade, rule, desc):
    v = adj.judge(a, b)
    assert v.grade == grade, f"{desc}: got {v.grade}{v.rule_id} -- {v.label}"
    assert v.rule_id == rule, f"{desc}: got rule {v.rule_id} -- {v.label}"


@needs_db
@pytest.mark.parametrize("a,b,grade,rule,desc", CASES, ids=[c[4][:40] for c in CASES])
def test_every_verdict_carries_traceable_evidence(adj, a, b, grade, rule, desc):
    """Requirement: every verdict must be checkable by hand against a source field."""
    v = adj.judge(a, b)
    assert v.evidence, f"{desc}: no evidence chain"
    for e in v.evidence:
        assert e.source and e.file and e.field, f"{desc}: incomplete evidence {e}"
    assert v.action and v.confidence in ("high", "medium", "low")
    assert v.to_dict()["grade"] == v.grade
    assert v.explain()


@needs_db
def test_symmetry(adj):
    """Substitutability is a symmetric relation; the grade must not depend on order."""
    for a, b, grade, _rule, desc in CASES:
        assert adj.judge(b, a).grade == grade, f"asymmetric: {desc}"


@needs_db
def test_identical_rxcui_is_grade_a(adj):
    v = adj.judge("617311", "617311")
    assert (v.grade, v.rule_id) == ("A", "A0")
    assert "trivially substitutable" not in v.explain()
    assert "two distinct FDA products" in v.explain()
    assert "pharmacist" in v.action.lower()
    assert "state" in v.action.lower()
    assert "substitute directly" not in v.action.lower()


@needs_db
def test_ab_verdict_cites_matching_strength_and_te_code(adj):
    """Guards the bug where a 40 MG query was answered with 10 MG Orange Book rows."""
    v = adj.judge("617311", "617320")
    assert v.details["a_te_code"].startswith("AB")
    assert v.details["b_te_code"].startswith("AB")
    strengths = [e.value for e in v.evidence if e.field == "Strength"]
    assert strengths, "no strength cited"
    assert len({frozenset(parse_strength(s)) for s in strengths}) == 1, \
        f"cited mismatched strengths: {strengths}"
    # The branded side must resolve to its own NDA, not to the generic's ANDA.
    assert v.details["a_appl_no"] != v.details["b_appl_no"]


@needs_db
def test_unknown_rxcui_is_grade_u_not_an_exception(adj):
    """An identifier that does not resolve is a gap, not a finding.

    It used to be `D0`, which shares a grade -- and so an action, and every
    aggregate keyed on the letter -- with "these two are confirmed unrelated".
    """
    v = adj.judge("999999999", "617311")
    assert v.grade == "U" and v.rule_id == "U0"
    assert v.caveats


@needs_db
def test_biologic_vs_small_molecule_is_not_substitutable(adj):
    v = adj.judge("1657864", "617311")      # Rituxan vs atorvastatin
    assert v.grade == "D"


# --------------------------------------------------------------------------
# Rule Catalogue
#
# The rule id -- not the grade letter -- is this project's first-class unit
# (`CONTEXT.md`). These pin the catalogue as its single authority: a closed
# enumeration that every verdict derives its grade and action from, so the two
# cannot drift apart and a rule cannot be added by accident.
# --------------------------------------------------------------------------

#: Every rule the adjudicator may emit, and the grade it belongs to. Pinned
#: here rather than read back from the catalogue: a test that derives its
#: expectation from the thing under test cannot fail. Adding a rule, or moving
#: one between grades, is a deliberate contract change and must be made here too.
EXPECTED_RULES = {
    "A0": "A", "A1": "A", "A2": "A", "A3": "A",
    "B1": "B", "B2": "B", "B3": "B", "B4": "B",
    "B5": "B", "B6": "B", "B7": "B",
    "C1": "C", "C2": "C",
    "D1": "D", "D2": "D",
    # Gaps in what can be adjudicated, not findings about the pair. See
    # docs/adr/0002-unknown-is-not-a-grade-d.md.
    "U0": "U", "U1": "U", "U2": "U", "U3": "U", "U4": "U", "U5": "U",
}


def test_rule_catalogue_is_a_closed_enumeration():
    from subst_data.grade import RULE_CATALOGUE
    assert set(RULE_CATALOGUE) == set(EXPECTED_RULES)


def test_every_rule_carries_the_grade_it_is_pinned_to():
    from subst_data.grade import RULE_CATALOGUE
    assert {r: e.grade for r, e in RULE_CATALOGUE.items()} == EXPECTED_RULES


def test_every_rule_declares_a_label_action_and_meaning():
    from subst_data.grade import RULE_CATALOGUE
    for rule_id, rule in RULE_CATALOGUE.items():
        assert rule.rule_id == rule_id
        assert rule.label, rule_id
        assert rule.action, rule_id
        assert rule.meaning, rule_id


def test_every_label_template_renders_with_its_own_placeholders():
    """A malformed or renamed placeholder must not wait for a live adjudication.

    Only four rules carry a placeholder, and the pairs that reach them need the
    database. Without this the first sign of a broken template would be a
    KeyError in production on every AB-rated pair.
    """
    from subst_data.grade import RULE_CATALOGUE
    for rule_id, rule in RULE_CATALOGUE.items():
        rendered = rule.label.format(**{p: "X" for p in rule.placeholders})
        assert rendered and "{" not in rendered, rule_id


def test_biologic_relationship_reads_its_grade_from_the_catalogue():
    """The bulk biologics export ships this letter straight to the frontend.

    It used to restate the grade rather than read it, which is a second source
    of truth for the one thing the catalogue exists to own.
    """
    from subst_data.grade import RULE_CATALOGUE, _rel
    for rule_id in ("A3", "B4", "B5", "B6"):
        assert _rel(rule_id) == (RULE_CATALOGUE[rule_id].grade, rule_id)
        assert _rel(rule_id)[0] == EXPECTED_RULES[rule_id]


@needs_db
@pytest.mark.parametrize("a,b,grade,rule,desc", CASES, ids=[c[4][:40] for c in CASES])
def test_a_verdict_carries_the_action_its_rule_declares(adj, a, b, grade, rule, desc):
    from subst_data.grade import RULE_CATALOGUE
    v = adj.judge(a, b)
    assert v.action == RULE_CATALOGUE[v.rule_id].action, desc
    assert v.label and "{" not in v.label, desc


#: Rules that legitimately share one sentence of advice. A grade groups rules
#: into an action class, so sharing inside a group is the point; sharing across
#: one is a distinction the catalogue has lost. Pinned so an edit that collapses
#: `C1` back into `C2` fails here rather than on a result card.
EXPECTED_ACTION_GROUPS = {
    frozenset({"A0", "A1", "A2", "A3"}),
    frozenset({"B1", "B2", "B3", "B4", "B5", "B6", "B7"}),
    frozenset({"C1"}),
    frozenset({"C2"}),
    frozenset({"D1", "D2"}),
    # Each gap leaves the reader a different next step, so none of them can
    # share a sentence with another.
    frozenset({"U0"}), frozenset({"U1"}), frozenset({"U2"}), frozenset({"U3"}),
    frozenset({"U4"}), frozenset({"U5"}),
}


def test_rules_asking_for_different_actions_do_not_share_a_sentence():
    from subst_data.grade import RULE_CATALOGUE
    by_action = {}
    for rule in RULE_CATALOGUE.values():
        by_action.setdefault(rule.action, set()).add(rule.rule_id)
    assert {frozenset(ids) for ids in by_action.values()} == EXPECTED_ACTION_GROUPS


def test_c1_and_c2_ask_the_reader_to_do_different_things():
    """C1 is one substance in two forms; C2 is a different drug of the class.

    One needs a dose conversion confirmed, the other is a decision to change
    therapy. They share the letter C, which is why the letter cannot be what
    the reader is shown.
    """
    from subst_data.grade import RULE_CATALOGUE
    c1, c2 = RULE_CATALOGUE["C1"], RULE_CATALOGUE["C2"]
    assert c1.grade == c2.grade == "C"
    assert c1.action != c2.action
    assert "conversion" in c1.action.lower()
    assert "interchange" in c2.action.lower()
    # Both name the prescriber, for different reasons: C1 to confirm a dose
    # conversion, C2 because the choice of drug is theirs to make. A reader
    # who only ever sees one of these must still be told who decides.
    assert "prescriber" in c1.action.lower()
    assert "prescriber" in c2.action.lower()


def test_the_catalogue_serialises_the_rules_a_payload_may_carry():
    """Exports ship the entries they can emit, so no frontend restates them."""
    from subst_data.grade import catalogue_payload
    payload = catalogue_payload(["C2"])
    assert set(payload) == {"C2"}
    assert payload["C2"]["grade"] == "C"
    assert payload["C2"]["action"] and payload["C2"]["meaning"]
    assert "label" not in payload["C2"], "the label is per-verdict, not per-rule"


# --------------------------------------------------------------------------
# Unknown
#
# `U*` says the module could not answer; `D*` says it answered "no". The two
# used to share grade D, separated only by a `confidence` field that any
# aggregate keyed on the letter ignored.
# --------------------------------------------------------------------------

def _blanked(adj, monkeypatch, rxcui, *, atc=None, fda=True):
    """Resolve `rxcui` normally, then remove a source from what it resolved to.

    Blanking after resolution keeps the test on `judge()`'s public path while
    reaching pairs the committed database has no natural example of.
    """
    import dataclasses
    real = adj.resolve

    def resolve(cui):
        side = real(cui)
        if cui != rxcui:
            return side
        if atc is not None:
            side = dataclasses.replace(
                side, concept=dataclasses.replace(side.concept, atc=atc))
        if not fda:
            side = dataclasses.replace(side, ob_rows=[], pb_rows=[])
        return side

    monkeypatch.setattr(adj, "resolve", resolve)


@needs_db
def test_a_side_in_none_of_the_sources_is_unknown_not_unrelated(adj, monkeypatch):
    _blanked(adj, monkeypatch, "308191", atc=(), fda=False)
    v = adj.judge("617311", "308191")
    assert v.grade == "U" and v.rule_id == "U2", v.explain()


@needs_db
def test_a_side_with_no_atc_but_an_fda_record_cannot_be_classified(adj, monkeypatch):
    _blanked(adj, monkeypatch, "308191", atc=())
    v = adj.judge("617311", "308191")
    assert v.grade == "U" and v.rule_id == "U1", v.explain()
    assert "WHO has not" not in v.action
    assert "available records" in v.action


@needs_db
def test_combination_and_its_component_do_not_share_product_identity(adj):
    for pair in [("1000000", "197361"), ("197361", "1000000")]:
        result = adj.judge(*pair)
        assert result.rule_id == "U1", result.explain()
        assert "1000000" in result.label
        assert "combination" in result.action
        assert "C08CA01" not in [
            e.value for e in result.evidence if e.record == "1000000" and "ATC" in e.source]


@needs_db
def test_two_fully_described_drugs_with_nothing_in_common_stay_a_finding(adj):
    """`D1` keeps meaning what it said: both sides known, and unrelated."""
    v = adj.judge("617311", "308191")
    assert v.grade == "D" and v.rule_id == "D1"
    assert v.confidence == "high"


@needs_db
def test_a_gap_on_one_side_does_not_hide_a_finding_on_the_other(adj, monkeypatch):
    """Unknown is not on the A-B-C-D axis, and never outranks an answer.

    Blanking atorvastatin's ATC leaves the Orange Book branch untouched, and
    that branch still has the evidence for A1.
    """
    _blanked(adj, monkeypatch, "617311", atc=())
    v = adj.judge("617311", "617320")
    assert v.grade == "A" and v.rule_id == "A1", v.explain()


@needs_db
def test_a_biologic_against_a_concept_no_source_describes_is_a_gap(adj, monkeypatch):
    """`D2` asserts the other side is a small molecule. Sometimes we cannot say.

    The rule means "these two have no common equivalence pathway", which rests
    on knowing what the other side is. Where no source describes it, that is
    not known, and the biologic branch was the one place still answering with a
    finding regardless.
    """
    _blanked(adj, monkeypatch, "617311", atc=(), fda=False)
    v = adj.judge("1657864", "617311")      # Rituxan vs a concept nothing describes
    assert v.grade == "U" and v.rule_id == "U2", v.explain()


@needs_db
def test_a_biologic_against_a_known_small_molecule_is_still_a_finding(adj):
    """Both sides described: no equivalence pathway exists, and that is D2."""
    v = adj.judge("1657864", "617311")      # Rituxan vs atorvastatin
    assert v.grade == "D" and v.rule_id == "D2"


def test_unknown_is_not_a_position_on_the_ordered_axis():
    from subst_data.grade import RULE_CATALOGUE
    ordered = {r.grade for r in RULE_CATALOGUE.values()} - {"U"}
    assert ordered == {"A", "B", "C", "D"}


# --------------------------------------------------------------------------
# Cost vocabulary
#
# `CONTEXT.md` bans "Price" for an amount: a NADAC acquisition cost, a Medicare
# reimbursement rate and a patient's copay differ by an order of magnitude and
# the word distinguishes none of them. The ban covers identifiers a developer
# reads, not the compressed wire keys, which mean nothing without their schema.
#
# Names for a date, a unit, a count, or whether an amount exists at all are not
# amounts and stay as they are: `pricing_unit`, `price_as_of`, `n_priced`.
# --------------------------------------------------------------------------

#: Substrings that name or carry an amount without saying which money it is.
UNQUALIFIED_AMOUNT_NAMES = (
    "price_per_unit",
    "nadac_price",
    "_price_for",
    "_prices(",
    "price_per_mg",
)


def test_no_amount_on_the_export_path_is_named_only_price():
    root = Path(__file__).resolve().parent.parent
    sources = sorted((root / "subst_data").glob("*.py")) + [root / "price_compare.py"]
    offences = []
    for path in sources:
        text = path.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            # Dropping the pre-rename table has to name it, and a comment
            # explaining the rename has to be able to say what it renamed.
            if line.lstrip().startswith(("DROP ", "--", "#")):
                continue
            for name in UNQUALIFIED_AMOUNT_NAMES:
                if name in line:
                    offences.append(f"{path.name}:{lineno} {name}")
    assert not offences, "unqualified amount names:\n" + "\n".join(offences[:20])


def test_no_report_table_heads_an_amount_column_as_a_bare_price():
    """A table gets screenshotted; the disclaimer above it does not travel.

    Every column of money in a generated report has to say which money it is
    in the header itself, because that is the last place a reader still sees
    it. `$/unit` says only that the figure is per unit.
    """
    root = Path(__file__).resolve().parent.parent
    offences = []
    for path in sorted((root / "subst_data").glob("*.py")):
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            # Any string literal holding a column separator, not just one that
            # opens a row: a header long enough to wrap is split across two
            # implicit-concatenation lines, and matching only the first would
            # leave every continuation unguarded -- which is what happened when
            # these very headers were wrapped.
            if "|" not in line or '"' not in line:
                continue
            for cell in line.split("|"):
                cell = cell.strip().strip('",\' ')
                if "$/" in cell and not any(
                        w in cell for w in ("NADAC", "Acquisition", "Part D")):
                    offences.append(f"{path.name}:{lineno} {cell!r}")
    assert not offences, "amount columns with no basis:\n" + "\n".join(offences)


# --------------------------------------------------------------------------
# Contract step
#
# `with_savings` and `with_prices` were kept beside their basis-qualified
# replacements so no caller had to move in the same commit. Both migrations
# have landed, so the transitional names go: two spellings of one count is a
# standing invitation to read the wrong one.
# --------------------------------------------------------------------------

#: Payload keys withdrawn now that every caller reads the qualified name.
WITHDRAWN_PAYLOAD_KEYS = ("with_savings", "with_prices", "price_basis")


def test_no_export_still_emits_a_withdrawn_key():
    root = Path(__file__).resolve().parent.parent
    offences = []
    for name in ("substitutability", "biologics", "atc_classes"):
        path = root / "frontend" / "public" / "data" / f"{name}.json"
        if not path.exists():
            continue
        meta = json.loads(path.read_text(encoding="utf-8"))["meta"]
        keys = set(meta) | set(meta.get("coverage", {}))
        for key in WITHDRAWN_PAYLOAD_KEYS:
            if key in keys:
                offences.append(f"{name}.json: {key}")
    assert not offences, "withdrawn keys still shipped: " + ", ".join(offences)


def test_the_disclaimer_is_named_for_what_it_holds():
    """A sentence for a reader, beside an enum for a caller.

    It was `price_basis`, which named neither: the basis is the enum next to
    it, and the word this project bans is the one it led with.
    """
    root = Path(__file__).resolve().parent.parent
    path = root / "frontend" / "public" / "data" / "substitutability.json"
    if not path.exists():
        pytest.skip("run `python price_compare.py export`")
    meta = json.loads(path.read_text(encoding="utf-8"))["meta"]
    assert "NADAC" in meta["cost_disclaimer"]
    assert meta["cost_basis"] == "acquisition_cost"

@needs_db
def test_cli_and_explanation_use_the_catalogue_rule_id_without_prefixes(capsys, adj):
    import substitutability
    substitutability.main(["demo", "--offline"])
    output = capsys.readouterr().out.splitlines()
    assert output[0].split()[0] == "RULE"
    assert [line.split()[0] for line in output[2:2 + len(CASES)]] == [case[3] for case in CASES]
    for first, second, _, rule, _ in CASES:
        result = adj.judge(first, second)
        assert result.explain().startswith(rule + " · ")
        assert result.action in result.explain()
        assert result.to_dict()["rule_id"] == rule
