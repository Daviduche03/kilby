const MANUFACTURER_PART_NUMBER_KEYS = [
  "MPN",
  "Manufacturer Part Number",
  "Manufacturer_Part_Number",
  "ManufacturerPartNumber",
  "Part Number",
];

export function manufacturerPartNumber(
  properties: Readonly<Record<string, string>>,
): string | undefined {
  for (const key of MANUFACTURER_PART_NUMBER_KEYS) {
    const value = properties[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** KiCad writes an empty property for "no value", so trim and drop blanks. */
export function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
