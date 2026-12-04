"""VEDA Design CAD: First build: 48 V e-bike
Battery pack: 13S4P of Samsung SDI INR21700-50E, in an aluminium enclosure.
Concept geometry for layout, enclosure and frame sizing. Not a manufacturing drawing.

Run:   pip install cadquery
       python first-build-48-v-e-bike-cad.py
Output: first-build-48-v-e-bike.step (open it in FreeCAD, Fusion 360, Onshape or any CAD tool).
"""
import cadquery as cq

NAME = "first-build-48-v-e-bike"

S, P = 13, 4                  # cells in series, in parallel
CELL_D, CELL_L = 21.1, 70.3       # mm (INR21700-50E)
GAP = 1.0                     # mm between cells (plastic spacers)
WALL, CLEAR = 2.5, 10.0       # mm enclosure wall, space for strips, BMS and wiring
GROUPS_PER_ROW = 7           # series groups side by side, folding into rows: about twice as wide as deep

rows = (S + GROUPS_PER_ROW - 1) // GROUPS_PER_ROW
per = min(S, GROUPS_PER_ROW)
pitch = CELL_D + GAP
pts = []
for g in range(S):
    gx, gy = g % per, g // per
    for k in range(P):
        pts.append(((gx + 0.5) * pitch, (gy * P + k + 0.5) * pitch))
cells = cq.Workplane("XY").pushPoints(pts).circle(CELL_D / 2).extrude(CELL_L)
X, Y, Z = per * pitch, rows * P * pitch, CELL_L
SPACERS = S * P <= 600         # drilling thousands of holes is slow; big packs get the cells and enclosure only
if SPACERS:
    spacer = (cq.Workplane("XY").box(X, Y, 6, centered=False)
              .faces(">Z").workplane(centerOption="ProjectedOrigin").pushPoints(pts).hole(CELL_D))
    spacers = spacer.translate((0, 0, 4)).add(spacer.translate((0, 0, CELL_L - 10)).val())
outer = cq.Workplane("XY").box(X + 2 * (WALL + CLEAR), Y + 2 * (WALL + CLEAR), Z + 2 * (WALL + CLEAR)).translate((X / 2, Y / 2, Z / 2))
inner = cq.Workplane("XY").box(X + 2 * CLEAR, Y + 2 * CLEAR, Z + 2 * CLEAR).translate((X / 2, Y / 2, Z / 2))
enclosure = outer.cut(inner)

assy = cq.Assembly(name=NAME)
assy.add(cells, name="cells", color=cq.Color(0.15, 0.45, 0.85))
if SPACERS:
    assy.add(spacers, name="spacers", color=cq.Color(0.2, 0.2, 0.2))
assy.add(enclosure, name="enclosure", color=cq.Color(0.75, 0.75, 0.78, 0.35))
assy.save(NAME + ".step")
print("wrote", NAME + ".step", "| enclosure outside (mm):", round(X + 2 * (WALL + CLEAR)), "x", round(Y + 2 * (WALL + CLEAR)), "x", round(Z + 2 * (WALL + CLEAR)))
