import express from "express";
const app = express();
app.use(express.static("public"));

const KEY = process.env.API_FOOTBALL_KEY;
const SEASON = Number(process.env.SEASON || 2026);
const BASE = "https://v3.football.api-sports.io";

async function api(path) {
  if (!KEY) throw new Error("Server API key is not configured.");
  const r = await fetch(BASE + path, { headers: { "x-apisports-key": KEY } });
  if (!r.ok) throw new Error("Football API HTTP " + r.status);
  const j = await r.json();
  if (j.errors && Object.keys(j.errors).length) throw new Error(JSON.stringify(j.errors));
  return j.response || [];
}
app.get("/api/fixtures", async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!from || !to) return res.status(400).json({ error: "from and to dates are required" });
    const fs = await api(`/fixtures?league=39&season=${SEASON}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&timezone=Asia%2FSingapore`);
    res.json(fs.map(f => ({ id:f.fixture.id, date:f.fixture.date, status:f.fixture.status.short,
      home:f.teams.home.name, away:f.teams.away.name })));
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.get("/api/predict/:id", async (req, res) => {
  try {
    const fs = await api(`/fixtures?id=${encodeURIComponent(req.params.id)}`);
    if (!fs.length) return res.status(404).json({error:"Fixture not found"});
    const f = fs[0], league = f.league.id, season = f.league.season;
    const [hs, as] = await Promise.all([
      api(`/teams/statistics?league=${league}&season=${season}&team=${f.teams.home.id}`),
      api(`/teams/statistics?league=${league}&season=${season}&team=${f.teams.away.id}`)
    ]);
    const h = Array.isArray(hs) ? hs[0] : hs;
    const a = Array.isArray(as) ? as[0] : as;
    const num = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
    const lh = Math.max(.15, Math.min(4.2, (num(h?.goals?.for?.average?.home,1.4)+num(a?.goals?.against?.average?.away,1.3))/2*1.10));
    const la = Math.max(.15, Math.min(4.2, (num(a?.goals?.for?.average?.away,1.2)+num(h?.goals?.against?.average?.home,1.2))/2));
    const fact = n => n < 2 ? 1 : n*fact(n-1);
    const p = (l,k) => Math.exp(-l)*Math.pow(l,k)/fact(k);
    const matrix=[];
    for(let x=0;x<=7;x++) for(let y=0;y<=7;y++) matrix.push({home:x,away:y,p:p(lh,x)*p(la,y)});
    const total=matrix.reduce((s,v)=>s+v.p,0);
    const norm=matrix.map(v=>({...v,p:v.p/total})).sort((x,y)=>y.p-x.p);
    const sum=fn=>norm.filter(fn).reduce((s,v)=>s+v.p,0);
    res.json({home:f.teams.home.name,away:f.teams.away.name,xg:[lh,la],
      top:norm.slice(0,3).map(v=>({score:`${v.home}-${v.away}`,probability:v.p})),
      homeWin:sum(v=>v.home>v.away),draw:sum(v=>v.home===v.away),awayWin:sum(v=>v.home<v.away),
      over25:sum(v=>v.home+v.away>=3),btts:sum(v=>v.home>0&&v.away>0)});
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.get("/api/health", (_,res)=>res.json({ok:true}));
const port=process.env.PORT||3000;
app.listen(port,()=>console.log("Bot listening on "+port));
