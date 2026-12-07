"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { catalog, parseOptions, kpiCsv } = require("./kpiCsv");

const facts = { actualiseLe:"2026-12-07T09:00:00Z", durees:[], dossiers:[], appels:[] };
const dossier = { jour:"2026-12-01", n:2, agentId:"1", agent:"Premier", campagne:'Pub; "Omra"', plateforme:"Facebook",
  statut:"Ouverte", etape:"Qualifié", repondu:true, ouvert:true };
const call = { jour:"2026-12-01", n:3, agentId:"1", agent:"Premier", canal:"Téléphone", statut:"Répondu", entrant:true,
  repondu:true, manque:false, sansReponse:false, chronometres:0, secondes:0 };

test("all 33 dashboard visuals are selectable and exportable together with empty facts", () => {
  const keys=catalog(true).filter(g=>g.id!=="satisfaction").flatMap(g=>g.items.map(i=>i.id));
  assert.equal(keys.length,33);
  const file=kpiCsv(parseOptions({items:keys},true),facts,null,null);
  assert.ok(file.startsWith("\uFEFFRubrique;Indicateur"));
  for (const row of catalog(true).slice(0,4)) for (const item of row.items) {
    assert.ok(file.includes(row.label+";"+item.label+";"),item.id);
  }
  assert.match(file,/Durée moyenne des appels;Indicateur;;;;;s;/);
  assert.match(file,/Total appels;Indicateur;;;;0;nombre;/);
});

test("snapshot, custom inclusive dates, delimiters, rates and agent scope match the dashboards", () => {
  const old={...dossier,jour:"2026-11-30",n:80};
  const privateRow={...dossier, agentId:"2", agent:"Autre commercial", n:1, repondu:false, campagne:" =campagne"};
  const snapshot={...facts, dossiers:[dossier,old,privateRow], appels:[call]};
  const options=parseOptions({items:["accueil.total","accueil.campagnes","accueil.taux-reponse","agents.synthese"],
    periode:"dates",debut:"2026-12-01",fin:"2026-12-01",tendances:true},false);
  const file=kpiCsv(options,snapshot,null,"1");
  assert.match(file,/Total prospects;Indicateur;;;;3;nombre;2026-12-01;2026-12-01/);
  assert.match(file,/Total prospects;Tendance;;;2026-12-01;3;/);
  assert.ok(file.includes('"Pub; ""Omra"""'));
  assert.ok(file.includes("' =campagne"));
  assert.ok(file.includes(";66,666667;%;"));
  assert.match(file,/Premier;Appels répondus;;3;/);
  assert.doesNotMatch(file,/Autre commercial/);
  const comma=kpiCsv({...options,separator:","},snapshot,null,"1");
  assert.ok(comma.includes(",66.666667,%,"));
  assert.throws(()=>parseOptions({items:["satisfaction.equipe"]},false));
  assert.throws(()=>parseOptions({items:["accueil.total"],periode:"dates",debut:"2026-02-29",fin:"2026-03-01"},true));
  assert.throws(()=>parseOptions({items:[],separateur:","},true));
});
