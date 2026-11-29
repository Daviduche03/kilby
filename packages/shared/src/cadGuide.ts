/**
 * Model-facing reference for writing a Kilby CAD model. Served by the `cad_guide` MCP tool and
 * pointed to by the always-on CAD instructions, so a fresh thread can design a part without any
 * project scaffolding. Fenced blocks use tildes to keep this a plain template string.
 */
const CAD_GUIDE = `# Kilby CAD guide

A CAD model is a TypeScript module. Kilby evaluates the source text, so the file must be
self-contained: **no imports at all**. It receives the geometry kernel as an argument.

## Where models live

Put models in \`.kilby/cad/\` at the workspace root, one file per part, named for the part:
\`.kilby/cad/board-case.ts\`, \`.kilby/cad/bracket.ts\`. Never create a package.json, tsconfig, or
lockfile, and never install a CAD library; Kilby already has the kernel.

## The contract

~~~ts
export const defaults = { boardWidth: 60, wall: 2 };

export const main = ({ replicad, params }) => {
  const body = replicad.makeBaseBox(params.boardWidth, 40, 20);
  return body;
};
~~~

- \`defaults\` lists every parameter and the value used when one is not supplied. Only numbers,
  booleans, and strings. Parameters are the part's interface: the user can change them without
  editing geometry, and a wrong name is rejected loudly instead of silently ignored.
- \`main\` receives \`{ replicad, params }\` and returns a solid, or an array of solids. An array is
  how you make a lid plus a body.
- \`replicad\` is re-exported OpenCascade. \`makeBaseBox(x, y, z)\` is centred in X and Y and spans
  \`0..z\` in Z. \`makeCylinder(radius, height, location, direction)\` starts at \`location\` and
  extends along \`direction\`.

## Units and orientation

Millimetres everywhere. Z is up. A part that sits on a print bed should have its lowest point at
\`z = 0\`. Never return an empty array, and never return a mesh; return solids.

## The case model, complete

This is the shape a board enclosure should take. Copy it and change the parameters rather than
starting from nothing.

~~~ts
export const defaults = {
  boardWidth: 60, boardHeight: 40, boardThickness: 1.6,
  wall: 2, clearance: 1, floor: 2, height: 14,
  fillet: 2, portDiameter: 0,
};

export const main = ({ replicad, params }) => {
  const p = params;
  const outerWidth = p.boardWidth + 2 * p.clearance + 2 * p.wall;
  const outerHeight = p.boardHeight + 2 * p.clearance + 2 * p.wall;
  const depth = p.floor + p.boardThickness + p.height;

  let shell = replicad
    .makeBaseBox(outerWidth, outerHeight, depth)
    .cut(
      replicad
        .makeBaseBox(outerWidth - 2 * p.wall, outerHeight - 2 * p.wall, depth - p.floor)
        .translate(0, 0, p.floor),
    );

  const radius = Math.min(p.fillet, p.wall * 0.9);
  if (radius > 0) shell = shell.fillet(radius, (edge) => edge.inDirection("Z"));

  if (p.portDiameter > 0) {
    shell = shell.cut(
      replicad.makeCylinder(p.portDiameter / 2, p.wall + 2, [0, -outerHeight / 2 - 0.5, depth / 2], [0, 1, 0]),
    );
  }

  return shell;
};
~~~

## Design rules that keep a part printable and fitting

- Wall thickness: **2 mm** typical, **1.2 mm** minimum for FDM. Below that it is not a wall.
- Board clearance: **0.3-1 mm** per side. Zero clearance means the board must be forced in.
- Fillet radius: never more than \`wall * 0.9\`, or the inner corner disappears and the cut fails.
- A port or opening must be **larger** than the connector it clears, and must cut *through* the
  wall, not stop inside it. Offset it half its diameter past the outer face.
- Cavity height: tallest component plus 2 mm, or the lid presses on it.
- Keep every solid at \`z >= 0\` unless the part is meant to be embedded.

## Workflow

1. Write or edit the model file.
2. Call \`cad_check\` with its path. It builds the part headlessly and returns dimensions, volume,
   triangle count, and diagnostics.
3. Read the numbers, not your imagination. If the bounding box is 120 mm where the board is 80 mm,
   a parameter is wrong. If the volume is close to the bounding box, you built a solid block.
4. Fix and re-check. Repeat until the checks are quiet.
5. Call \`cad_export\` with \`format: "stl"\` for printing or \`"step"\` for a fabricator or another
   CAD tool.

## What the failures mean

Failures carry a phase, and each one points at a different fix:

- \`load\`: the file has an import, a syntax error, or does not export \`main\`.
- \`params\`: a parameter name is not in \`defaults\`, or a value has the wrong type. The message
  lists the names the model accepts.
- \`build\`: the geometry itself failed, usually a fillet radius wider than the material, a boolean
  with a non-overlapping tool, or a returned value that is not a solid.
- \`mesh\`: the solid exists but cannot be triangulated.

## Do not guess physical facts

Board size, connector positions, and component heights come from the user or from the imported
PCB. Ask, or expose them as parameters with a clearly stated default. A case built from invented
dimensions is worse than no case, because it looks finished.
`;

function slug(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
}

export function cadGuideSection(section?: string): string {
  if (section === undefined || section.trim() === "") return CAD_GUIDE;
  const wanted = slug(section);
  const sections = CAD_GUIDE.split(/\n## /);
  const matches = sections.slice(1).filter((part) => {
    const title = part.slice(0, part.indexOf("\n"));
    const id = slug(title);
    return id === wanted || id.includes(wanted) || wanted.includes(id);
  });
  return matches.length === 0
    ? `No guide section matches "${section}". Sections: ${sections
        .slice(1)
        .map((part) => slug(part.slice(0, part.indexOf("\n"))))
        .join(", ")}.`
    : matches.map((part) => `## ${part}`).join("\n");
}
