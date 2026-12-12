"""Exact mass factors for matching FDA, RxNorm and openFDA strengths."""
from fractions import Fraction

MG_PER_UNIT = {
    "MG": 1, "G": 1000, "GM": 1000, "KG": 1_000_000,
    "MCG": Fraction(1, 1000), "UG": Fraction(1, 1000), "NG": Fraction(1, 1_000_000),
}
