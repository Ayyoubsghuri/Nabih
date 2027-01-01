/**
 * npx tsx scripts/test-chess.ts: chess on the screen. A page with a board and an opponent; here it is used through Playwright in place of
 * Windows, on Windows with the true hands (pc.ps1) in Edge. PIECES=file.svg (a sheet of cm-chessboard) tries other pieces.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Chess } from "chess.js";
import esbuild from "esbuild";
import { forgetPieces } from "../server/chessEyes.ts";
import { chess, chessAsk, closest, corrected, forgetGames, fromMoves, gameWaits, goesToChess, goodMoves, isOver, moved, nearly, picks, playedLong, playedSince, shown, toChoose } from "../server/chess.ts";
import { lines } from "../server/chessMind.ts";
import { askIn } from "../server/folder.ts";
import { playAsk } from "../server/inFront.ts";
import { onPc, setPc } from "../server/windows.ts";
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : (typeof saw === "string" ? saw : JSON.stringify(saw)).slice(0, 1500)}`); if (!ok) bad++; };
for (const t of ["play chess", "play chess against the computer", "joue aux échecs", "لعب الشطرنج", "make a move in this chess game"]) is(`chess: ${t}`, chessAsk(t) && !playAsk(t));
for (const t of ["play a chess video on youtube", "who is the best chess player", "play weeknd", "what is this"]) is(`not chess: ${t}`, !chessAsk(t));
is("mate in one, a free queen, a mate to avoid", goodMoves("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", 800)[0].san === "Rd8#" && goodMoves("rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1", 800)[0].san === "Nxh4" && !/^(Nc6|a6|h6)$/.test(goodMoves("rnbqkbnr/pppp1ppp/8/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 0 1", 1200)[0].san), goodMoves("rnbqkbnr/pppp1ppp/8/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 0 1", 1200).slice(0, 3));
{ // Its own rules are those of chess: every line of play to some depth is counted, against the numbers that are known.
  const l: Array<[string, number, number]> = [["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 4, 197281], ["r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862], ["8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624], ["r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422333], ["rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379]];
  is("the rules: castling, taking in passing, new pieces, checks", l.every(([f, d, n]) => lines(f, d) === n), l.map(([f, d]) => lines(f, d)));
  // White wins with a rook; the move it likes best led to this same position before (white went there and back, black too).
  const back = (fen: string) => { const g = new Chess(fen), m = goodMoves(fen, 300)[0], before = [g.fen()]; g.move(m.san);
    for (const b of g.moves({ verbose: true })) { const t = new Chess(g.fen()), l = [...before, t.fen()]; t.move(b); l.push(t.fen()); try { t.move({ from: m.to, to: m.from }); l.push(t.fen()); t.move({ from: b.to, to: b.from }); } catch { continue; } if (t.fen().split(" ")[0] === fen.split(" ")[0]) return { m, l, now: t.fen() }; }
    return null; };
  const seen = ["8/8/8/3k4/8/8/4R3/4K3 w - - 0 1", "8/8/4k3/8/8/8/R7/4K3 w - - 0 1", "8/8/8/4k3/8/8/1Q6/K7 w - - 0 1"].map(back).filter((x) => x !== null), again = seen.map((x) => goodMoves(x.now, 300, x.l)[0]);
  is("a side that wins does not come back to the same position", seen.length > 0 && again.every((a, i) => a.score > 300 && a.san !== seen[i].m.san), [seen.map((x) => x.m), again]);
}
{ // What is offered is only what is as good, and it sees further than a few moves.
  is("only moves as good as the best are offered, a checkmate is not put off", toChoose([{ score: 40 }, { score: 30 }, { score: 20 }]).length === 2 && toChoose([{ score: 29_999 }, { score: 29_995 }]).length === 1 && toChoose([{ score: -50 }]).length === 1);
  const hard: Array<[string, string]> = [["r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1", "Bc5+"], ["2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1", "Qg6"], ["r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1", "Nf6+"]];
  const said = hard.map(([f]) => goodMoves(f, 1500)[0].san);
  is("known problems: mate in 3, mate in 2", said.join() === hard.map((x) => x[1]).join(), said);
  const t = Date.now(); goodMoves("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10"); is("in its time", Date.now() - t < 1500, Date.now() - t);
  const on = (t2: string) => /^continue$/i.test(t2), said2 = (...l: string[]) => l.map((content) => ({ content }));
  is("the large window: asked for, gone on with, or other work", goesToChess(said2("play chess"), on) && goesToChess(said2("play chess", "continue"), on) && !goesToChess(said2("play chess", "write a letter"), on) && !goesToChess(said2("play chess", "write a letter", "continue"), on) && !goesToChess([{ content: "play chess", attachments: [1] }], on));
}
const g0 = fromMoves("1. e4 e5 2. Nf3 {book} Nc6 3. ♗b5 a6 4. O-O?!");
is("a list of moves is read", g0?.moveNumber() === 4 && g0.turn() === "b", g0?.fen());
const g1 = new Chess(), a1 = shown(g1, "b"); g1.move("e4"); g1.move("d5"); const a2 = shown(g1, "b"); is("two moves are found from the picture alone", playedSince(new Chess(), "b", a2)?.join() === "e4,d5" && a1 !== a2);

{ // One square read wrong, three moves nobody saw
  const g = new Chess(); ["e4", "e5", "Nf3", "Nc6"].forEach((m) => g.move(m));
  const after = new Chess(g.fen()); after.move("Bb5"); const l = [...shown(after, "w")]; l[27] = "b";
  is("one square read wrong: the move is known all the same", nearly(g, "w", l.join(""))?.join() === "Bb5" && nearly(g, "w", [...shown(g, "w")].map((x, i) => (i === 30 ? "w" : x)).join(""))?.length === 0, nearly(g, "w", l.join("")));
  l[36] = "."; l[1] = "."; is("three squares read wrong: still that move", closest(g, "w", l.join(""))?.join() === "Bb5", closest(g, "w", l.join("")));
  is("  nothing was played, two squares are wrong: nothing", closest(g, "w", [...shown(g, "w")].map((x, i) => (i === 31 || i === 23 ? "w" : x)).join(""))?.length === 0);
  // The queen of black was taken for a bishop: her move along the line looks impossible.
  const q = new Chess("3b2k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1"), now = new Chess("6k1/5ppp/8/8/3q4/8/5PPP/3R2K1 w - - 0 1"), w = moved(q, "w", shown(now, "w"));
  is("a piece taken for another one moves: the game goes on", !playedSince(q, "w", shown(now, "w")) && w?.what === "d8-d4" && w.chess.get("d4")?.type === "r" && w.chess.turn() === "w" && !w.chess.get("d8"), w?.chess.fen());
  is("  a piece on its way, or two gone: not yet", !moved(q, "w", shown(new Chess("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"), "w")));
  after.move("a6"); after.move("Bxc6");
  { const x = new Chess(); x.move("e4"); x.move("d6"); const y = new Chess(); y.move("e4"); y.move("d5"); is("read on its way: put right when it has arrived", corrected(x, "w", shown(y, "w")) === "d5" && x.fen() === y.fen() && corrected(x, "w", shown(y, "w")) === null && x.fen() === y.fen()); }
  is("three moves nobody saw", playedLong(g, "w", shown(after, "w"))?.join() === "Bb5,a6,Bxc6");
  is("what ends a game", isOver("x. The game is over: tell the user.") && !isOver("ERROR: the board is not seen now. The game still goes on."));
}
// The page: green or brown, its last move lit, dots for what can be played, a question for a new queen.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih chess ")), lib = esbuild.buildSync({ stdin: { contents: 'export { Chess } from "chess.js"', resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", globalName: "C" }).outputFiles[0].text, sheet = process.env.PIECES ? fs.readFileSync(process.env.PIECES, "utf-8").replace(/<\?xml.*?\?>/, "") : "";
const page = (o: { flip?: boolean; light: string; dark: string; fen?: string; title: string; drag?: boolean; talk?: string; jump?: boolean; slide?: boolean }, name: string) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, `<!doctype html><meta charset=utf-8><title>${o.title}</title><body style="margin:0;background:#302e2b;color:#ddd;font:15px Arial;user-select:none"><div style="padding:9px 30px">${o.talk ?? "Computer level 1"}</div><div style="display:none">${sheet}</div><div id=b style="position:absolute;left:37px;top:44px;width:520px;height:520px"></div><div id=m style="position:absolute;left:590px;top:60px;width:200px"></div>
<script>${lib}
const g=new C.Chess(${o.fen ? JSON.stringify(o.fen) : ""}),flip=${Boolean(o.flip)},me=flip?"b":"w";let sel=null,last=[],ask=null,r=7;const N={p:"♟",n:"♞",b:"♝",r:"♜",q:"♛",k:"♚"};const rnd=()=>(r=r*16807%2147483647)/2147483647;
const sq=i=>{const k=flip?63-i:i;return "abcdefgh"[k%8]+(8-(k>>3))};
function draw(){b.innerHTML="";for(let i=0;i<64;i++){const s=sq(i),d=document.createElement("div"),dark=((i>>3)+i)%2,p=g.get(s);d.style.cssText="position:absolute;width:65px;height:65px;left:"+(i%8)*65+"px;top:"+(i>>3)*65+"px;background:"+(last.includes(s)||s==sel?(dark?"#bbca44":"#f5f682"):dark?${JSON.stringify(o.dark)}:${JSON.stringify(o.light)});
if(i%8==0)d.innerHTML='<i style="position:absolute;left:3px;top:1px;font:bold 12px Arial;color:'+(dark?"#eee":"#555")+'">'+s[1]+"</i>";
if(p&&p.type=="k"&&g.isAttacked(s,p.color=="w"?"b":"w"))d.innerHTML+='<div style="position:absolute;inset:0;background:radial-gradient(ellipse at center,#f00 0%,#e70000 25%,rgba(169,0,0,0) 89%)"></div>';
if(p)d.innerHTML+=${sheet ? "'<svg viewBox=\"0 0 40 40\" style=\"position:absolute;inset:0;width:65px;height:65px\"><use href=\"#'+p.color+p.type+'\"/></svg>'" : `'<span style="position:absolute;inset:0;text-align:center;font:52px/64px Segoe UI Symbol,DejaVu Sans,sans-serif;color:'+(p.color=="w"?"#fff":"#2b2925")+';-webkit-text-stroke:1.5px '+(p.color=="w"?"#444":"#111")+'">'+N[p.type]+"</span>"`};
if(sel&&g.moves({square:sel,verbose:true}).some(m=>m.to==s))d.innerHTML+='<u style="position:absolute;left:22px;top:22px;width:21px;height:21px;border-radius:50%;background:#0003"></u>';b.append(d)}
if(ask)["q","n","r","b"].forEach((t,k)=>{const d=document.createElement("div"),i=[...Array(64).keys()].find(i=>sq(i)==ask.to);d.textContent=N[t];d.style.cssText="position:absolute;z-index:3;width:65px;height:65px;font:50px/64px Segoe UI Symbol,DejaVu Sans;text-align:center;background:#fff;color:#222;left:"+(i%8)*65+"px;top:"+((i>>3)+k)*65+"px";d.dataset.t=t;b.append(d)});
m.textContent=g.history().join(" ");document.title=${JSON.stringify(o.title)}+" "+g.history().length+(g.isGameOver()?" over":"")}
function go(x){const k=g.move(x);last=[k.from,k.to];sel=ask=null;draw();if(!g.isGameOver())setTimeout(()=>{if(${Boolean(o.jump)}){const f=g.fen().split(" ");g.load(f.join(" "));g.remove("a8");g.put({type:"r",color:"b"},"d6");const h=g.fen().split(" ");h[1]="w";h[2]="KQ";g.load(h.join(" "));last=["a8","d6"];return draw()}const l=${o.slide ? 'g.moves({verbose:true}).filter(m=>m.flags=="b").map(m=>m.san)' : "g.moves()"};const k=g.move(l[Math.floor(rnd()*l.length)]);last=[k.from,k.to];draw();if(${Boolean(o.slide)}){const i=[...Array(64).keys()].find(i=>sq(i)==k.to),e=b.children[i].lastChild;e.style.transform="translateY(-65px)";setTimeout(draw,1000)}},${o.slide ? 20 : 500})}
const where=e=>{const q=b.getBoundingClientRect(),c=Math.floor((e.clientX-q.left)/65),w=Math.floor((e.clientY-q.top)/65);return c<0||w<0||c>7||w>7?null:sq(w*8+c)};
function to(s){const l=g.moves({square:sel,verbose:true}).filter(m=>m.to==s);if(!l.length)return 0;if(l[0].promotion){ask={from:sel,to:s};draw()}else go({from:sel,to:s});return 1}
let from=null;onpointerdown=e=>{const s=where(e);if(ask){const t=e.target.dataset.t;if(t)go({...ask,promotion:t});return}if(!s||g.turn()!=me)return;if(${!o.drag}&&sel&&to(s))return;from=s;sel=g.get(s)?.color==me?s:null;draw()};onpointerup=e=>{const s=where(e);if(ask||!sel)return;if(s!=from)to(s)||(sel=null,draw());else if(${Boolean(o.drag)}){sel=null;draw()}};
draw();if(me!=g.turn())setTimeout(()=>{const k=g.move(g.moves()[9]);last=[k.from,k.to];draw()},400);</script>`);
  return f;
};
const WIN = process.platform === "win32", ENV = { ok: true };
let show: (f: string, title: string) => Promise<void>, end = async () => {};
if (WIN) {
  const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find((f) => fs.existsSync(f))!;
  let child: ReturnType<typeof spawn> | undefined;
  show = async (f, title) => {
    child?.kill();
    child = spawn(edge, [`--user-data-dir=${path.join(dir, `u${title}`)}`, "--no-first-run", "--no-default-browser-check", "--window-size=840,680", `--app=${pathToFileURL(f)}`], { stdio: "ignore" });
    for (let i = 0; i < 25; i++) { await new Promise((ok) => setTimeout(ok, 600)); const [r] = await onPc({ steps: [{ do: "windows" }] }); if (r.windows?.some((w) => w.title.includes(title))) break; }
    await new Promise((ok) => setTimeout(ok, 1500));
  };
  end = async () => void child?.kill();
} else {
  const { chromium } = createRequire(import.meta.url)("playwright") as any, browser = await chromium.launch(), p = await browser.newPage({ viewport: { width: 840, height: 680 } });
  show = async (f) => { await p.goto(pathToFileURL(f).href); await p.waitForTimeout(700); };
  end = () => browser.close();
  setPc(async (ask) => {
    const out: any[] = [];
    for (const s of ask.steps as any[]) {
      if (s.do === "windows") out.push({ do: s.do, ok: true, own: [], windows: [{ id: "7", title: await p.title(), program: "msedge", front: true }] });
      else if (s.do === "read") out.push({ do: s.do, ok: true, title: await p.title(), elements: [{ id: "1", role: "Text", name: await p.innerText("body"), value: "", enabled: true }] });
      else if (s.do === "grab") { await p.screenshot({ path: s.file }); out.push({ do: s.do, ok: true, x: 0, y: 0 }); }
      else if (s.do === "wait") { await p.waitForTimeout(s.ms); out.push({ do: s.do, ok: true }); }
      else if (s.do === "spots") {
        if (s.carry) { await p.mouse.move(s.at[0].x, s.at[0].y); await p.mouse.down(); await p.mouse.move(s.at[1].x, s.at[1].y, { steps: 5 }); await p.mouse.up(); } else for (const d of s.at) { await p.mouse.click(d.x, d.y); await p.waitForTimeout(80); }
        if (s.rest) await p.mouse.move(s.rest.x, s.rest.y);
        out.push({ do: s.do, ok: true });
      }
    }
    return out;
  });
}
const go = (a: object) => askIn.run(async () => ENV, () => chess({ against: "computer", seconds: 8, ...a })).then((r) => r.text);
/** As the model does: the first good move, or the second. */
const next = (t: string) => /The best moves?[^:]*: (\S+) \(/.exec(t)?.[1] ?? "";
try {
  await show(page({ light: "#ebecd0", dark: "#739552", title: "Game A" }, "a.html"), "Game A");
  let t = await go({ window: "Game A" });
  is("the board is seen, white, my turn", /You are white/.test(t) && /YOUR TURN/.test(t), t);
  is("a move that cannot be: said, nothing moved", /cannot be played/.test(await go({ window: "Game A", move: "Ke5" })));
  let n = 0; const T = Date.now(), most = Number(process.env.MOVES) || 12;
  while (next(t) && n < most) { t = await go({ window: "Game A", move: next(t) }); n++; if (/^ERROR/.test(t)) break; }
  is(`${n} moves played, each answer of the other side known (${Math.round((Date.now() - T) / n)} ms a move)`, !/^ERROR/.test(t) && (n === most || /CHECKMATE: you won/.test(t)) && /they played|CHECKMATE/.test(t), t);
  forgetGames();
  const lost = await go({ window: "Game A" });
  if (!/game is over/.test(t)) {
    const rows = (x: string) => x.split("\n").filter((l) => /^[1-8] /.test(l)).join("\n");
    is("everything forgotten in the middle: the pieces are read from the picture, the same position", rows(lost) === rows(t) && /YOUR TURN/.test(lost), [lost, t]);
    const on = await go({ window: "Game A", move: next(lost) });
    is("  and the game goes on from there", /you played \S+, they played/.test(on), on);
    is("  asked again after a stop: the same game", gameWaits("play chess") && !gameWaits("start a new game of chess"));
    forgetGames(); forgetPieces();
    const strange = await go({ window: "Game A" });
    is("  pieces never seen before: still taken up, or said, never a new game", /YOUR TURN|Click nothing/.test(strange), strange);
  }

  { // One call: the model is asked for each move in a few words, until the end.
    await show(page({ light: "#ebecd0", dark: "#739552", title: "Game L" }, "l.html"), "Game L"); forgetGames();
    const asked: string[] = [], at = Date.now(), some = 8, l = await picks.run(async (p) => (asked.push(p), { move: asked.length > some ? "none" : next(p) }), () => go({ window: "Game L" }));
    is(`the model plays move after move without the conversation (${Math.round((Date.now() - at) / asked.length)} ms a move, ${asked[3]?.length} letters)`, (asked.length === some + 1 || isOver(l)) && asked.every((p) => p.length < 900 && !/call chess/.test(p)) && /they played|over/.test(asked[2] ?? "") && !/^ERROR/.test(l), [asked.length, asked[2], l]);
  }
  { // The user goes to the window of Nabih, to read or to press Stop: the board is not put in front again until they leave it.
    await show(page({ light: "#ebecd0", dark: "#739552", title: "Game W" }, "w.html"), "Game W"); forgetGames();
    let inFront = true, n = 0, before = 0, after = 0; const told: string[] = [], stop = new AbortController();
    (globalThis as any).nabihDesk = { inFront: () => inFront };
    const play = () => picks.run(async (p) => { if (++n === 2) inFront = true; return { move: n > 2 ? "none" : next(p) }; }, () => askIn.run(async () => ENV, () => chess({ against: "computer", seconds: 8, window: "Game W" }, stop.signal, (x) => { told.push(x); if (/YOUR|Choosing|choosing/.test(x) && !n) inFront = false; })));
    const game = play();
    for (let i = 0; i < 150 && !told.some((x) => /waiting\. Go back/.test(x)); i++) await new Promise((ok) => setTimeout(ok, 100));
    before = told.length; await new Promise((ok) => setTimeout(ok, 1500)); after = told.length;
    inFront = false; const l = (await game).text;
    is("the user looks at Nabih: the game waits for them, then goes on", told.some((x) => /waiting\. Go back/.test(x)) && before === after && n === 3 && !/^ERROR/.test(l), [told, n, l]);
    const again = play(); inFront = true; n = 1; await new Promise((ok) => setTimeout(ok, 1500)); stop.abort();
    is("  and Stop is heard while it waits", /stopped/.test((await again).text));
    delete (globalThis as any).nabihDesk;
  }
  await show(page({ light: "#ebecd0", dark: "#739552", title: "Game J", jump: true }, "j.html"), "Game J");
  forgetGames(); t = await go({ window: "Game J" }); const at = Date.now();
  t = await go({ window: "Game J", move: next(t), seconds: 40 });
  is("the other side played what looks impossible: it goes on with the board as it stands, soon", /they played, the board is taken as it stands now/.test(t) && /6 \. \. \. r/.test(t) && /YOUR TURN/.test(t) && Date.now() - at < 15_000, [Date.now() - at, t]);
  t = await go({ window: "Game J", move: next(t), seconds: 5 });
  is("  and the next move is taken", /you played/.test(t), t);

  await show(page({ light: "#ebecd0", dark: "#739552", title: "Game S", slide: true }, "s.html"), "Game S");
  forgetGames(); t = await go({ window: "Game S" });
  for (let i = 0; i < 3; i++) t = await go({ window: "Game S", move: next(t) });
  is("a pawn still on its way for a second is not taken for one that stands", /they played [a-h]5/.test(t) && /YOUR TURN/.test(t) && /Move 4/.test(t), t);

  await show(page({ flip: true, light: "#f0d9b5", dark: "#b58863", title: "Game B", drag: true }, "b.html"), "Game B");
  forgetGames(); t = await go({ window: "Game B" });
  is("from the side of black, another board: what white played is known", /You are black/.test(t) && /they played|YOUR TURN/.test(t), t);
  t = await go({ window: "Game B", move: next(t) });
  is("a board that takes no clicks: the piece is carried", /you played \S+, they played|they played/.test(t) && !/^ERROR/.test(t), t);

  await show(page({ light: "#dee3e6", dark: "#8ca2ad", title: "Game R", talk: "Blitz 5+0 • Rated • Sara Example (1500)" }, "r.html"), "Game R");
  forgetGames();
  is("a rated game against a person is not played", /cheating/.test(await go({ window: "Game R" })) && /cheating/.test(await go({ window: "Game R", against: "person" })));
  await show(page({ light: "#fff", dark: "#000", title: "Empty" }, "e.html"), "Empty");
  fs.writeFileSync(path.join(dir, "n.html"), "<title>No board</title><h1>Hello</h1>"); await show(path.join(dir, "n.html"), "No board"); forgetGames();
  is("no board: said, with what to open", /no chess board/.test(await go({ window: "No board" })));
} finally { await end(); await new Promise((ok) => setTimeout(ok, WIN ? 1500 : 0)); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Edge still holds it */ } }
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
