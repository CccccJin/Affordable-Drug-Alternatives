"""Graded substitutability adjudication with a per-field evidence chain.

The rule catalogue defines the grade, label, action and meaning of every
result. See ``substitutability.py`` for the rule families and ``docs/adr/``
for how gaps in the available evidence are handled.

Every verdict carries :class:`Evidence` rows naming the source file, the record
key and the exact field the conclusion was drawn from, so a reviewer can open
``products.txt`` at that application number and check it by hand.
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter
from fractions import Fraction
from string import Formatter
from dataclasses import dataclass, field, asdict
from pathlib import Path

try:
    from .ndcutil import normalize_ndc9
    from .units import MG_PER_UNIT
    from . import rxnav
except ImportError:                                   # direct script execution
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from subst_data.ndcutil import normalize_ndc9
    from subst_data.units import MG_PER_UNIT
    from subst_data import rxnav

DB_PATH = Path(__file__).resolve().parent / "cache" / "substitutability.sqlite"

#: Orange Book codes that mean "FDA considers these therapeutically equivalent".
#: ``AB`` is the code the pharmacy-substitution rule keys on; the others are
#: equally equivalent but apply to specific formulation classes.
TE_EQUIVALENT_PREFIXES = ("AB", "AA", "AN", "AO", "AP", "AT")

#: Meaning of the non-equivalent ``B*`` ratings, quoted for the evidence chain.
TE_B_MEANING = {
    "BC": "extended-release dosage form; bioequivalence not established",
    "BD": "documented bioequivalence problem",
    "BE": "delayed-release oral dosage form; not shown equivalent",
    "BN": "product in an aerosol nebuliser system; not shown equivalent",
    "BP": "potential bioequivalence problem",
    "BR": "suppository/enema for systemic use; not shown equivalent",
    "BS": "product with a standard deficiency",
    "BT": "topical product with bioequivalence issues",
    "BX": "insufficient data to determine therapeutic equivalence",
    "B*": "under FDA review for a potential bioequivalence problem",
}

@dataclass(frozen=True)
class Rule:
    """One entry of the :data:`RULE_CATALOGUE`.

    ``label`` is a format template: the four rules whose wording cites a code or
    an identifier carry a placeholder the adjudicator fills in. ``meaning`` and
    ``action`` are the halves written for a reader -- what the relationship is,
    and what may be done about it -- and both are shipped by
    :func:`catalogue_payload` for a surface to render rather than restate.
    """

    rule_id: str
    grade: str
    label: str
    action: str
    meaning: str

    @property
    def placeholders(self) -> frozenset:
        """Field names this rule's label template requires.

        Raises ``ValueError`` on a malformed template, which is why
        :func:`_catalogue` touches it: a stray brace or a renamed field then
        fails at import rather than at the first adjudication that hits it.
        """
        return frozenset(f for _, f, _, _ in Formatter().parse(self.label) if f)


def _catalogue(*rules: Rule) -> dict:
    by_id = {r.rule_id: r for r in rules}
    if len(by_id) != len(rules):
        raise ValueError("duplicate rule id in the catalogue")
    for rule in rules:
        rule.placeholders          # rejects a malformed label at import time
    return by_id


#: The sentence every rule of a grade shares, where they can share one.
#: Grade C is absent on purpose: `C1` is one substance in another form and
#: `C2` is a different drug of the same class, so they ask the reader to do
#: different things and each writes its own.
_ACTION = {
    "A": "Ask a pharmacist to verify the products, prescription and applicable state "
         "rules before any substitution.",
    "B": "Do not assume automatic substitution. Ask a prescriber to review the pair.",
    "D": "No substitutability relationship established.",
}

#: Every rule the adjudicator may emit, and the single authority for what each
#: one means. The grade letter groups rules into action classes; it is *not* the
#: unit of adjudication, and nothing may look up an action by letter alone --
#: `C1` (a salt of one substance) and `C2` (a different substance in the same
#: class) share a letter and ask the reader to do different things.
#:
#: This enumeration is closed. Adding a rule is a deliberate contract change,
#: and `tests/test_substitutability.py` pins the id set so it cannot happen by
#: accident. Both producers of a grade -- `judge()` and `biologic_relationship`
#: -- read the letter from here.
#:
#: `meaning` and `action` are the reader-facing halves: what the relationship
#: is, and what may be done about it. `catalogue_payload` ships them, and the
#: surfaces that explain a rule render them rather than restating them --
#: editing one of these strings changes what the page says.
RULE_CATALOGUE = _catalogue(
    Rule("A0", "A", "identical RxNorm concept", _ACTION["A"],
         "The same RxNorm concept on both sides."),
    Rule("A1", "A",
         "Orange Book therapeutic equivalence {codes} on the same "
         "reference-listed drug", _ACTION["A"],
         "FDA rates both products therapeutically equivalent to one reference-"
         "listed drug."),
    Rule("A2", "A",
         "Orange Book therapeutic equivalence {codes} (non-AB equivalence "
         "class)", _ACTION["A"],
         "FDA equivalence under a code other than AB, applying to a specific "
         "formulation class."),
    Rule("A3", "A",
         "Purple Book 351(k) INTERCHANGEABLE biologic and its reference "
         "product", _ACTION["A"],
         "FDA has designated the follow-on biologic interchangeable with its "
         "reference product."),
    Rule("B1", "B", "Orange Book rating {codes} does not establish therapeutic equivalence", _ACTION["B"],
         "At least one product carries an FDA B code. For BX, the available data "
         "are insufficient to determine therapeutic equivalence."),
    Rule("B2", "B",
         "same ingredient and dosage form, but a usable TE rating is missing", _ACTION["B"],
         "The records lack a usable FDA rating for at least one product."),
    Rule("B3", "B",
         "same ingredient and dosage form, but different TE subgroups "
         "(different reference-listed drugs)", _ACTION["B"],
         "Both products are rated, but against different reference-listed "
         "drugs, so the ratings do not link them to each other."),
    Rule("B4", "B",
         "Purple Book 351(k) BIOSIMILAR (not interchangeable) and its "
         "reference product", _ACTION["B"],
         "A biosimilar that FDA has not designated interchangeable."),
    Rule("B5", "B",
         "two 351(k) follow-on biologics of the same reference product",
         _ACTION["B"],
         "Both follow-ons name the same reference product. Those findings do "
         "not establish interchangeability between the two follow-ons."),
    Rule("B6", "B",
         "same biologic proper name under separate BLAs, no 351(k) link",
         _ACTION["B"],
         "Distinct originator licences of one proper name, with no follow-on "
         "relationship between them."),
    Rule("B7", "B",
         "same active ingredient and ATC substance, but no Orange Book "
         "equivalence rating links these products", _ACTION["B"],
         "The same substance on both sides, but no FDA equivalence finding "
         "was reached; they may differ in dosage form, strength or route."),
    Rule("C1", "C",
         "same WHO ATC level-5 substance class, different active ingredient "
         "(typically a salt, ester or isomer variant)",
         "Ask a prescriber to review the formulations and any dose conversion.",
         "The products share a base ingredient but have different precise "
         "ingredient identifiers. The formulation may affect availability and release."),
    Rule("C2", "C",
         "same WHO ATC level-4 chemical subgroup, different substance",
         "Ask a prescriber to assess any therapeutic interchange and review the dose.",
         "A shared WHO ATC subgroup is not an FDA equivalence finding. "
         "Members may differ in potency and dosing and may not be substituted "
         "on this basis alone."),
    Rule("D1", "D", "no equivalence or therapeutic-class relationship found",
         _ACTION["D"],
         "Different ingredients and unrelated ATC classes."),
    Rule("D2", "D", "one product is a licensed biologic, the other is not",
         _ACTION["D"],
         "Biologics and small-molecule drugs have no common equivalence "
         "pathway, so no FDA determination is possible."),

    # Gaps. Not positions on the A-B-C-D axis and not comparable with it:
    # these say the question could not be answered, where D says it was
    # answered "no". Each names a different missing source, because each
    # leaves the reader a different thing to do about it.
    Rule("U0", "U", "RXCUI {rxcui} not found in RxNorm",
         "Not adjudicated: the identifier did not resolve. Check it and "
         "try again.",
         "Nothing could be looked up, so no source was consulted."),
    Rule("U1", "U",
         "no verified ATC code for RXCUI {rxcui} in the available records",
         "The available records cannot establish a class comparison. Check "
         "the ATC mapping for the full product, including every component of a combination.",
         "An FDA product was found, but the ATC mapping needed to compare classes is missing."),
    Rule("U2", "U",
         "no verified FDA product or ATC mapping for RXCUI {rxcui}",
         "Check the product identifier and source coverage before comparing this pair.",
         "These records could not link the concept to an FDA product or an ATC code."),
    Rule("U3", "U",
         "Purple Book license relationship only, presentation match unverified",
         "Check the marketed strength, dosage form, route and device for both "
         "products with a pharmacist or prescriber.",
         "The selected presentations differ or are incomplete. The license "
         "finding alone cannot establish a match for this pair."),
    Rule("U4", "U",
         "ATC information without a verified product or ingredient relationship",
         "Check the complete active ingredient list and the FDA product identifiers.",
         "The available classification cannot establish the identity of both products."),
    Rule("U5", "U",
         "Orange Book product selection required",
         "Check both FDA application and product numbers with a pharmacist or prescriber.",
         "The RxCUIs reach several product pairs with different findings or presentations. "
         "A finding for one pair cannot be applied to the entire query."),
)

_STRENGTH_RE = re.compile(r"(?<![\d.])(\d+(?:\.\d+)?|\.\d+)\s*(MG|MCG|UG|NG|GM|G|%|UNIT|UNITS|IU|MEQ|ML)\b")


@dataclass
class Evidence:
    """One traceable assertion: which file, which record, which field."""

    source: str
    file: str
    record: str
    field: str
    value: str
    note: str = ""

    def __str__(self) -> str:
        tail = f"  -- {self.note}" if self.note else ""
        return f"[{self.source}] {self.file}:{self.record} {self.field}={self.value!r}{tail}"


@dataclass
class Verdict:
    grade: str
    rule_id: str
    label: str
    action: str
    confidence: str
    rxcui_a: str
    rxcui_b: str
    name_a: str | None = None
    name_b: str | None = None
    evidence: list[Evidence] = field(default_factory=list)
    caveats: list[str] = field(default_factory=list)
    details: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["evidence"] = [asdict(e) for e in self.evidence]
        return d

    def explain(self) -> str:
        lines = [
            f"{self.rule_id} · {self.label}",
            f"  {self.rxcui_a} {self.name_a or '?'}",
            f"  {self.rxcui_b} {self.name_b or '?'}",
            f"  {self.action}",
            f"  Evidence confidence · {self.confidence}",
        ]
        if self.caveats:
            lines.append("  Limitations")
            lines += [f"    ! {c}" for c in self.caveats]
        lines.append("  Evidence")
        lines += [f"    {i + 1}. {e}" for i, e in enumerate(self.evidence)]
        return "\n".join(lines)


def parse_strength(text: str | None) -> frozenset:
    """Extract comparable (amount, unit) pairs from a free-text strength.

    Handles the three spellings the sources use for the same thing:
    Orange Book ``"EQ 40MG BASE"``, openFDA ``"40 mg/1"``, RxNorm ``"atorvastatin 40 MG"``.
    Amounts in mass units are folded to milligrams so ``1 G`` == ``1000 MG``.
    """
    if not text:
        return frozenset()
    out = set()
    text = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", text.upper())
    for amount, unit in _STRENGTH_RE.findall(text):
        value, unit = Fraction(amount), unit.upper()
        if unit in MG_PER_UNIT:
            out.add((value * MG_PER_UNIT[unit], "MG"))
        elif unit == "ML":
            continue                    # a volume denominator, not a strength
        else:
            out.add((value, "UNITS" if unit in ("UNIT", "UNITS", "IU") else unit))
    return frozenset(out)


_CONCENTRATION = re.compile(r"/\s*(?:\d*\.?\d+\s*)?(?:ML|G|GM)\b", re.I)


def matches_single_strength(strength: str, component: str) -> bool:
    """An SCDC mass alone cannot identify a concentration with the same numerator."""
    strength = (strength or "").split("**")[0]
    if _CONCENTRATION.search(strength) or _CONCENTRATION.search(component):
        from dose_form import normalize_strength
        ob = normalize_strength(re.sub(r"(?<=MG) (?:BASE|IRON|ACID)(?=/)", "", strength, flags=re.I)).components
        rx = normalize_strength(component).components
        return (len(ob) == len(rx) == 1 and bool(rx[0].concentration)
                and rx[0].concentration == ob[0].concentration
                and (not rx[0].total or rx[0].total == ob[0].total))
    return bool(parse_strength(strength) & parse_strength(component))


def matches_combination(ingredient: str, strength: str, components: tuple[str, ...]) -> bool:
    """Match simple multi-ingredient doses by name, preserving multiplicity.

    Orange Book names and strengths are parallel lists. SCDC order can differ.
    A concentration, interval, or ambiguous assignment is outside this check.
    """
    ingredients = [n.strip().upper() for n in ingredient.split(";")]
    amounts = [s.strip().upper() for s in strength.split("**")[0].split(";")]
    if len(ingredients) != len(amounts) or len(components) != len(amounts) or len(amounts) < 2:
        return False
    rx = {}
    for text in components:
        text = text.strip().upper()
        match = _STRENGTH_RE.search(text)
        if not match or match.end() != len(text) or "/" in text:
            return False
        name = text[:match.start()].strip()
        if not name or name in rx:
            return False
        rx[name] = parse_strength(match[0])
    for name, amount in zip(ingredients, amounts):
        if not _STRENGTH_RE.fullmatch(amount.removeprefix("EQ ").removesuffix(" BASE")):
            return False
        if name not in rx and amount.startswith("EQ ") and amount.endswith(" BASE"):
            # Only an explicit base-equivalent strength can match the base
            # name in RxNorm. Never drop an arbitrary trailing name token.
            name = re.sub(r" (?:BESYLATE|CALCIUM|HYDROCHLORIDE|PHOSPHATE|SODIUM)$", "", name)
        expected = parse_strength(amount)
        if not expected or rx.pop(name, None) != expected:
            return False
    return not rx


#: Orange Book writes "CAPSULE, DELAYED REL PELLETS"; RxNorm writes "Delayed
#: Release Oral Capsule". Only the head noun and a few release qualifiers are
#: reliably comparable, and that is enough to keep the forms that matter apart.
_FORM_WORDS = ("CAPSULE", "TABLET", "SOLUTION", "SUSPENSION", "CREAM", "OINTMENT",
               "GEL", "LOTION", "PATCH", "INJECTABLE", "INJECTION", "AEROSOL",
               "POWDER", "SUPPOSITORY", "FILM", "GRANULE", "SYRUP", "ELIXIR",
               "IMPLANT", "INSERT", "SPRAY", "FOAM", "PASTE", "SHAMPOO")

#: Qualifiers that change how a product is taken and must agree on both sides.
_FORM_QUALIFIERS = ("DISINTEGRATING", "CHEWABLE", "EXTENDED RELEASE",
                    "DELAYED RELEASE", "SUBLINGUAL", "BUCCAL", "EFFERVESCENT")


#: The Orange Book abbreviates release qualifiers ("DELAYED REL PELLETS");
#: RxNorm spells them out. Expand before comparing or every delayed-release
#: capsule looks incompatible with itself.
_OB_ABBREV = (
    ("DELAYED REL", "DELAYED RELEASE"),
    ("EXTENDED REL", "EXTENDED RELEASE"),
    ("EXT REL", "EXTENDED RELEASE"),
)


def _expand_ob_form(ob_dosage_form: str) -> str:
    out = ob_dosage_form.upper()
    for short, long in _OB_ABBREV:
        if long not in out:
            out = out.replace(short, long)
    return out


def dose_form_compatible(rxnorm_forms, ob_dosage_form: str | None) -> bool:
    """Is an Orange Book dosage form consistent with RxNorm's dose form?

    Prevacid 30 MG exists as a delayed-release *capsule* (NDA020406) and as an
    orally disintegrating *tablet* (NDA021428). Both are AB-rated at 30 mg, but
    they are not substitutable for one another, and the NDC-to-application
    mapping happily returns both for one RXCUI. Without this check the pipeline
    offers a capsule as an equivalent for an ODT.

    Returns True when RxNorm is silent -- an unknown form must not silently
    exclude everything.
    """
    if not rxnorm_forms or not ob_dosage_form:
        return True
    ob = _expand_ob_form(ob_dosage_form)
    rx = " ".join(rxnorm_forms).upper()

    # A tablet that must first be dispersed has a different administration form.
    # Compare the parsed facets only for explicit tablet transformations. Other
    # families can have incomplete RxNorm facets (e.g. "Injection").
    if "TABLET" in ob and "TABLET" in rx:
        from dose_form import normalize_dose_form
        ob_basic = normalize_dose_form(ob).basic_dose_form
        rx_basic = {normalize_dose_form(f, "rxnorm").basic_dose_form for f in rxnorm_forms}
        if ob_basic and None not in rx_basic and ob_basic not in rx_basic:
            return False
    ob_head = next((w for w in _FORM_WORDS if w in ob), None)
    if ob_head:
        # "INJECTABLE" and "INJECTION" name the same thing across the sources.
        heads = {ob_head}
        if ob_head in ("INJECTABLE", "INJECTION"):
            heads = {"INJECTABLE", "INJECTION"}
        if not any(h in rx for h in heads):
            return False
    for qualifier in _FORM_QUALIFIERS:
        if (qualifier in ob) != (qualifier in rx):
            return False
    return True


def _fill_volume(name: str | None) -> Fraction | None:
    volume = re.match(r"^\s*(\d+(?:\.\d+)?|\.\d+)\s*ML\b", name or "", re.I)
    return Fraction(volume[1]) if volume else None


def _stated_fills(strength: str) -> set[Fraction]:
    return {Fraction(value) for value in re.findall(r"/\s*(\d+(?:\.\d+)?|\.\d+)\s*ML\b", strength, re.I)}


def matches_fill_volume(rx_name: str | None, ob_strength: str | None) -> bool:
    """Match explicit RxNorm concentrations and fill volumes independently.

    The Orange Book can describe only a concentration (no package resolution).
    Never use that to link two different explicit fill volumes.
    """
    volume = _fill_volume(rx_name)
    if volume is None:
        return True
    if volume <= 0:
        return False
    from dose_form import normalize_strength
    strength = re.sub(r"(?<=MG) (?:BASE|IRON)(?=/)", "", ob_strength or "", flags=re.I)
    a = normalize_strength(rx_name).components
    b = normalize_strength(strength).components
    if len(a) != 1 or len(b) != 1 or not a[0].concentration or not b[0].concentration:
        return False
    if a[0].concentration != b[0].concentration:
        return False
    # A plain "/ML" is a pricing basis and states no fill volume.
    fills = _stated_fills(strength)
    return fills == {volume} if fills else b[0].total is None


def te_subgroups(te_code: str | None) -> set[str]:
    """Split an Orange Book TE cell into its individual codes.

    A product may hold several (``"AB1,AB2,AB3,AB4"``).  Two products are
    equivalent only if their code sets intersect: ``AB1`` and ``AB2`` mark
    *different* reference-listed-drug groups and are deliberately not
    interchangeable, which is the trap this function exists to avoid.
    """
    if not te_code:
        return set()
    return {c.strip().upper() for c in te_code.split(",") if c.strip()}


def _is_equivalent_code(code: str) -> bool:
    return bool(re.fullmatch(r"AB[0-9]*|AA|AN|AO|AP|AT", code))


def equivalent_codes(cell: str | None, *, ab_only: bool = False) -> set[str]:
    """Exclude negative and malformed ratings before intersecting products."""
    return {c for c in te_subgroups(cell)
            if _is_equivalent_code(c) and (not ab_only or c.startswith("AB"))}


_FEDERAL_REGISTER_NOTE = (
    " **Federal Register determination that product was not discontinued or "
    "withdrawn for safety or effectiveness reasons**"
)


def orange_strength(value: str | None) -> str:
    """Separate the exact administrative suffix documented in FDA's Orange Book preface.

    Preserve all other annotations, including levothyroxine's special situations
    reference. Marketing status and TE membership are checked separately.
    """
    return (value or "").removesuffix(_FEDERAL_REGISTER_NOTE)


def _ob_presentation(row) -> tuple:
    return row["ingredient"], row["dosage_form"], row["route"], orange_strength(row["strength"])


@dataclass(frozen=True)
class _OrangeFinding:
    rule: str
    field: str
    value: str
    note: str
    codes: tuple[str, ...] = ()


def _orange_finding(left, right) -> _OrangeFinding:
    """Read two TE fields only after matching the marketed presentations."""
    ta, tb = te_subgroups(left["te_code"]), te_subgroups(right["te_code"])
    shared = {code for code in ta & tb if _is_equivalent_code(code)}
    if shared:
        ab = {code for code in shared if code.startswith("AB")}
        codes = tuple(sorted(ab or shared))
        return _OrangeFinding(
            "A1" if ab else "A2", "TE_Code intersection", ", ".join(codes),
            "The two products share the same AB subgroup." if ab else
            "The two products share an FDA equivalence code for this formulation.", codes)
    if ta and tb and all(_is_equivalent_code(code) for code in ta | tb):
        return _OrangeFinding(
            "B3", "TE_Code intersection", f"empty ({sorted(ta)} vs {sorted(tb)})",
            "Different TE subgroups do not establish equivalence to each other.")
    bcodes = tuple(sorted(code for code in ta | tb if code.startswith("B")))
    if bcodes:
        reasons = [f"{code} · {TE_B_MEANING.get(code, 'no verified equivalence')}" for code in bcodes]
        return _OrangeFinding("B1", "TE_Code", ", ".join(bcodes), ". ".join(reasons), bcodes)
    return _OrangeFinding(
        "B2", "TE_Code", f"{left['te_code'] or '(none)'} / {right['te_code'] or '(none)'}",
        "At least one product lacks a usable therapeutic equivalence rating.")


@dataclass
class Side:
    """Everything known about one input RXCUI, resolved across all sources."""

    rxcui: str
    concept: rxnav.Concept
    ndc9: tuple[str, ...] = ()
    ob_rows: list[sqlite3.Row] = field(default_factory=list)
    pb_rows: list[sqlite3.Row] = field(default_factory=list)
    strengths: frozenset = frozenset()
    strength_source: str | None = None
    evidence: list[Evidence] = field(default_factory=list)

    @property
    def is_ingredient_level(self) -> bool:
        """True when the input names a substance rather than a specific product."""
        return self.concept.tty in rxnav.INGREDIENT_TTYS

    @property
    def is_biologic(self) -> bool:
        return bool(self.pb_rows)



def _rel(rule_id: str) -> tuple[str, str]:
    """(grade, rule_id), with the grade read from the catalogue, never restated."""
    return (RULE_CATALOGUE[rule_id].grade, rule_id)


def reference_key(row) -> tuple[str, str] | None:
    """A proper name alone can identify several unrelated 351(a) products."""
    if row["license_type"] == "351(a)":
        proper, brand = row["proper_name_key"], row["proprietary_name"]
    elif row["license_type"].startswith("351(k)"):
        proper, brand = row["ref_proper_name_key"], row["ref_proprietary_name"]
    else:
        return None
    brand = " ".join((brand or "").upper().split())
    return (proper, brand) if proper and brand else None


#: Grade and rule for a pair of Purple Book rows, or None when unrelated.
#:
#: Pure: it reads only the two rows. Both the pairwise adjudicator and the bulk
#: frontend export call it, so a rule added here cannot be missing from one of
#: them.
def biologic_relationship(ra, rb) -> tuple[str, str] | None:
    """(grade, rule_id) for two Purple Book products.

    ``A3`` an interchangeable 351(k) follow-on and its reference product.
    ``B4`` a biosimilar without an interchangeability finding, and its reference.
    ``B5`` two 351(k) follow-ons of one reference — FDA determines
           interchangeability only against the reference, never between two
           follow-ons, however interchangeable each is individually.
    ``B6`` the same proper name under separate BLAs, with no 351(k) link.
    """
    if "bla_no" in ra.keys() and "bla_no" in rb.keys() and ra["bla_no"] and ra["bla_no"] == rb["bla_no"]:
        return None
    ka, kb = reference_key(ra), reference_key(rb)
    if ka and ka == kb:
        if all(r["license_type"].startswith("351(k)") for r in (ra, rb)):
            return _rel("B5")
        for sub, ref in ((ra, rb), (rb, ra)):
            if ref["license_type"] != "351(a)" or not sub["license_type"].startswith("351(k)"):
                continue
            if sub["is_interchangeable"]:
                return _rel("A3")
            if sub["is_biosimilar"]:
                return _rel("B4")

    if (ra["license_type"] == rb["license_type"] == "351(a)" and
            ra["proper_name_key"] and ra["proper_name_key"] == rb["proper_name_key"]):
        return _rel("B6")

    return None


def _matches_pb_concept(side: Side, row) -> bool:
    """SPL-level links can reach several devices, concentrations and fills."""
    from dose_form import normalize_strength

    if row["marketing_status"] != "Rx" or len(side.concept.strengths) != 1:
        return False
    text = " ".join([side.concept.name or "", *side.concept.dose_forms]).upper()
    device = (row["presentation"] or "").upper()
    for pattern, choices in (
        (r"\b(?:AUTO[- ]?INJECTOR|PEN)\b", {"AUTOINJECTOR", "PEN"}),
        (r"\bSYRINGE\b", {"PRE-FILLED SYRINGE"}),
        (r"\bVIAL\b", {"SINGLE-DOSE VIAL", "MULTI-DOSE VIAL"}),
    ):
        if re.search(pattern, text) and device not in choices:
            return False

    def clean(value):
        return re.sub(r"\bUNT\b", "UNITS", value or "", flags=re.I)

    strength = clean(row["strength"])
    rx = normalize_strength(clean(side.concept.strengths[0])).components
    pb = normalize_strength(strength).components
    if len(rx) != 1 or len(pb) != 1:
        return False
    if rx[0].concentration:
        if rx[0].concentration != pb[0].concentration:
            return False
        volume = _fill_volume(side.concept.name)
        if volume is None:
            return True
        return volume > 0 and _stated_fills(strength) == {volume}
    return bool(rx[0].total and rx[0].total == pb[0].total and not pb[0].concentration)


class Adjudicator:
    """Resolves two RXCUIs against the FDA sources and grades the pair."""

    def __init__(self, db_path: Path | None = None, backend=None, offline: bool = False):
        self.db_path = Path(db_path or DB_PATH)
        if not self.db_path.exists():
            raise FileNotFoundError(
                f"{self.db_path} not found -- run `python substitutability.py build` first"
            )
        self.conn = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True)
        self.conn.row_factory = sqlite3.Row
        self.rx = backend or rxnav.get_backend(offline=offline)

    # -- resolution --------------------------------------------------------
    def resolve(self, rxcui: str) -> Side:
        rxcui = str(rxcui).strip()
        concept = self.rx.concept(rxcui)
        side = Side(rxcui=rxcui, concept=concept)

        for p in concept.provenance:
            side.evidence.append(Evidence(
                source=p["source"], file=p["endpoint"], record=p.get("record", rxcui),
                field=p["field"], value=str(p["value"])))

        if not concept.found:
            return side

        # RXCUI -> NDC.  Prefer the local mapping table; fall back to RxNorm's
        # own NDC list for concepts the openFDA directory does not carry.
        cuis = {rxcui, *concept.products}
        placeholders = ",".join("?" * len(cuis))
        rows = self.conn.execute(
            f"SELECT DISTINCT ndc9 FROM ndc_rxcui WHERE rxcui IN ({placeholders})",
            tuple(cuis),
        ).fetchall()
        ndc9 = {r["ndc9"] for r in rows}
        if ndc9:
            side.evidence.append(Evidence(
                source="openFDA NDC Directory", file="drug-ndc-0001-of-0001.json",
                record=f"rxcui={rxcui}", field="openfda.rxcui -> product_ndc",
                value=f"{len(ndc9)} NDC(s)",
                note="RXCUI->NDC edge used to reach the FDA application number"))
        else:
            ndc9 = set(concept.ndc9)
            if ndc9:
                side.evidence.append(Evidence(
                    source="RxNorm", file="rxcui/{}/ndcs".format(rxcui),
                    record=f"rxcui={rxcui}", field="ndcGroup.ndcList.ndc",
                    value=f"{len(ndc9)} NDC(s)",
                    note="openFDA had no edge for this RXCUI; used RxNorm's NDC list"))
        side.ndc9 = tuple(sorted(ndc9))

        # RxNorm's SCDC ("atorvastatin 40 MG") is the authoritative strength for
        # this concept. It must PIN the comparison: an SPL's openfda.rxcui block
        # can name several strengths, so unioning in NDC-derived strengths would
        # let 10 MG Orange Book rows satisfy a 40 MG query.
        side.strengths = frozenset().union(
            *(parse_strength(s) for s in concept.strengths)) if concept.strengths else frozenset()
        side.strength_source = "RxNorm SCDC" if side.strengths else None

        if side.ndc9:
            self._attach_products(side)
        return side

    def _attach_products(self, side: Side) -> None:
        ph = ",".join("?" * len(side.ndc9))
        ndc_rows = self.conn.execute(
            f"SELECT * FROM ndc_product WHERE ndc9 IN ({ph})", side.ndc9
        ).fetchall()

        appl_nos = {r["appl_no"] for r in ndc_rows if r["appl_no"]}
        if not appl_nos:
            return

        # Strength evidence from the NDC listing supplements RxNorm's SCDC text.
        ndc_strengths = set()
        for r in ndc_rows:
            for ing in json.loads(r["active_ingredients"] or "[]"):
                ndc_strengths |= parse_strength(ing.get("strength"))
        if ndc_strengths and not side.strengths:
            # Only when RxNorm gave us nothing to pin against.
            side.strengths = frozenset(ndc_strengths)
            side.strength_source = "openFDA active_ingredients"

        # Cite one concrete NDC record verbatim so a reviewer can look it up,
        # then state the full application set separately rather than pinning the
        # sampled row's marketing_category onto applications it does not cover.
        sample = next((r for r in ndc_rows if r["appl_no"]), next(iter(ndc_rows)))
        side.evidence.append(Evidence(
            source="openFDA NDC Directory", file="drug-ndc-0001-of-0001.json",
            record=sample["product_ndc"], field="application_number",
            value=str(sample["appl_no"]),
            note=f"marketing_category={sample['marketing_category']}"))
        if len(appl_nos) > 1:
            side.evidence.append(Evidence(
                source="openFDA NDC Directory", file="drug-ndc-0001-of-0001.json",
                record=f"rxcui={side.rxcui}", field="application_number (all NDCs)",
                value=", ".join(sorted(appl_nos)[:6]) + ("..." if len(appl_nos) > 6 else ""),
                note=f"{len(appl_nos)} applications reachable from this concept's "
                     f"{len(ndc_rows)} NDC listings"))

        ph = ",".join("?" * len(appl_nos))
        side.ob_rows = self.conn.execute(
            f"SELECT * FROM ob_product WHERE appl_no IN ({ph}) ORDER BY appl_no,product_no", tuple(appl_nos)
        ).fetchall()
        side.pb_rows = self.conn.execute(
            f"SELECT * FROM pb_product WHERE appl_no IN ({ph})", tuple(appl_nos)
        ).fetchall()

        # SPL annotations can link every presentation to the same product
        # code. One common mass never pins a whole combination.
        def compatible(row):
            if not side.concept.strengths or not row["ingredient"] or not row["strength"]:
                return False
            if (";" in row["ingredient"] or ";" in row["strength"]
                    or len(side.concept.strengths) > 1):
                return matches_combination(row["ingredient"], row["strength"], side.concept.strengths)
            return (matches_single_strength(row["strength"], side.concept.strengths[0])
                    and matches_fill_volume(side.concept.name, row["strength"]))

        side.ob_rows = [r for r in side.ob_rows if compatible(r)]

        # ... and to those whose dosage form RxNorm agrees with. An RXCUI's NDC
        # set can span several applications, and for lansoprazole 30 MG those
        # applications are a delayed-release capsule and an orally
        # disintegrating tablet -- both AB-rated, not interchangeable.
        if side.concept.dose_forms and side.ob_rows:
            side.ob_rows = [r for r in side.ob_rows
                            if dose_form_compatible(side.concept.dose_forms, r["dosage_form"])]

    # -- grading -----------------------------------------------------------
    def judge(self, rxcui_a: str, rxcui_b: str) -> Verdict:
        a, b = self.resolve(rxcui_a), self.resolve(rxcui_b)
        ev = a.evidence + b.evidence

        ingredient_level = [s.rxcui for s in (a, b) if s.is_ingredient_level]

        def verdict(rule, extra=(), caveats=(), confidence="high", details=None,
                    fmt=None):
            """Build a verdict from a rule id.

            Grade, wording and action all come from :data:`RULE_CATALOGUE`, so
            a caller names the rule and nothing else. ``fmt`` fills the
            placeholder of the four rules whose wording cites a code or an
            identifier.
            """
            entry = RULE_CATALOGUE[rule]
            supplied = set(fmt or {})
            if supplied != entry.placeholders:
                raise KeyError(
                    f"rule {rule} label needs {sorted(entry.placeholders)}, "
                    f"got {sorted(supplied)}")
            caveats = list(caveats)
            if ingredient_level and entry.grade in ("A", "B"):
                caveats.append(
                    f"RXCUI {', '.join(ingredient_level)} is ingredient-level, so this "
                    "verdict is not specific to a strength or dosage form; re-run with "
                    "SCD/SBD concepts before acting on it.")
            return Verdict(
                grade=entry.grade, rule_id=entry.rule_id,
                label=entry.label.format(**(fmt or {})), action=entry.action,
                confidence=confidence, rxcui_a=a.rxcui, rxcui_b=b.rxcui,
                name_a=a.concept.name, name_b=b.concept.name,
                evidence=ev + list(extra), caveats=caveats,
                details=details or {})

        for side in (a, b):
            if not side.concept.found:
                return verdict("U0", fmt={"rxcui": side.rxcui},
                               caveats=[f"{side.rxcui} did not resolve; cannot adjudicate."],
                               confidence="high")

        for side in (a, b):
            if side.is_ingredient_level:
                ev.append(Evidence(
                    source="RxNorm", file=f"/REST/rxcui/{side.rxcui}/properties.json",
                    record=side.rxcui, field="tty", value=str(side.concept.tty),
                    note="ingredient-level concept: covers every strength and dosage "
                         "form of this substance, not one dispensable product"))

        if a.rxcui == b.rxcui:
            return verdict("A0",
                           caveats=["The same RXCUI was entered twice. This result does not "
                                    "compare two distinct FDA products."])

        # Biologics are governed by the Purple Book, not the Orange Book.
        if a.is_biologic or b.is_biologic:
            v = self._judge_biologic(a, b, verdict)
            if v:
                return v

        v = self._judge_orange_book(a, b, verdict)
        if v:
            return v

        return self._judge_atc(a, b, verdict)

    # -- Orange Book branch ------------------------------------------------
    def _judge_orange_book(self, a: Side, b: Side, verdict):
        if not (a.ob_rows and b.ob_rows):
            return None

        volumes = {_fill_volume(s.concept.name) for s in (a, b)} - {None}
        if len(volumes) > 1:
            return None
        # A concept can span multiple TE subgroups. Keep a deterministic
        # example of each finding instead of promoting the most positive one.
        counts, pairs = Counter(), Counter()
        examples = {}
        for ra in a.ob_rows:
            for rb in b.ob_rows:
                if ra["appl_no"] == rb["appl_no"] and ra["product_no"] == rb["product_no"]:
                    continue
                if ra["ingredient_key"] != rb["ingredient_key"]:
                    continue
                # Keep full component order, dose denominator and release context.
                presentation = _ob_presentation(ra)
                if (ra["mkt_type"] != "RX" or rb["mkt_type"] != "RX"
                        or not presentation[3] or presentation != _ob_presentation(rb)):
                    continue
                finding = _orange_finding(ra, rb)
                key = (finding.rule, presentation)
                counts[finding.rule] += 1
                pairs[key] += 1
                if key in examples:
                    continue
                base_ev = [
                    self._ob_ev(ra, "Ingredient", ra["ingredient"]),
                    self._ob_ev(ra, "DF;Route", ra["df_route"]),
                    self._ob_ev(ra, "Strength", ra["strength"]),
                    self._ob_ev(ra, "TE_Code", ra["te_code"] or "(none)"),
                    self._ob_ev(ra, "RLD/RS", f"RLD={ra['rld']} RS={ra['rs']}"),
                    self._ob_ev(rb, "Ingredient", rb["ingredient"]),
                    self._ob_ev(rb, "DF;Route", rb["df_route"]),
                    self._ob_ev(rb, "Strength", rb["strength"]),
                    self._ob_ev(rb, "TE_Code", rb["te_code"] or "(none)"),
                    self._ob_ev(rb, "RLD/RS", f"RLD={rb['rld']} RS={rb['rs']}"),
                ]
                details = {
                    "a_appl_no": ra["appl_no"], "a_product_no": ra["product_no"],
                    "a_te_code": ra["te_code"], "a_trade_name": ra["trade_name"],
                    "b_appl_no": rb["appl_no"], "b_product_no": rb["product_no"],
                    "b_te_code": rb["te_code"], "b_trade_name": rb["trade_name"],
                    "ingredient": ra["ingredient"], "df_route": ra["df_route"],
                    "strength": orange_strength(ra["strength"]),
                }

                base_ev.append(Evidence(
                    "FDA Orange Book", "products.txt",
                    f"{ra['appl_no']}/{ra['product_no']} vs {rb['appl_no']}/{rb['product_no']}",
                    finding.field, finding.value, finding.note))
                examples[key] = (finding, details, base_ev)

        if not examples:
            return None
        # A fixed fill on one side cannot choose among several on the other.
        matched = {presentation for _, presentation in examples}
        unmatched = {}
        for side in (a, b):
            for row in side.ob_rows:
                presentation = _ob_presentation(row)
                if row["mkt_type"] == "RX" and presentation not in matched:
                    unmatched.setdefault((side.rxcui, presentation), row)
        if len(examples) > 1 or unmatched:
            findings, extra, notes = [], [], []
            for key, (finding, row, evidence) in examples.items():
                findings.append({"rule": finding.rule, "pairs": pairs[key], **row})
                extra.extend(evidence)
                notes.append(
                    f"{finding.rule} · {pairs[key]} candidate {'pair' if pairs[key] == 1 else 'pairs'}, including "
                    f"{row['a_appl_no']}/{row['a_product_no']} and "
                    f"{row['b_appl_no']}/{row['b_product_no']} · {row['strength']}")
            alternatives = []
            for (cui, _), row in unmatched.items():
                product = f"{row['appl_no']}/{row['product_no']}"
                alternatives.append({"rxcui": cui, "product": product, "strength": row["strength"],
                                     "ingredient": row["ingredient"], "df_route": row["df_route"]})
                notes.append(f"RXCUI {cui} also reaches {product} · {row['strength']} · {row['df_route']}")
                for field, key in (("Ingredient", "ingredient"), ("DF;Route", "df_route"), ("Strength", "strength")):
                    extra.append(self._ob_ev(row, field, row[key]))
            return verdict("U5", extra=extra, caveats=notes, details={
                "candidate_rules": dict(sorted(counts.items())), "product_findings": findings,
                "unmatched_presentations": alternatives,
            })
        finding, details, evidence = next(iter(examples.values()))
        if RULE_CATALOGUE[finding.rule].grade == "B":
            evidence += self._product_listings(details)
        caveats = ["At least one product lacks a usable TE rating."] if finding.rule == "B2" else []
        fmt = {"codes": list(finding.codes)} if finding.codes else None
        return verdict(finding.rule, extra=evidence, caveats=caveats, fmt=fmt, details=details)

    def _product_listings(self, details: dict) -> list[Evidence]:
        """Cite only the two selected products. These fields cannot explain the TE finding."""
        out = []
        for side in ("a", "b"):
            appl, number = details[side + "_appl_no"], details[side + "_product_no"]
            if not appl.startswith("NDA"):
                continue
            product = f"{appl}/{number}"
            for row in self.conn.execute(
                "SELECT exclusivity_code, exclusivity_date FROM ob_exclusivity "
                "WHERE appl_no=? AND product_no=? ORDER BY exclusivity_code, exclusivity_date",
                (appl, number)):
                out.append(Evidence(
                    "FDA Orange Book", "exclusivity.txt", product, "Exclusivity_Code/Date",
                    f"{row['exclusivity_code']} · {row['exclusivity_date']}",
                    "Listed exclusivity and date. Current legal effect was not assessed."))
            for row in self.conn.execute(
                "SELECT DISTINCT patent_no, expire_date FROM ob_patent "
                "WHERE appl_no=? AND product_no=? AND (delist_flag IS NULL OR delist_flag='') "
                "ORDER BY patent_no, expire_date", (appl, number)):
                out.append(Evidence(
                    "FDA Orange Book", "patent.txt", product, "Patent_No/Expire_Date",
                    f"{row['patent_no']} · {row['expire_date']}",
                    "Listed patent and expiry date. Current legal effect was not assessed."))
        return out

    @staticmethod
    def _ob_ev(row, fieldname, value) -> Evidence:
        return Evidence(
            source="FDA Orange Book", file="products.txt",
            record=f"{row['appl_no']}/{row['product_no']}",
            field=fieldname, value=str(value),
            note=f"{row['trade_name']} ({row['applicant']}), {row['mkt_type']}")

    # -- equivalence groups (used by the price layer) ----------------------
    def a_grade_group(self, rxcui: str) -> tuple[Side, list[sqlite3.Row]]:
        """Every currently-marketed product that is grade **A** against ``rxcui``.

        :meth:`judge` answers about a *pair*; costing a switch needs the whole
        interchangeable set. Membership is the same rule the pair grader uses:
        identical ingredient, dosage form, route and strength, with intersecting
        ``A*`` therapeutic-equivalence codes.

        Discontinued products are excluded -- they cannot be dispensed, so their
        price is not a real alternative.

        Returns the resolved query side and the member rows (the query's own
        products included).
        """
        side = self.resolve(rxcui)
        if not side.ob_rows:
            return side, []

        anchors = [r for r in side.ob_rows if r["mkt_type"] == "RX"]
        if len({_ob_presentation(r) for r in anchors}) != 1:
            return side, []
        # Only a code supported by every potential query product can anchor
        # a comparison without the user specifying an FDA product number.
        common = set.intersection(*(equivalent_codes(r["te_code"]) for r in anchors))
        if not common:
            return side, []
        qr = anchors[0]
        rows = self.conn.execute(
            "SELECT * FROM ob_product WHERE ingredient_key=? AND ingredient=? "
            "AND dosage_form=? AND route=? AND mkt_type='RX' "
            "ORDER BY appl_no,product_no",
            (qr["ingredient_key"], qr["ingredient"], qr["dosage_form"], qr["route"]),
        )
        strength = orange_strength(qr["strength"])
        return side, [r for r in rows if orange_strength(r["strength"]) == strength
                      and common & equivalent_codes(r["te_code"])]

    # -- Purple Book branch ------------------------------------------------
    def _judge_biologic(self, a: Side, b: Side, verdict):
        if not (a.pb_rows and b.pb_rows):
            other = b if a.is_biologic else a
            bio = a if a.is_biologic else b
            row = bio.pb_rows[0]
            license_ev = Evidence("FDA Purple Book", "purplebook.csv", row["bla_no"],
                                  "License Type", row["license_type"])
            if not other.ob_rows:
                if not other.concept.atc:
                    return verdict("U2", fmt={"rxcui": other.rxcui}, extra=[license_ev],
                                   caveats=[f"No verified source mapping for RXCUI {other.rxcui}."])
                # An ATC code can describe a biologic too. A missing BLA link
                # cannot establish the other concept's FDA approval pathway.
                return verdict(
                    "U4", extra=[license_ev, self._atc_evidence(other, other.concept.atc)],
                    caveats=[f"RXCUI {other.rxcui} has an ATC mapping but no matched FDA "
                             "product. Its regulatory pathway is unknown."])
            ob = other.ob_rows[0]
            return verdict(
                "D2", extra=[license_ev, self._ob_ev(ob, "Appl_No", ob["appl_no"])],
                caveats=["The Orange Book product and the Purple Book license follow "
                         "different FDA pathways."])

        best = gap = None
        for ra in a.pb_rows:
            for rb in b.pb_rows:
                if ra["appl_no"] == rb["appl_no"]:
                    continue
                cand = self._pb_pair(ra, rb)
                if cand and cand[1] in {"A3", "B4"}:
                    fields = ("strength", "dosage_form", "route", "presentation")
                    if (not all((ra[k] or "").strip() and ra[k] == rb[k] for k in fields)
                            or not _matches_pb_concept(a, ra) or not _matches_pb_concept(b, rb)):
                        gap = gap or cand
                        continue
                if cand and (best is None or cand[0] < best[0]):
                    best = cand
        if best is None and gap:
            _, license_rule, _, evidence, _, _, details = gap
            return verdict("U3", extra=evidence, details={**details, "license_rule": license_rule},
                           caveats=[f"{license_rule} applies to the named reference at license level only."])
        if best is None:
            return None
        _, rule, fmt, evidence, caveats, confidence, details = best
        if rule in {"A3", "B4"}:
            details["license_rule"] = rule
            caveats = ["The license finding refers to the named reference product. Check the exact "
                       "presentation and device with a pharmacist or prescriber."]
        return verdict(rule, extra=evidence, caveats=caveats, fmt=fmt,
                       confidence=confidence, details=details)

    # ------------------------------------------------------------------
    # The biologic decision, separated from the evidence it cites.
    #
    # `export_biologics.py` needs the same answer in bulk and cannot afford to
    # go through `judge()`, which resolves RXCUIs against RxNav. It used to
    # reimplement the rules instead, and dropped B5 on the way -- so the export
    # labelled eight Humira follow-ons "interchangeable" with nothing saying
    # they are not interchangeable with *each other*. One function, two callers.
    # `tests/test_biologic_relationship.py` pins them together.
    # ------------------------------------------------------------------
    def _pb_pair(self, ra, rb):
        def ev(row, fieldname, value, note=""):
            return Evidence(
                "FDA Purple Book", "purplebook.csv",
                f"BLA{row['bla_no']}/{row['product_no']}", fieldname, str(value),
                note or f"{row['proprietary_name']} ({row['applicant']})")

        base = [
            ev(ra, "Proper Name", ra["proper_name"]),
            ev(ra, "License Type", ra["license_type"]),
            ev(rb, "Proper Name", rb["proper_name"]),
            ev(rb, "License Type", rb["license_type"]),
        ]
        for row in (ra, rb):
            base.append(ev(row, "Proprietary Name", row["proprietary_name"]))
            for key, fieldname in (("strength", "Strength"), ("dosage_form", "Dosage Form"),
                                   ("route", "Route"), ("presentation", "Presentation"),
                                   ("marketing_status", "Marketing Status")):
                base.append(ev(row, fieldname, row[key] or "(not stated)"))
            if row["ref_proprietary_name"]:
                base.append(ev(row, "Ref. Product Proprietary Name", row["ref_proprietary_name"]))
        details = {
            "a_product_no": ra["product_no"], "b_product_no": rb["product_no"],
            "a_bla": ra["bla_no"], "a_license_type": ra["license_type"],
            "a_ref_product": ra["ref_proprietary_name"],
            "b_bla": rb["bla_no"], "b_license_type": rb["license_type"],
            "b_ref_product": rb["ref_proprietary_name"],
        }

        decision = biologic_relationship(ra, rb)
        if decision is None:
            return None
        _, rule_id = decision

        # Is one the 351(k) follow-on of the other?
        for sub, ref, tag in ((ra, rb, "a"), (rb, ra, "b")):
            if rule_id == "A3" and sub["is_interchangeable"] and sub["ref_proper_name_key"] == ref["proper_name_key"]:
                    return (0, "A3", None,
                            base + [ev(sub, "Ref. Product Proper Name", sub["ref_proper_name"]),
                                    ev(sub, "Inter. Approval Date",
                                       sub["inter_approval_date"] or "(not stated)",
                                       "FDA interchangeability determination date")],
                            ["Interchangeable status permits pharmacy-level substitution, "
                             "but state biologic substitution statutes still govern."],
                            "high", details)
            if rule_id == "B4" and sub["is_biosimilar"] and sub["ref_proper_name_key"] == ref["proper_name_key"]:
                    return (1, "B4", None,
                            base + [ev(sub, "Ref. Product Proper Name", sub["ref_proper_name"]),
                                    ev(sub, "License Type", sub["license_type"],
                                       "biosimilar without an interchangeability "
                                       "determination: substitution requires the prescriber")],
                            [], "high", details)

        # Two 351(k) products sharing one reference product.
        if rule_id == "B5":
            return (2, "B5", None,
                    base + [Evidence(
                        "FDA Purple Book", "purplebook.csv",
                        f"BLA{ra['bla_no']} vs BLA{rb['bla_no']}",
                        "Ref. Product Proper Name", ra["ref_proper_name"],
                        "interchangeability is determined only against the reference "
                        "product, never between two follow-on biologics")],
                    ["Even where both products are individually interchangeable with the "
                     "reference, FDA has made no determination between them."],
                    "high", details)

        if rule_id == "B6":
            return (3, "B6", None,
                    base, ["Distinct originator licences of the same proper name are not "
                           "automatically substitutable."], "medium", details)
        return None

    # -- ATC branch --------------------------------------------------------
    def _ingredient_evidence(self, side: Side) -> Evidence:
        source = ("RXNREL.RRF" if isinstance(self.rx, rxnav.RxNormRRF)
                  else f"/REST/rxcui/{side.rxcui}/related.json?tty=IN+PIN+MIN+SCD+SBD+SCDC+DF")
        return Evidence(
            "RxNorm", source, side.rxcui, "Ingredient identifiers",
            f"IN={sorted(side.concept.ingredients)} PIN={sorted(side.concept.precise_ingredients)}")

    def _atc_evidence(self, side: Side, codes) -> Evidence:
        mapping = next((p for p in side.concept.provenance if "ATC" in p["source"]), {})
        record = mapping.get("record", side.rxcui)
        source = mapping.get("endpoint") or (
            "RXNCONSO.RRF" if isinstance(self.rx, rxnav.RxNormRRF)
            else f"/REST/rxcui/{record}/allProperties.json?prop=codes")
        levels = {"5" if len(code) == 7 else "4" for code in codes}
        field = "ATC levels 4 and 5" if len(levels) > 1 else "ATC level " + next(iter(levels))
        return Evidence(
            source="WHO ATC (via RxNorm)", file=source,
            record=record, field=field,
            value=", ".join(sorted(codes)),
            note=f"RXCUI {side.rxcui} ({side.concept.name or 'unnamed concept'})")

    def _judge_atc(self, a: Side, b: Side, verdict):
        atc_a, atc_b = set(a.concept.atc), set(b.concept.atc)

        # RxNorm models a salt at two levels: IN is the base moiety
        # ("metoprolol") and PIN is the actual salt ("metoprolol tartrate").
        # Metoprolol tartrate and metoprolol succinate share an IN but are
        # different products with different release profiles, so the
        # "different active ingredient" test has to run at PIN level.
        pin_a, pin_b = set(a.concept.precise_ingredients), set(b.concept.precise_ingredients)
        bases_a, bases_b = set(a.concept.ingredients), set(b.concept.ingredients)
        same_base = bool(bases_a and bases_a == bases_b)
        distinct_salt = (same_base and len(bases_a) == len(pin_a) == len(pin_b) == 1
                         and pin_a != pin_b and not (a.is_biologic or b.is_biologic))
        same_ingredient = same_base and pin_a == pin_b

        if atc_a and atc_b:
            shared5 = {code for code in atc_a & atc_b if len(code) == 7}
            evidence = [self._atc_evidence(a, atc_a), self._atc_evidence(b, atc_b),
                        self._ingredient_evidence(a), self._ingredient_evidence(b)]
            if shared5 and same_ingredient:
                return verdict(
                    "B7", extra=evidence,
                    caveats=["No therapeutic-equivalence rating was found for this pair. "
                             "The products may differ in dosage form, strength or route."],
                    confidence="medium")
            if shared5 and distinct_salt:
                return verdict(
                    "C1", extra=evidence,
                    caveats=["Review the precise ingredients, dose and release profile "
                             "with the prescriber."])
            # A substance can have more than one code. Product classifications
            # alone cannot establish distinct ingredients or a salt relationship.
            if (shared5 or not bases_a or not bases_b or bases_a & bases_b or pin_a & pin_b):
                return verdict(
                    "U4", extra=evidence,
                    caveats=["The ATC codes and available ingredient identifiers do not "
                             "establish a specific relationship between these formulations."])

            shared4 = set(a.concept.atc4()) & set(b.concept.atc4())
            if shared4:
                return verdict(
                    "C2",
                    extra=evidence + [Evidence(
                        "WHO ATC", "ATC index", ", ".join(sorted(shared4)),
                        "level-4 subgroup", ", ".join(sorted(shared4)),
                        "classification only")],
                    caveats=["This classification alone does not support substitution."])

            return verdict(
                "D1", extra=evidence,
                caveats=["The recorded ingredients and ATC subgroups are distinct."])

        why = []
        if not atc_a:
            why.append(f"no ATC code for RXCUI {a.rxcui}")
        if not atc_b:
            why.append(f"no ATC code for RXCUI {b.rxcui}")
        if not a.ob_rows and not a.pb_rows:
            why.append(f"RXCUI {a.rxcui} maps to no Orange/Purple Book product")
        if not b.ob_rows and not b.pb_rows:
            why.append(f"RXCUI {b.rxcui} maps to no Orange/Purple Book product")
        # A gap is not a finding. Report the more completely missing side
        # first: a concept none of these sources describes is outside what this
        # module covers, while an FDA record can still lack a usable ATC
        # mapping in RxNorm. `confidence` no longer carries this
        # distinction -- the grade does, so an aggregate keyed on the letter
        # cannot count "we could not tell" as "confirmed unrelated".
        for side, codes in ((a, atc_a), (b, atc_b)):
            if not codes and not side.ob_rows and not side.pb_rows:
                return verdict("U2", fmt={"rxcui": side.rxcui}, caveats=why)
        missing = a if not atc_a else b
        return verdict("U1", fmt={"rxcui": missing.rxcui}, caveats=why)


_CACHED: dict[tuple, Adjudicator] = {}


def catalogue_payload(rule_ids) -> dict:
    """The catalogue entries an export ships, keyed by rule id.

    Carries `grade`, `action` and `meaning` -- everything a reader-facing
    surface needs in order to explain a rule -- but not `label`, which is
    written per verdict and cites the codes that verdict was drawn from. An
    export ships only the rules it can emit, and a consumer that restates any
    of this has made a second source of truth for it.
    """
    return {
        rule_id: {
            "grade": RULE_CATALOGUE[rule_id].grade,
            "action": RULE_CATALOGUE[rule_id].action,
            "meaning": RULE_CATALOGUE[rule_id].meaning,
        }
        for rule_id in rule_ids
    }


def get_adjudicator(db_path=None, offline: bool = False) -> Adjudicator:
    """Return a process-wide :class:`Adjudicator`, one per (db_path, offline).

    Reusing it matters: it keeps the sqlite handle and the RxNav HTTP cache
    warm, which is the difference between a batch of verdicts taking seconds
    and taking minutes.
    """
    key = (str(db_path) if db_path else None, offline)
    if key not in _CACHED:
        _CACHED[key] = Adjudicator(db_path=db_path, offline=offline)
    return _CACHED[key]
