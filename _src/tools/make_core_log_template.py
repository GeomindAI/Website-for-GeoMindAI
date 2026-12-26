"""Builds /assets/downloads/core-logging-template.xlsx. Run: py -3 -I _src/tools/make_core_log_template.py"""
import datetime, pathlib
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation

OUT = pathlib.Path(__file__).resolve().parents[2] / "assets" / "downloads" / "core-logging-template.xlsx"
ROWS = 300
HEAD, CHECK, EX = PatternFill("solid", fgColor="2F5D4E"), PatternFill("solid", fgColor="8A6D1F"), PatternFill("solid", fgColor="EEF5F1")
wb = Workbook()

CODES = {
 "Lithology": [("GRAN", "Granite"), ("DIOR", "Diorite"), ("GABB", "Gabbro"), ("BASA", "Basalt"), ("ANDE", "Andesite"), ("RHYO", "Rhyolite"), ("TUFF", "Tuff"),
               ("SAND", "Sandstone"), ("SILT", "Siltstone"), ("SHAL", "Shale"), ("LIME", "Limestone"), ("CONG", "Conglomerate"), ("SCHI", "Schist"), ("GNEI", "Gneiss"),
               ("VEIN", "Vein"), ("FLTZ", "Fault zone"), ("OVBN", "Overburden"), ("NREC", "No recovery")],
 "Alteration": [("CHL", "Chlorite"), ("SER", "Sericite"), ("SIL", "Silica"), ("CAR", "Carbonate"), ("KSP", "Potassium feldspar"), ("BIO", "Biotite"), ("EPI", "Epidote"), ("HEM", "Hematite"), ("CLY", "Clay")],
 "Mineral": [("PY", "Pyrite"), ("PO", "Pyrrhotite"), ("CPY", "Chalcopyrite"), ("SPH", "Sphalerite"), ("GN", "Galena"), ("ASP", "Arsenopyrite"), ("MAG", "Magnetite"), ("VG", "Visible gold"), ("MOL", "Molybdenite")],
 "Structure": [("JN", "Joint"), ("FLT", "Fault"), ("SHR", "Shear"), ("CON", "Contact"), ("BED", "Bedding"), ("FOL", "Foliation"), ("VN", "Vein"), ("FAX", "Fold axis")],
 "Intensity": [("0", "None"), ("1", "Weak"), ("2", "Moderate"), ("3", "Strong")],
 "Sample type": [("CORE", "Core sample"), ("DUP", "Duplicate"), ("STD", "Standard (reference material)"), ("BLK", "Blank")],
 "Weathering": [("1", "Fresh"), ("2", "Slightly weathered"), ("3", "Moderately weathered"), ("4", "Highly weathered"), ("5", "Completely weathered"), ("6", "Residual soil")],
}
code_ws = wb.create_sheet("Codes"); ranges = {}
for i, (name, rows) in enumerate(CODES.items()):
    c = 1 + i * 3
    code_ws.cell(1, c, name + " code"); code_ws.cell(1, c + 1, "Meaning")
    for k in (c, c + 1):
        code_ws.cell(1, k).fill = HEAD; code_ws.cell(1, k).font = Font(bold=True, color="FFFFFF")
    for r, (a, b) in enumerate(rows, 2): code_ws.cell(r, c, a if not a.isdigit() else int(a)); code_ws.cell(r, c + 1, b)
    code_ws.column_dimensions[L(c)].width = 16; code_ws.column_dimensions[L(c + 1)].width = 28
    ranges[name] = f"Codes!${L(c)}$2:${L(c)}$40"
code_ws.freeze_panes = "A2"

def sheet(name, cols, lists=None, checks=None, example=None, numfmt=None):
    ws = wb.create_sheet(name)
    for c, (h, w) in enumerate(cols, 1):
        x = ws.cell(1, c, h); x.fill = CHECK if h.startswith("Check") or h.endswith("(auto)") else HEAD
        x.font = Font(bold=True, color="FFFFFF"); x.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[L(c)].width = w
    ws.row_dimensions[1].height = 34; ws.freeze_panes = "B2"
    names = [h for h, _ in cols]
    for h, rng in (lists or {}).items():
        dv = DataValidation(type="list", formula1=ranges[rng], allow_blank=True, showErrorMessage=True, errorTitle="Not in the list", error="Pick a code from the Codes sheet, or add it there first.")
        ws.add_data_validation(dv); col = L(names.index(h) + 1); dv.add(f"{col}2:{col}{ROWS}")
    for h, f in (checks or {}).items():
        col = names.index(h) + 1
        for r in range(2, ROWS + 1):
            ws.cell(r, col, f.replace("{r}", str(r)).replace("{p}", str(r - 1)))
            if numfmt and h in numfmt: ws.cell(r, col).number_format = numfmt[h]
    for r, row in enumerate(example or [], 2):
        for c, v in enumerate(row, 1):
            if v is not None: ws.cell(r, c, v); ws.cell(r, c).fill = EX
            if isinstance(v, datetime.date): ws.cell(r, c).number_format = "yyyy-mm-dd"
    return ws

