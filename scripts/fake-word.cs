// A stand-in for Word, for scripts/test-word.ts: a text with its paragraph marks, and pieces of it that keep their place when it changes.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;
public class WFont { public WRange R; void L(string k, object v) { R.D.Log(k + " " + v + " [" + R.Short() + "]"); } public object Bold { set { L("bold", value); } } public object BoldBi { set { } } public object Italic { set { L("italic", value); } } public object ItalicBi { set { } } public object Underline { set { L("underline", value); } } public object Size { set { L("size", value); } } public object SizeBi { set { } } public object Name { set { L("font", value); } } public object NameBi { set { } } public object Color { set { L("color", value); } } public void Reset() { } }
public class WFormat { public WRange R; public object Alignment { set { R.D.Log("align " + value + " [" + R.Short() + "]"); } } public object ReadingOrder { set { R.D.Log("order " + value + " [" + R.Short() + "]"); } } public object LineSpacingRule { set { R.D.Log("spacing " + value); } } }
public class WShade { public WRange R; public object BackgroundPatternColor { set { R.D.Log("fill " + value + " [" + R.Short() + "]"); } } }
public class WFind { public WRange R; public void ClearFormatting() { } public bool Execute(string f, bool mc, bool whole, bool a, bool b, bool c, bool forward, int wrap) { f = f.Replace("^^", "^"); int i = R.D.T.IndexOf(f, R.S, mc ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase); if (i < 0) return false; R.S = i; R.E = i + f.Length; return true; } }
public class WPar { public WRange Range; public int OutlineLevel { get { return Range.Text.StartsWith("Chapter") ? 1 : 10; } } }
public class WPars : IEnumerable {
    public WRange R; List<WPar> All() { var l = new List<WPar>(); int s = R.S; while (s > 0 && R.D.T[s - 1] != '\r') s--; do { int e = R.D.T.IndexOf('\r', s); e = e < 0 ? R.D.T.Length : e + 1; l.Add(new WPar { Range = R.D.Range(s, e) }); s = e; } while (s < R.E && s < R.D.T.Length); return l; }
    public int Count { get { return All().Count; } } public WPar Item(int i) { return All()[i - 1]; } public IEnumerator GetEnumerator() { return All().GetEnumerator(); }
}
public class WRow { public WRange Range; public int HeadingFormat; } public class WRows { public WRange R; public WRow Item(int i) { return new WRow { Range = R }; } } public class WBorders { public int Enable; } public class WTable { public WBorders Borders = new WBorders(); public WRows Rows; public int TableDirection; }
public class WRange {
    public WDoc D; public int S, E; public WRange(WDoc d, int s, int e) { D = d; S = s; E = e; d.Live.Add(this); }
    public int Start { get { return S; } } public int End { get { return E; } } public string Short() { var t = D.T.Substring(S, E - S).Replace("\r", "|"); return t.Length > 40 ? t.Substring(0, 40) : t; }
    public string Text { get { return D.T.Substring(S, E - S); } set { D.Put(this, value); } }
    public WPars Paragraphs { get { return new WPars { R = this }; } } public WFont Font { get { return new WFont { R = this }; } } public WFormat ParagraphFormat { get { return new WFormat { R = this }; } } public WShade Shading { get { return new WShade { R = this }; } }
    public WRange Duplicate { get { return new WRange(D, S, E); } } public WFind Find { get { return new WFind { R = this }; } } public void Collapse(int how) { S = E; }
    public object Style { set { D.Log("style " + value + " [" + Short() + "]"); } } public WRange FormattedText { get { return this; } set { D.Log("from " + value.D.Name); D.Put(this, value.Text); } }
    public void InsertParagraphAfter() { D.Put(new WRange(D, E, E), "\r"); if (D.T[E - 1] != '\r' || E < D.T.Length) { } E = Math.Max(E, Math.Min(D.T.Length, LastPut())); } int LastPut() { return D.LastEnd; }
    public void InsertParagraphBefore() { D.Put(new WRange(D, S, S), "\r"); S = 0; } public void InsertBreak(int k) { D.Log("break " + k); D.Put(new WRange(D, S, S), "\f\r"); }
    public int Delete() { D.Log("delete [" + Short() + "]"); if (E == D.T.Length && S > 0 && Text == "\r") { D.Put(new WRange(D, S - 1, E - 1), ""); return 1; } D.Put(this, ""); if (D.T == "") D.T = "\r"; return 1; } public void Select() { D.Log("select [" + Short() + "]"); }
    public WTable ConvertToTable(string sep, int rows, int cols) { D.Log("table " + rows + "x" + cols + " [" + Short() + "]"); return new WTable { Rows = new WRows { R = this } }; } public string WordOpenXML { get { return "<x>" + D.T + "</x>"; } }
}
public class WSel { public WRange Range; } public class WWin { public WDoc Document; public WApp Application { get { return Document.X; } } public bool Visible = true; public double Left; public int Hwnd = 9; public WSel Selection { get { return new WSel { Range = Document.Range(Document.C0, Document.C1) }; } } } public class WWins { public WWin One; public WWin Item(int i) { return One; } }
public class WComments { public WDoc D; public object Add(WRange r, string t) { D.Log("comment " + t + " [" + r.Short() + "]"); return t; } } public class WCount { public int Count; } public class WRev { public int Type; public WRange Range; }
public class WUndo { public void StartCustomRecord(string n) { Console.Error.WriteLine("WD undo " + n); } public void EndCustomRecord() { Console.Error.WriteLine("WD undo end"); } }
public class WInline { public int LockAspectRatio; public double Width = 960, Height = 480; } public class WInlines { public WDoc D; public WInline One; public WInline AddPicture(string f, bool link, bool keep, WRange r) { D.Log("picture " + System.IO.Path.GetFileName(f) + " at " + r.S + (System.IO.File.Exists(f) ? "" : " MISSING")); return One = new WInline(); } } public class WPage { public double PageWidth = 595, LeftMargin = 70, RightMargin = 70; }
public class WRecent { public string Path, Name; }
public class WDoc {
    public WApp X; public string Name, Path = "", T = "\r"; public string FullName { get { return Path == "" ? Name : System.IO.Path.Combine(Path, Name); } } public bool Saved = true, ReadOnly; public int ProtectionType = -1, C0, C1, LastEnd; public List<WRange> Live = new List<WRange>(); public WWins Windows = new WWins(); public WCount Tables = new WCount(); public ArrayList Revisions = new ArrayList(); public WComments Comments { get { return new WComments { D = this }; } }
    public WInlines InlineShapes { get { return new WInlines { D = this }; } } public WPage PageSetup = new WPage(); public WWin ActiveWindow { get { return Windows.One; } } public WDoc(WApp x, string n, string t) { X = x; Name = n; T = t; Windows.One = new WWin { Document = this }; }
    public void Log(string s) { Console.Error.WriteLine("WD " + Name + ": " + s); } public WRange Content { get { return Range(0, T.Length); } } public WRange Range(int s, int e) { return new WRange(this, s, e); } public WPars Paragraphs { get { return Content.Paragraphs; } } public WRange[] StoryRanges { get { return new[] { Content }; } }
    // What stands before stays, what stands behind moves, what holds the place grows.
    public void Put(WRange r, string v) { int s = r.S, e = r.E, d = v.Length - (e - s); T = T.Substring(0, s) + v + T.Substring(e); foreach (var x in Live) { if (x == r) continue; if (x.S >= e && !(x.S == s && x.E > e)) x.S += d; else if (x.S > s && x.S < e) x.S = s; if (x.E > e || (x.E == e && e > s)) x.E += d; else if (x.E > s && x.E < e) x.E = s; if (x.E < x.S) x.E = x.S; } r.E = s + v.Length; LastEnd = r.E; Saved = false; }
    public void Activate() { Log("activate"); } public void Save() { Log("saved"); Saved = true; } public void Close(int how) { X.Documents.All.Remove(this); Log("closed"); }
}
public class WDocs : IEnumerable { public WApp X; public ArrayList All = new ArrayList(); public IEnumerator GetEnumerator() { return All.GetEnumerator(); } public WDoc Add() { var d = new WDoc(X, "Document" + (All.Count + 1), "\r"); All.Add(d); return d; } public WDoc Open(string f) { var d = new WDoc(X, System.IO.Path.GetFileName(f), "Opened text\r"); d.Log("opened, macros " + X.AutomationSecurity); All.Add(d); return d; } }
public class WApp { public WDocs Documents; public int AutomationSecurity = 1; public WUndo UndoRecord = new WUndo(); public ArrayList RecentFiles = new ArrayList();
    public WDoc CompareDocuments(WDoc a, WDoc b, int where, int level) { var d = Documents.Add(); d.T = "old\rnew\r"; d.Revisions.Add(new WRev { Type = 2, Range = d.Range(0, 3) }); d.Revisions.Add(new WRev { Type = 1, Range = d.Range(4, 7) }); d.Revisions.Add(new WRev { Type = 3, Range = d.Range(0, 1) }); return d; } }
public static class WMake { public static WWin Start() {
    var x = new WApp(); x.Documents = new WDocs { X = x }; var a = new WDoc(x, "letter.docx", "Chapter one\rDear Sara,\rThe price is 100.\rN\r\a5\r\a\r\aThank you.\r") { C0 = 24, C1 = 30 }; a.Windows.One.Left = 700; a.Tables.Count = 1; x.Documents.All.Add(a);
    x.Documents.All.Add(new WDoc(x, "contract.docx", "Chapter A\rThe price is 100, one price.\rSigned in Rabat.\r")); x.Documents.All.Add(new WDoc(x, "closed form.docx", "Form\r") { ProtectionType = 2 });
    x.RecentFiles.Add(new WRecent { Path = "C:/x", Name = "offer.docx" }); return a.Windows.One; } }
