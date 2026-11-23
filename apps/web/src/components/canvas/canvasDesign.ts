// oxlint-disable t3code/no-untranslated-copy, t3code/no-em-dash-copy -- sample design values are data, not UI copy.
import { msg } from "gt-react";

/**
 * Sample design shown by the Canvas preview. It stands in for a design read from the workspace
 * until the EDA toolchain lands, so every number here is illustrative, not measured.
 */
export const CANVAS_SAMPLE_DESIGN = {
  name: "buck-5v-1v8",
  summary: "VIN 5V · VOUT 1.8V · 500 kHz",
  turns: [
    { id: 1, state: "done" },
    { id: 2, state: "done" },
    { id: 3, state: "done" },
    { id: 4, state: "done" },
    { id: 5, state: "done" },
    { id: 6, state: "warning" },
    { id: 7, state: "current" },
    { id: 8, state: "empty" },
  ] as const,
  health: {
    erc: { errors: 0, warnings: 1 },
    drc: "clean",
    run: 12,
    runSeconds: 41,
    margins: "64°",
  },
  specs: [
    { label: "Ripple", value: "18.2 mV", limit: "≤ 30 mV", delta: "−5.9 mV" },
    { label: "Efficiency @ 1 A", value: "91.2 %", limit: "≥ 90 %", delta: "+1.8 pt" },
    { label: "Margin", value: "11.8 mV", limit: "to 30 mV", delta: "" },
  ],
  checks: [
    {
      group: msg("Electrical rules"),
      detail: msg("0 errors · 1 warning"),
      tone: "warn",
      items: [
        {
          id: "ERC-0412",
          severity: "warning",
          title: msg("EN pin has no explicit pull-down; rely on internal 1.2 MΩ."),
          meta: "ERC-0412 · U1.3 · net EN",
          actions: [msg("Fix"), msg("Explain")],
        },
      ],
    },
    {
      group: msg("Design rules"),
      detail: msg("clean · 0.8 mm / 0.2 mm"),
      tone: "ok",
      items: [
        {
          id: "DRC",
          severity: "pass",
          title: msg("No clearance, width or via violations."),
          meta: "DRC · 214 items checked",
          actions: [],
        },
      ],
    },
    {
      group: msg("Specification"),
      detail: msg("2 / 2 met"),
      tone: "ok",
      items: [
        {
          id: "SPEC-RIPPLE",
          severity: "pass",
          title: msg("Output ripple 18.2 mV ≤ 30 mV"),
          meta: "run #12 · VOUT · 20 µs window",
          actions: [],
        },
        {
          id: "SPEC-EFF",
          severity: "pass",
          title: msg("Efficiency 91.2% ≥ 90% @ 1 A"),
          meta: "run #12 · Pin/Pout",
          actions: [],
        },
      ],
    },
    {
      group: msg("Not yet checked"),
      detail: msg("3"),
      tone: "muted",
      items: [
        {
          id: "TODO-TRANSIENT",
          severity: "todo",
          title: msg("Transient response at 1 A/µs"),
          meta: "no run for this revision",
          actions: [msg("Run")],
        },
        {
          id: "TODO-THERMAL",
          severity: "todo",
          title: msg("Thermal rise at 2 A"),
          meta: "no run for this revision",
          actions: [msg("Run")],
        },
        {
          id: "TODO-INRUSH",
          severity: "todo",
          title: msg("Startup inrush, 0 → 2 A"),
          meta: "no run for this revision",
          actions: [msg("Run")],
        },
      ],
    },
  ],
  bom: {
    lines: [
      {
        ref: "U1",
        value: "TPS62130",
        part: "TI buck converter, 3–17 V, 3 A",
        footprint: "VQFN-16",
        stock: "4 218",
        price: "$0.94",
      },
      {
        ref: "L1",
        value: "2.2 µH",
        part: "XAL4020-222, shielded",
        footprint: "4×4 mm",
        stock: "11 004",
        price: "$0.38",
      },
      {
        ref: "C1",
        value: "10 µF",
        part: "GRM21BR61A106K, X5R 10 V",
        footprint: "0805",
        stock: "92 500",
        price: "$0.04",
      },
      {
        ref: "C2",
        value: "22 µF",
        part: "GRM21BR60J226M, X5R 6.3 V",
        footprint: "0805",
        stock: "41 300",
        price: "$0.07",
      },
      {
        ref: "R1",
        value: "470 kΩ",
        part: "RC0805FR-07470KL, 1%",
        footprint: "0805",
        stock: "220 000",
        price: "$0.01",
      },
      {
        ref: "R2",
        value: "88.7 kΩ",
        part: "RC0805FR-0788K7L, 1%",
        footprint: "0805",
        stock: "610",
        price: "$0.01",
        low: true,
      },
      {
        ref: "R3",
        value: "100 kΩ",
        part: "RC0805FR-07100KL, 1%",
        footprint: "0805",
        stock: "180 000",
        price: "$0.01",
      },
      {
        ref: "J1",
        value: "—",
        part: "USB-C 16P sink, 5 A",
        footprint: "SMD",
        stock: "8 640",
        price: "$0.21",
      },
    ],
    total: "$1.67",
  },
} as const;
