// A stand-in for Excel, for scripts/test-excel.ts: gives cells in the same shapes (one cell alone, more as a table that starts at 1).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;
public class FBox { public object LineStyle, Weight, Bold, Italic, Size; object color; public Action<object> Seen; public object Color { get { return color; } set { color = value; if (Seen != null) Seen(value); } } }
public class FRule { public int DupeUnique; public FBox Interior = new FBox(); }
public class FRules { public FSheet S; public FRule Add(int a, int b, object c) { S.Log("rule " + b + " " + c); return new FRule(); } public FRule AddUniqueValues() { S.Log("rule duplicate"); return new FRule(); } }
public class FCols : IEnumerable { public FRange R; public bool Rows; public int Count { get { return Rows ? R.H : R.W; } } public FRange Item(int i) { return Rows ? new FRange(R.S, R.Row + i - 1, R.Column, 1, R.W) : new FRange(R.S, R.Row, R.Column + i - 1, R.H, 1); } public object AutoFit() { R.S.Log("fit " + R.Address(false, false)); return true; } public IEnumerator GetEnumerator() { for (int i = 1; i <= Count; i++) yield return Item(i); } }
public class FEntire { public FRange R; public string K; public object Insert() { R.S.Log("insert " + K + " " + R.Address(false, false)); return true; } public object Delete() { R.S.Log("delete " + K + " " + R.Address(false, false)); return true; } }
public class FRange : IEnumerable {
    public IEnumerator GetEnumerator() { for (int i = 0; i < H; i++) for (int j = 0; j < W; j++) yield return new FRange(S, Row + i, Column + j, 1, 1); }
    public FSheet S; public int Row, Column, H, W; public FBox Font = new FBox(), Interior = new FBox(), Borders = new FBox(); public object NumberFormat, HorizontalAlignment, WrapText, ColumnWidth;
    public FRange(FSheet s, int r, int c, int h, int w) { S = s; Row = r; Column = c; H = h; W = w; Interior.Seen = v => S.Log("fill " + Address(false, false) + " " + v); Borders.Seen = v => S.Log("borders " + Address(false, false) + " line " + Borders.LineStyle + " weight " + Borders.Weight + " color " + v); }
    public FCols Rows { get { return new FCols { R = this, Rows = true }; } } public FCols Columns { get { return new FCols { R = this }; } }
    public FEntire EntireRow { get { return new FEntire { R = this, K = "rows" }; } } public FEntire EntireColumn { get { return new FEntire { R = this, K = "columns" }; } }
    public FSheet Worksheet { get { return S; } } public FRules FormatConditions { get { return new FRules { S = S }; } }
    public double Top { get { return Row * 15.0; } } public double Left { get { return Column * 60.0; } } public double Width { get { return W * 60.0; } }
    public bool MergeCells { get { return false; } }
    public object HasFormula { get { for (int i = 0; i < H; i++) for (int j = 0; j < W; j++) { var t = Get(Row + i, Column + j, true) as string; if (t != null && t.StartsWith("=")) return null; } return false; } }
    static FRange Held;
    public object Copy() { Held = this; return true; }
    public object PasteSpecial(int kind) { if (kind == -4122) { S.Log("look " + Held.Address(false, false) + " to " + Address(false, false)); return true; } for (int i = 0; i < Held.H; i++) for (int j = 0; j < Held.W; j++) { var v = Held.Get(Held.Row + i, Held.Column + j, false); if (v != null) S.C[(Row + i) * 1000 + Column + j] = v; } S.Log("values " + Address(false, false)); return true; }
    public object Copy(object to) { var t = (FRange)to; for (int i = 0; i < H; i++) for (int j = 0; j < W; j++) { object v; if (S.C.TryGetValue((Row + i) * 1000 + Column + j, out v)) t.S.C[(t.Row + i) * 1000 + t.Column + j] = v; } t.S.Log("copied " + Address(false, false) + " to " + t.Address(false, false)); return true; }
    public FRange Offset(int r, int c) { return new FRange(S, Row + r, Column + c, H, W); }
    public FRange Resize(int h, int w) { return new FRange(S, Row, Column, h, w); }
    static string L(int n) { return (n > 26 ? L((n - 1) / 26) : "") + (char)(65 + (n - 1) % 26); }
    public string Address(bool a, bool b) { string x = L(Column) + Row; return H == 1 && W == 1 ? x : x + ":" + L(Column + W - 1) + (Row + H - 1); }
    object Get(int r, int c, bool f) { object v; if (!S.C.TryGetValue(r * 1000 + c, out v)) return f ? "" : null; string t = v as string; if (f) return v is DateTime ? "46000" : v; if (t != null && t.StartsWith("=")) return t.Contains("BAD") ? (object)(-2146826259) : 42.0; return v; }
    object All(bool f) { if (H == 1 && W == 1) return Get(Row, Column, f); Array a = Array.CreateInstance(typeof(object), new[] { H, W }, new[] { 1, 1 }); for (int i = 0; i < H; i++) for (int j = 0; j < W; j++) a.SetValue(Get(Row + i, Column + j, f), i + 1, j + 1); return a; }
    public object Value(int kind) { return All(false); } public object Value2 { get { return All(false); } }
    public object Formula { get { return All(true); } set { throw new Exception("Formula2 is there"); } }
    public object Formula2 { set { if (S.ProtectContents) throw new System.Runtime.InteropServices.COMException("The cell is on a protected sheet"); object[,] t = value as object[,]; for (int i = 0; i < H; i++) for (int j = 0; j < W; j++) { object v = t == null ? value : t[i, j]; if (v != null && v.GetType().Name == "PSObject") v = v.GetType().GetProperty("BaseObject").GetValue(v, null); S.C[(Row + i) * 1000 + Column + j] = v; } S.Log("set " + Address(false, false)); } }
    public object Sort(object by, int order, object a, object b, object c, object d, object e, int head) { S.Log("sort " + Address(false, false) + " by " + ((FRange)by).Address(false, false) + " order " + order + " head " + head); return true; }
    public object AutoFilter(int f, string v) { S.Log("filter " + f + " " + v); return true; }
    public bool Replace(string a, string b, int c, int d, bool e) { S.Log("replace " + a + ">" + b); return true; }
    public object ClearContents() { S.Log("clear " + Address(false, false)); return true; } public object Select() { S.Log("select " + Address(false, false)); return true; }
}
public class FTable { public string Name; public FRange Range; }
public class FTables : ArrayList { public FSheet S; public FTable Add(int a, object r, object b, int c) { var t = new FTable { Name = "Table1", Range = (FRange)r }; base.Add(t); S.Log("table " + t.Range.Address(false, false)); return t; } }
public class FTitle { public string Text; } public class FChart { public FSheet S; public bool HasTitle; public FTitle ChartTitle = new FTitle(); public void SetSourceData(object r) { S.Log("data " + ((FRange)r).Address(false, false)); } }
public class FShape { public string Name = "Chart 1"; public FChart Chart; } public class FShapes { public FSheet S; public FShape AddChart2(int a, int kind, double l, double t, double w, double h) { S.Log("chart " + kind); return new FShape { Chart = new FChart { S = S } }; } }
public class FSheet {
    public FBook B; public FBook Parent { get { return B; } } public string Name; public bool ProtectContents, AutoFilterMode, FilterMode, DisplayRightToLeft; public FCols Columns { get { return UsedRange.Columns; } } public int Visible = -1; public Dictionary<int, object> C = new Dictionary<int, object>(); public FTables ListObjects; public FShapes Shapes;
    public FSheet(FBook b, string n) { B = b; Name = n; ListObjects = new FTables { S = this }; Shapes = new FShapes { S = this }; }
    public void Log(string s) { Console.Error.WriteLine("XL " + Name + ": " + s); }
    public FRange UsedRange { get { int r0 = 9999, c0 = 999, r1 = 1, c1 = 1; foreach (int k in C.Keys) { r0 = Math.Min(r0, k / 1000); r1 = Math.Max(r1, k / 1000); c0 = Math.Min(c0, k % 1000); c1 = Math.Max(c1, k % 1000); } if (C.Count == 0) r0 = c0 = 1; return new FRange(this, r0, c0, r1 - r0 + 1, c1 - c0 + 1); } }
    static int N(string s) { int n = 0; foreach (char x in s) n = n * 26 + x - 64; return n; }
    public FRange Range(string a) { var m = Regex.Match(a, @"^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$"); if (!m.Success) return UsedRange; int r = int.Parse(m.Groups[2].Value), c = N(m.Groups[1].Value); return m.Groups[3].Success ? new FRange(this, r, c, int.Parse(m.Groups[4].Value) - r + 1, N(m.Groups[3].Value) - c + 1) : new FRange(this, r, c, 1, 1); }
    public object Evaluate(string f) { return f.Contains("BAD") ? (object)(-2146826259) : f.Contains("CELL") ? (object)Range("B2") : 60.5; }
    public void Activate() { Log("activate"); } public object Delete() { B.Worksheets.All.Remove(this); Log("deleted, alerts " + B.X.DisplayAlerts); return true; }
}
public class FSheets : IEnumerable { public FBook B; public ArrayList All = new ArrayList(); public int Count { get { return All.Count; } } public IEnumerator GetEnumerator() { return All.GetEnumerator(); } public FSheet Item(int i) { return (FSheet)All[i - 1]; } public FSheet Add(object a, object after) { var s = new FSheet(B, "Sheet9"); All.Add(s); return s; } }
public class FWin { public bool Visible = true; public double Left; public int Hwnd = 7; } public class FWins { public FWin One = new FWin(); public FWin Item(int i) { return One; } }
public class FBooks : IEnumerable { public FBook Open(string f, int links) { var b = Make(System.IO.Path.GetFileName(f), "Sheet1"); b.Worksheets.Item(1).Log("opened " + b.Name + " macros " + X.AutomationSecurity); b.Worksheets.Item(1).C[1001] = "City"; b.Worksheets.Item(1).C[1002] = "Qty"; b.Worksheets.Item(1).C[2001] = "rabat"; b.Worksheets.Item(1).C[2002] = 3.0; return b; } public FApp X; public ArrayList All = new ArrayList(); public IEnumerator GetEnumerator() { return All.GetEnumerator(); } public FBook Make(string n, string s) { var b = new FBook { X = X, Name = n }; b.Worksheets = new FSheets { B = b }; b.Worksheets.All.Add(new FSheet(b, s)); b.ActiveSheet = b.Worksheets.Item(1); All.Add(b); return b; } public FBook Add() { return Make("Book2", "Sheet1"); } }
public class FBook { public string Path = ""; public bool Saved = true; public void Save() { Worksheets.Item(1).Log("saved " + Name); } public void Close(bool keep) { X.Workbooks.All.Remove(this); Worksheets.Item(1).Log("closed " + Name); } public FWins Windows = new FWins(); public void Activate() { } public FApp X; public string Name = "sales.xlsx"; public bool ReadOnly; public FSheets Worksheets; public FSheet ActiveSheet; public void SaveCopyAs(string f) { System.IO.File.WriteAllText(f, "copy"); } }
public class FFunctions { public double CountA(object o) { var r = (FRange)o; int n = 0; for (int i = 0; i < r.H; i++) for (int j = 0; j < r.W; j++) if (r.S.C.ContainsKey((r.Row + i) * 1000 + r.Column + j)) n++; return n; } }
public class FRecent { public string Path; }
public class FApp { public int AutomationSecurity = 1; public ArrayList RecentFiles = new ArrayList(); public FBooks Workbooks; public object Selection; public bool DisplayAlerts = true, ScreenUpdating = true; public int CutCopyMode; public FFunctions WorksheetFunction = new FFunctions(); }
public class FWindow {
    public FApp Application = new FApp(); public FBook Parent;
    public FWindow() {
        Parent = new FBook { X = Application }; Parent.Worksheets = new FSheets { B = Parent }; var s = new FSheet(Parent, "Data"); var l = new FSheet(Parent, "Locked") { ProtectContents = true }; Parent.Worksheets.All.Add(s); Parent.Worksheets.All.Add(l); Parent.ActiveSheet = s;
        object[][] v = { new object[] { "City", "Qty", "Price", "Date" }, new object[] { "Rabat", 2.0, 10.5, new DateTime(2026, 3, 1) }, new object[] { "\u0641\u0627\u0633", 5.0, 8.0, new DateTime(2026, 3, 2) }, new object[] { "Agadir", 1.0, "=B4*2", null } };
        for (int i = 0; i < v.Length; i++) for (int j = 0; j < v[i].Length; j++) if (v[i][j] != null) s.C[(i + 1) * 1000 + j + 1] = v[i][j];
        Application.Selection = s.Range("B2"); Application.Workbooks = new FBooks { X = Application }; Application.Workbooks.All.Add(Parent); var o = Application.Workbooks.Make("stock.xlsx", "Items"); o.Worksheets.Item(1).C[1001] = "Item"; o.Worksheets.Item(1).C[2001] = "Pen"; Parent.Windows.One.Left = 640; foreach (var q in new[] { "C:/x/sales north.xlsx", "C:/x/sales south.xlsx", "C:/x/notes.docx" }) Application.RecentFiles.Add(new FRecent { Path = q });
        // Asked by a test: a workbook with one sheet for each town, under it one table, one that is locked.
        if (Environment.GetEnvironmentVariable("FAKE_TOWNS") != null) {
            o.Worksheets.All.Clear();
            foreach (var n in new[] { "Rabat", "\u0641\u0627\u0633", "Oujda" }) { var x = new FSheet(o, n); x.C[1001] = "Area"; x.C[1002] = "Note"; x.C[2001] = 9.0; o.Worksheets.All.Add(x); }
            o.ActiveSheet = o.Worksheets.Item(1);
            var y = Application.Workbooks.Make("list.xlsx", "All"); var z = y.Worksheets.Item(1);
            z.C[1001] = "Towns of the north"; z.C[3001] = "N"; z.C[3002] = "city"; z.C[3003] = "Qty"; z.C[4001] = 1.0; z.C[4002] = " RABAT"; z.C[5001] = 2.0; z.C[5002] = "Tangier"; z.C[6001] = 3.0; z.C[6002] = "agadir"; z.C[6003] = 77.0;
        }
    }
}