FT = [("Hole ID", 12), ("From (m)", 10), ("To (m)", 10)]
GAP = '=IF(C{r}="","",IF(C{r}<=B{r},"To is not below From",IF(AND(A{r}=A{p},ROW()>2),IF(B{r}>C{p},"Gap",IF(B{r}<C{p},"Overlap","OK")),"OK")))'
OVER = '=IF(C{r}="","",IF(C{r}<=B{r},"To is not below From",IF(AND(A{r}=A{p},ROW()>2,B{r}<C{p}),"Overlap","OK")))'
D = datetime.date(2026, 1, 15)
sheet("Collar", [("Hole ID", 12), ("Easting", 12), ("Northing", 12), ("Elevation (m)", 13), ("Datum and zone", 22), ("How the position was measured", 28), ("Azimuth (planned)", 12), ("Dip (planned, negative down)", 14), ("End of hole (m)", 12), ("Core size", 10), ("Start date", 12), ("End date", 12), ("Drilled by", 18), ("Remarks", 34)],
      example=[["EX-01", 500000, 5400000, 310, "NAD83(CSRS) / UTM 17N", "Handheld GPS", 90, -60, 45, "NQ", D, D + datetime.timedelta(2), "Example Drilling", "Example hole: delete these rows"]])
sheet("Survey", [("Hole ID", 12), ("Depth (m)", 10), ("Azimuth as read", 12), ("North used (magnetic, true, grid)", 18), ("Correction added (deg)", 13), ("Azimuth, grid (auto)", 13), ("Dip (negative down)", 12), ("Tool", 16), ("Accepted (Y/N)", 10), ("Remarks", 30)],
      checks={"Azimuth, grid (auto)": '=IF(C{r}="","",MOD(C{r}+N(E{r}),360))'},
      example=[["EX-01", 15, 101.2, "magnetic", -11, None, -59.8, "Example tool", "Y"], ["EX-01", 45, 102, "magnetic", -11, None, -59.1, "Example tool", "Y"]])
sheet("Runs", FT + [("Recovered core (cm)", 12), ("Sum of sound pieces 10 cm or longer (cm)", 18), ("Number of natural fractures", 13), ("Weathering", 11), ("Recovery % (auto)", 11), ("RQD % (auto)", 11), ("RQD class (auto)", 13), ("Fractures per metre (auto)", 13), ("Check depths", 20), ("Check lengths", 26), ("Logged by", 12), ("Remarks", 28)],
      {"Weathering": "Weathering"},
      {"Recovery % (auto)": '=IF(OR(C{r}="",D{r}=""),"",D{r}/(C{r}-B{r}))', "RQD % (auto)": '=IF(OR(C{r}="",E{r}=""),"",E{r}/(C{r}-B{r}))',
       "RQD class (auto)": '=IF(I{r}="","",IF(I{r}>=90,"Excellent",IF(I{r}>=75,"Good",IF(I{r}>=50,"Fair",IF(I{r}>=25,"Poor","Very poor")))))',
       "Fractures per metre (auto)": '=IF(OR(C{r}="",F{r}=""),"",F{r}/(C{r}-B{r}))', "Check depths": GAP,
       "Check lengths": '=IF(OR(C{r}="",D{r}=""),"",IF(D{r}>(C{r}-B{r})*100,"More core than run",IF(N(E{r})>D{r},"RQD sum above recovery","OK")))'},
      [["EX-01", 3, 6, 291, 203, 9, 1, None, None, None, None, None, None, "AB"], ["EX-01", 6, 9, 300, 276, 4, 1, None, None, None, None, None, None, "AB"]],
      {"Recovery % (auto)": "0", "RQD % (auto)": "0", "Fractures per metre (auto)": "0.0"})
