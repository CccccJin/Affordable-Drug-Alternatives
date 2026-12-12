/** RDKit may interpret everything after whitespace as a molecule title. */
export function smilesProblem(input: string): string | null {
  return /\s/.test(input.trim())
    ? 'Enter one plain SMILES string without spaces or trailing annotations.'
    : null;
}
