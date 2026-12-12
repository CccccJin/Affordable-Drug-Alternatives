"""Recompute each ChEMBL row from the published SMILES. No downloads or writes to the release.

Use the recorded RDKit version for byte-level comparisons. Pass --source chembl_export.csv
to also reproduce the entire name index from the local ChEMBL 35 CSV.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from rdkit import Chem, RDLogger, __version__
from rdkit.Chem import rdFingerprintGenerator
from rdkit.DataStructs import BitVectToBinaryText

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "Changjin"))
from select_demo_compounds import DATA, DESCRIPTOR_KEYS, WIRE, descriptors, write_synonyms


def check(source: Path | None = None) -> None:
    RDLogger.DisableLog("rdApp.*")
    release = json.loads((DATA / "metadata.json").read_bytes())
    core = (DATA / "compounds.json").read_bytes()
    records = json.loads(core)
    digest = hashlib.sha256(core).hexdigest()
    for name in ("descriptors", "fingerprints"):
        part = release[name]
        if part["records"] != len(records) or part["compounds_sha256"] != digest:
            raise ValueError(f"{name} was generated for a different compound list")
        if part["sha256"] != hashlib.sha256((DATA / part["file"]).read_bytes()).hexdigest():
            raise ValueError(f"{name} differs from its recorded digest")
    properties = json.loads((DATA / "descriptors.json").read_bytes())
    if properties["fields"] != [WIRE[k] for k in DESCRIPTOR_KEYS]:
        raise ValueError("Descriptor column order differs from the exporter")
    bits = (DATA / "fingerprints.bin").read_bytes()
    if len(bits) != len(records) * 128 or len(records) != release["records"]:
        raise ValueError("Unexpected number of compounds or fingerprint bytes")
    gen = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=1024)
    for i, (record, row) in enumerate(zip(records, properties["rows"], strict=True)):
        mol = Chem.MolFromSmiles(record["s"])
        if mol is None:
            raise ValueError(f"RDKit {__version__} could not parse {record['id']}")
        fp = BitVectToBinaryText(gen.GetFingerprint(mol))
        if bits[i * 128:(i + 1) * 128] != fp:
            raise ValueError(f"Fingerprint mismatch for {record['id']} at row {i}")
        expected = descriptors(mol)
        for key, value in zip(DESCRIPTOR_KEYS, row, strict=True):
            if value != expected.get(key):
                raise ValueError(f"{record['id']} row {i} {key} has {value}, expected {expected.get(key)}")
    print(f"RDKit {__version__} reproduced {len(records):,} fingerprints and descriptor rows")
    if source is not None:
        with TemporaryDirectory() as folder:
            shutil.copyfile(DATA / "compounds.json", Path(folder) / "compounds.json")
            aliases = write_synonyms(source, Path(folder))
            if aliases.read_bytes() != (DATA / "synonyms.json").read_bytes():
                raise ValueError("Rebuilt name index differs from the published aliases")
            print("ChEMBL alias index reproduced byte for byte")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="Local ChEMBL 35 CSV")
    check(parser.parse_args().source)
