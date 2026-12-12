"""Link NADAC packages to marketed Orange Book products.

The same evidence is used by the static export and the RxNorm CLI. Missing
quotes are preferable to crossing products, release forms or denominators.
"""
from __future__ import annotations

import json
import re
from collections import defaultdict
from functools import lru_cache

from dose_form import Equivalence, compare_dose_forms, normalize_dose_form
from .nadac import BRAND_CLASSES, PACKAGE_JOIN, mg_per_pricing_unit


@lru_cache(maxsize=1024)
def _form_matches(form, ndc_form, route):
    if not form or not ndc_form or not route:
        return False
    if form == ndc_form:
        return True
    a = normalize_dose_form(f"{form};{route}")
    b = normalize_dose_form(f"{ndc_form};{route}")
    return compare_dose_forms(a, b).verdict == Equivalence.EQUIVALENT


def _dose(text, unit):
    """Only explicit amounts per item, or an identical volume/mass basis."""
    text = (text or "").upper().split("**")[0].strip()
    text = re.sub(r"^EQ\s+|\s+BASE$", "", text)
    if unit == "EA" and "/" in text and not re.search(r"/\s*1$", text):
        return None
    value = mg_per_pricing_unit(text, unit)
    if not value or value <= 0:
        return None
    # Preserve the stated denominator for liquids, including the pack size.
    denominator = text.partition("/")[2].replace(" ", "")
    if unit != "EA":
        denominator = re.sub(r"^1(?=[A-Z])", "", denominator)
    return round(value, 9), denominator if unit != "EA" else ""


def _matches(product, quote):
    if (not product["trade_name"]
            or (quote["brand_name"] or "").strip().upper() != product["trade_name"].upper()
            or (quote["route"] or "").upper() != product["route"]
            or not _form_matches(product["dosage_form"], (quote["dosage_form"] or "").upper(),
                                 product["route"])):
        return False
    ingredients = json.loads(quote["active_ingredients"] or "[]")
    # A bag of numbers cannot establish a component-to-strength assignment.
    if len(ingredients) != 1 or ";" in product["ingredient"]:
        return False
    active = (ingredients[0].get("name") or "").upper().strip()
    # openFDA can explicitly name the hydration state of an ingredient
    # listed under the same application. Retain salt and ester distinctions.
    if not active or not re.fullmatch(
        re.escape(product["ingredient"]) + r"(?: (?:ANHYDROUS|(?:MONO|DI|TRI|HEMI|SESQUI)?HYDRATE))?",
        active,
    ):
        return False
    unit = quote["pricing_unit"]
    want = _dose(product["strength"], unit)
    return want is not None and want == _dose(ingredients[0].get("strength"), unit)


def product_quotes(conn, application=None):
    """Return auditable quotes keyed by (application, product), cheapest first."""
    params = (application,) if application else ()
    products = defaultdict(list)
    for row in conn.execute(
        "SELECT * FROM ob_product WHERE mkt_type='RX'" +
        (" AND appl_no=?" if application else ""), params
    ):
        products[row["appl_no"]].append(row)
    quotes = defaultdict(list)
    for quote in conn.execute(
        "SELECT p.appl_no,p.brand_name,p.route,p.dosage_form,p.active_ingredients,n.* "
        "FROM ndc_product p JOIN nadac_acquisition_cost n ON n.ndc9=p.ndc9 " + PACKAGE_JOIN +
        "WHERE n.acquisition_cost>0 AND n.ndc11 IS NOT NULL AND n.effective_date IS NOT NULL " +
        ("AND p.appl_no=? " if application else "") +
        "ORDER BY n.acquisition_cost,n.ndc11", params
    ):
        if quote["classification"] not in (*BRAND_CLASSES, "G"):
            continue
        candidates = [p for p in products.get(quote["appl_no"], ()) if _matches(p, quote)]
        if len(candidates) == 1:
            product = candidates[0]
            quotes[(product["appl_no"], product["product_no"])].append(quote)

    return {key: rows for key, rows in quotes.items()
            if len({(q["pricing_unit"], q["classification"]) for q in rows}) == 1}