sheet("Lithology", FT + [("Lithology", 12), ("Second lithology", 12), ("Colour", 12), ("Grain size", 12), ("Texture", 16), ("Lower contact angle to core axis", 15), ("Description", 50), ("Check depths", 20), ("Logged by", 12)],
      {"Lithology": "Lithology", "Second lithology": "Lithology"}, {"Check depths": GAP},
      [["EX-01", 0, 3, "OVBN", None, None, None, None, None, "Casing, no core", None, "AB"], ["EX-01", 3, 27.4, "BASA", None, "dark green", "fine", "massive", 65, "Massive basalt, weak chlorite", None, "AB"], ["EX-01", 27.4, 45, "GABB", None, "grey green", "medium", "equigranular", None, "Gabbro to end of hole", None, "AB"]])
sheet("Alteration", FT + [("Alteration", 12), ("Intensity (0 to 3)", 11), ("Style", 18), ("Description", 44), ("Check depths", 20), ("Logged by", 12)], {"Alteration": "Alteration", "Intensity (0 to 3)": "Intensity"},
      {"Check depths": '=IF(C{r}="","",IF(C{r}<=B{r},"To is not below From","OK"))'}, [["EX-01", 12, 19.5, "CHL", 2, "pervasive", None, None, "AB"]])
sheet("Mineralization", FT + [("Mineral", 12), ("Percent (visual)", 11), ("Style", 18), ("Description", 44), ("Check depths", 20), ("Logged by", 12)], {"Mineral": "Mineral"},
      {"Check depths": '=IF(C{r}="","",IF(C{r}<=B{r},"To is not below From","OK"))'}, [["EX-01", 14.2, 15.1, "PY", 2, "disseminated", "Visual estimate, not an assay", None, "AB"]])
sheet("Structure", [("Hole ID", 12), ("Depth (m)", 10), ("Structure", 12), ("Alpha (angle to core axis)", 13), ("Beta (oriented core only)", 13), ("Orientation line quality", 14), ("Width (cm)", 10), ("Infill", 16), ("Description", 40), ("Logged by", 12)], {"Structure": "Structure"},
      example=[["EX-01", 18.35, "FLT", 40, None, None, 6, "gouge", "Example", "AB"]])
sheet("Samples", FT + [("Sample number", 14), ("Type", 10), ("Duplicate of", 14), ("Reference material name", 18), ("Batch or shipment", 16), ("Sampled by", 12), ("Date", 12), ("Check depths", 20), ("Check number", 18), ("Remarks", 28)], {"Type": "Sample type"},
      {"Check depths": OVER, "Check number": '=IF(D{r}="","",IF(COUNTIF($D$2:$D$' + str(ROWS) + ',D{r})>1,"Number used twice","OK"))'},
      [["EX-01", 14, 15, "A0001", "CORE", None, None, "B-01", "AB", D], ["EX-01", None, None, "A0002", "BLK", None, "Example blank", "B-01", "AB", D], ["EX-01", 15, 16, "A0003", "CORE", None, None, "B-01", "AB", D]])
sheet("Photos", FT + [("Box from", 9), ("Box to", 9), ("Wet or dry", 10), ("File name", 34), ("Date", 12), ("Remarks", 28)], example=[["EX-01", 3, 11.2, 1, 2, "dry", "EX-01_0003.0-0011.2_dry.jpg", D]])

ws = wb["Sheet"]; ws.title = "Read me"; ws.column_dimensions["A"].width = 110
for r, t in enumerate(["Core logging template", "Free to use and change. Made by GeoMind AI, https://geomindai.com/blog/core-logging-template/ . Version 1, 2026-12-26.", "",
    "1. One row per interval. Every sheet starts with the hole ID, so the sheets can be joined later.", "2. Change the Codes sheet first, to match your project's legend. The drop-down lists read from it. Then do not type codes that are not there.",
    "3. The gold headings are filled in by formulas: recovery, RQD, gaps, overlaps, repeated sample numbers. Do not type in those columns.", "4. Sort each sheet by hole and depth. The gap and overlap checks compare a row with the row above it.",
    "5. Green rows are a made-up example. Delete them before you start.", "6. Depths are in metres, piece lengths in centimetres. Dips are negative down.", "7. When you correct a value, write what it was, who changed it and why in Remarks.",
    "8. Keep one file per hole while logging, then load the files into a database. A spreadsheet cannot stop two people from changing the same row.", "",
    "This template is a starting point. The geologist in charge decides what the project needs to record."], 1):
    ws.cell(r, 1, t).alignment = Alignment(wrap_text=True, vertical="top")
ws["A1"].font = Font(bold=True, size=16)
wb.move_sheet("Codes", offset=len(wb.sheetnames))
wb.properties.creator = "GeoMind AI"; wb.properties.title = "Core logging template"
OUT.parent.mkdir(parents=True, exist_ok=True); wb.save(OUT); print(OUT.name, OUT.stat().st_size, wb.sheetnames)
