"""Tests for the static demo fingerprint export.

The frontend computes the *query* fingerprint with RDKit's WASM build and
compares it against a *corpus* fingerprinted here by RDKit's Python build. That
split is only legal because both emit the same bytes for the same molecule, so
the equality is pinned below against vectors captured from JS rather than
assumed.

Regenerate the JS side with::

    node -e "require('@rdkit/rdkit')().then(R => {
      const m = R.get_mol('CCO');
      console.log(Buffer.from(
        m.get_morgan_fp_as_uint8array('{\\"radius\\":2,\\"nBits\\":1024}')
      ).toString('hex'));
    })"
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from export_demo_fingerprints import (  # noqa: E402
    COMPOUNDS, EMPTY_ROW, FP_BYTES, METADATA, N_BITS, OUT, RADIUS, build,
    fingerprint,
)

# Captured from @rdkit/rdkit 2025.3.4 in Node:
#   mol.get_morgan_fp_as_uint8array('{"radius":2,"nBits":1024}')
# If RDKit changes this layout the frontend silently starts scoring garbage,
# which is exactly the failure this file exists to catch.
JS_VECTORS = {
    'CCO': (
        "0000000002000000000001000000000000000000000000000000004000000000"
        "0000000040000000000000000000000004000000000000000000000000000000"
        "0000000000000000000000000000000000000000000000000000000000000000"
        "0000000080000000000000000000000000000000000000000000000000000000"
    ),
    'CC(=O)Oc1ccccc1C(=O)O': (
        "0008800002000000010000000000000000000000008000000000000000000000"
        "0000000000000000000000001000000024000000800000100001000000000000"
        "0000000000000000000001000000000000040000000080000200400000800000"
        "0000000080000000000002000000002000200000000004008000000000000002"
    ),
    'COc1cc2nc(N3CCN(C(=O)c4ccco4)CC3)nc(N)c2cc1OC': (
        "0000000002040000010204000000000000000800000000000000122000210002"
        "000000000000000000a00000100000040000a00000000a000001200411001000"
        "0100000000002000000000000020010010040100000080000000400400000000"
        "0010080080000080000202000008002840000040804004000000000200000000"
    ),
}


@pytest.mark.parametrize("smiles,expected_hex", sorted(JS_VECTORS.items()))
def test_python_bytes_match_the_wasm_build(smiles, expected_hex):
    """Python and JS RDKit must produce byte-identical fingerprints."""
    assert fingerprint(smiles).hex() == expected_hex


def test_unparseable_smiles_yields_an_empty_row():
    """A rejected structure still occupies a row, or every later index shifts."""
    assert fingerprint("not a molecule") == EMPTY_ROW
    assert len(fingerprint("not a molecule")) == FP_BYTES


def test_build_keeps_one_row_per_compound():
    # Short wire keys, as `select_demo_compounds.py` writes them.
    compounds = [
        {"id": "CHEMBL1", "s": "CCO"},
        {"id": "CHEMBL2", "s": "%%%bad%%%"},
        {"id": "CHEMBL3", "s": "CC(=O)Oc1ccccc1C(=O)O"},
    ]
    blob, rejected = build(compounds)

    assert len(blob) == len(compounds) * FP_BYTES
    assert rejected == ["CHEMBL2"]
    assert blob[FP_BYTES:2 * FP_BYTES] == EMPTY_ROW
    assert blob[:FP_BYTES].hex() == JS_VECTORS["CCO"]


needs_export = pytest.mark.skipif(
    not OUT.exists(), reason="run `python export_demo_fingerprints.py`")


@needs_export
def test_exported_blob_is_aligned_with_compounds_json():
    """Row i of the blob must be compound i -- the frontend indexes on it."""
    compounds = json.loads(COMPOUNDS.read_text(encoding="utf-8"))
    blob = OUT.read_bytes()

    assert len(blob) == len(compounds) * FP_BYTES

    # Spot-check both ends and the middle rather than every row: a desync from
    # a partial regeneration shows up at the tail, a reordering at the middle.
    for i in (0, len(compounds) // 2, len(compounds) - 1):
        row = blob[i * FP_BYTES:(i + 1) * FP_BYTES]
        assert row == fingerprint(compounds[i]["s"]), \
            f"row {i} does not match {compounds[i]['id']}"


@needs_export
def test_metadata_describes_the_geometry_the_frontend_reads():
    meta = json.loads(METADATA.read_text(encoding="utf-8"))["fingerprints"]
    compounds = json.loads(COMPOUNDS.read_text(encoding="utf-8"))

    assert meta["n_bits"] == N_BITS
    assert meta["radius"] == RADIUS
    assert meta["bytes_per_record"] == FP_BYTES
    assert meta["records"] == len(compounds)
    assert meta["file"] == OUT.name


@needs_export
def test_export_and_python_fingerprinting_agree_for_the_same_input():
    """Check the packed bytes for one shared SMILES and Morgan geometry."""
    from chem import smiles_to_fingerprint
    from rdkit.DataStructs import BitVectToBinaryText

    smiles = "COc1cc2nc(N3CCN(C(=O)c4ccco4)CC3)nc(N)c2cc1OC"
    assert BitVectToBinaryText(smiles_to_fingerprint(smiles)) == fingerprint(smiles)

def test_each_row_aligned_export_records_the_exact_input_order_and_output_bytes(tmp_path, monkeypatch):
    import hashlib
    import export_demo_fingerprints as fingerprints
    import select_demo_compounds as selection

    metadata = tmp_path / "metadata.json"
    compounds = tmp_path / "compounds.json"
    output = tmp_path / "fingerprints.bin"
    monkeypatch.setattr(selection, "DATA", tmp_path)
    monkeypatch.setattr(fingerprints, "METADATA", metadata)
    monkeypatch.setattr(fingerprints, "COMPOUNDS", compounds)
    monkeypatch.setattr(fingerprints, "OUT", output)
    metadata.write_text("{}")
    rows = [{"chembl_id": "CHEMBL1", "pref_name": "A", "smiles": "CCO", "heavy_atoms": 3},
            {"chembl_id": "CHEMBL2", "pref_name": "B", "smiles": "CC", "heavy_atoms": 2}]
    selection.write(rows)
    fingerprints.main()
    before = json.loads(metadata.read_text())
    digest = hashlib.sha256(compounds.read_bytes()).hexdigest()
    for name in ("descriptors", "fingerprints"):
        member = before[name]
        assert member["compounds_sha256"] == digest
        assert member["sha256"] == hashlib.sha256((tmp_path / member["file"]).read_bytes()).hexdigest()
    selection.write(list(reversed(rows)))
    mixed = json.loads(metadata.read_text())
    assert mixed["descriptors"]["compounds_sha256"] != digest
    assert mixed.get("fingerprints", {}).get("compounds_sha256") != mixed["descriptors"]["compounds_sha256"]
    fingerprints.main()
    rebuilt = json.loads(metadata.read_text())
    assert rebuilt["fingerprints"]["compounds_sha256"] == rebuilt["descriptors"]["compounds_sha256"]
    assert rebuilt["fingerprints"]["sha256"] != before["fingerprints"]["sha256"]

@needs_export
def test_public_descriptors_fingerprints_and_aliases_match_the_same_ordered_file():
    import hashlib

    root = COMPOUNDS.parent
    digest = hashlib.sha256(COMPOUNDS.read_bytes()).hexdigest()
    release = json.loads(METADATA.read_text())
    assert json.loads((root / "synonyms.json").read_text())["compounds_sha256"] == digest
    for name, filename in [("descriptors", "descriptors.json"), ("fingerprints", "fingerprints.bin")]:
        member = release[name]
        assert member["file"] == filename
        assert member["records"] == release["records"]
        assert member["compounds_sha256"] == digest, f"Regenerate {filename} for this compound order"
        assert member["sha256"] == hashlib.sha256((root / filename).read_bytes()).hexdigest()
