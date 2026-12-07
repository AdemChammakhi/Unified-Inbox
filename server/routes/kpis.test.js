"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { kpiDashboard } = require("../utils/kpiDashboard");
const factsDb = require("../db/dashboardFacts");
const { recordStage } = require("../db/stageTiming");
const contacts = require("../db/contacts");
const users = require("../db/users");
const router = require("./powerbi");

const facts = {
  actualiseLe:"2026-06-30T23:15:00Z",
  dossiers:[
    {jour:"2026-07-01",agentId:"1",agent:"Agent A",n:2,etape:"Départ",statut:"Résolu",plateforme:"Facebook",campagne:"Été",gagne:true,terminal:true,repondu:true,rdv:true},
    {jour:"2026-06-25",agentId:"2",agent:"Agent B",n:3,etape:"Sans étape",statut:"Ouvert",plateforme:"WhatsApp",campagne:"Sans campagne",ouvert:true,sansEtape:true},
    {jour:"2026-06-24",agentId:"2",agent:"Agent B",n:7,etape:"Qualifié",statut:"En attente",plateforme:"Facebook",campagne:"Été",ouvert:true}
  ],
  appels:[
    {jour:"2026-07-01",agentId:"1",agent:"Agent A",n:2,chronometres:2,secondes:80,entrant:true,repondu:true,statut:"Répondu",canal:"Ligne 1"},
    {jour:"2026-07-01",agentId:"1",agent:"Agent A",n:1,chronometres:0,secondes:0,entrant:true,repondu:true,statut:"Répondu",canal:"Ligne 1"},
    {jour:"2026-06-25",agentId:"2",agent:"Agent B",n:1,chronometres:1,secondes:0,entrant:true,manque:true,statut:"Occupé",canal:"Ligne 2"},
    {jour:"2026-06-25",agentId:"2",agent:"Agent B",n:2,chronometres:2,secondes:10,entrant:false,sansReponse:true,statut:"Sans réponse",canal:"Ligne 2"}
  ],
  durees:[{jour:"2026-06-28",etape:"Qualifié",heures:3.5},{jour:"2026-06-28",etape:"Étape historique indéterminée",heures:1}]
};
test("prospect cohorts, stacked values, terminal and measured call rates share their denominators",()=>{
  const home=kpiDashboard(facts,"accueil",7);
  assert.equal(home.today,"2026-07-01");
  assert.deepEqual([home.n,home.repondus,home.sansReponse,home.sansEtape,home.rdv,home.gagnes],[5,2,3,3,2,2]);
  assert.deepEqual(home.evolution.map(r=>r.n),[3,0,0,0,0,0,2]);
  const p=kpiDashboard(facts,"prospects",7);
  assert.equal(p.evolution.rows.length,7);
  assert.deepEqual(p.terminaux.map(r=>r.count),[2,3]);
  assert.equal(p.plateformeStatut.rows.reduce((s,r)=>s+r.values.reduce((a,b)=>a+b),0),5);
  assert.equal(p.durees[0].count,3.5);
  const calls=kpiDashboard(facts,"appels",7);
  assert.deepEqual([calls.n,calls.repondus,calls.entrants,calls.manques,calls.sansReponse,calls.chronometres,calls.secondes],[6,3,4,1,2,5,90]);
  assert.equal(calls.evolution.at(-1).moyenne,40);
  const team=kpiDashboard(facts,"agents",7,"2");
  assert.deepEqual(team.agents.map(r=>[r.label,r.appels,r.prospects]),[["Agent B",3,3]]);
  assert.doesNotMatch(JSON.stringify(team),/Agent A/);
  assert.equal(factsDb.historicStage.get("En cours"),"Étape historique indéterminée");
  assert.equal(factsDb.historicStage.get("Dossier confirmé"),"Départ");
});
test("exact stage intervals close once even when two stages share a qualification",async t=>{
  let stored;
  t.mock.method(contacts,"readCustomField",async()=>stored);
  t.mock.method(contacts,"writeCustomField",async(_t,_id,_key,json)=>{stored=json;});
  const record=(previous,next,day)=>recordStage({}, {id:44,contactId:"test",previous,next,observedAt:new Date("2026-06-"+day+"T12:00:00Z")});
  await record(null,"reservation","01");
  await record("reservation","paiement","03");
  await record("paiement","paiement","03");
  await record("paiement","dossier_confirme","05");
  const list=JSON.parse(stored);
  assert.deepEqual(list.map(r=>r.stage),["reservation","paiement","dossier_confirme"]);
  assert.equal(list[0].end,list[1].start);
  assert.equal(list[1].end,list[2].start);
  assert.equal(list[2].end,undefined);
});
test("KPI dashboard requires an active CRM user and scopes named agents server-side",async t=>{
  const old=process.env.JWT_SECRET;
  process.env.JWT_SECRET="only-for-local-fixtures";
  t.after(()=>{if(old===undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET=old;});
  t.mock.method(factsDb,"readFacts",async()=>facts);
  t.mock.method(users,"findById",async role=>({_id:"1",role,isActive:role!=="disabled"}));
  const app=express(); app.use(express.json()); app.use("/api/powerbi",router);
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(p,role)=>fetch("http://127.0.0.1:"+server.address().port+"/api/powerbi/"+p,{
    headers:role ? {Authorization:"Bearer "+jwt.sign({id:role},process.env.JWT_SECRET)} : {}});
  assert.equal((await get("dashboard/indicateurs")).status,401);
  assert.equal((await get("dashboard/indicateurs","disabled")).status,401);
  assert.equal((await get("dashboard/indicateurs?page=unknown","manager")).status,400);
  assert.equal((await get("dashboard/indicateurs?periode=10","manager")).status,400);
  const own=await get("dashboard/indicateurs?page=agents","marketing");
  assert.equal(own.status,200);
  assert.equal(own.headers.get("cache-control"),"private, no-store");
  assert.doesNotMatch(await own.text(),/Agent B/);
  assert.match(await (await get("dashboard/indicateurs?page=agents","admin")).text(),/Agent B/);
  assert.doesNotMatch(await (await get("dashboard/indicateurs?page=accueil","marketing")).text(),/Agent B/);
  const download=(items,role)=>fetch("http://127.0.0.1:"+server.address().port+"/api/powerbi/dashboard/export/csv",{
    method:"POST",headers:{"Content-Type":"application/json",...(role && {Authorization:"Bearer "+jwt.sign({id:role},process.env.JWT_SECRET)})},
    body:JSON.stringify({items})});
  assert.equal((await download(["agents.synthese"])).status,401);
  assert.equal((await download(["agents.synthese"],"disabled")).status,401);
  assert.equal((await download(["satisfaction.equipe"],"marketing")).status,400);
  const csv=await download(["agents.synthese"],"marketing");
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-type"),/text\/csv/);
  assert.match(csv.headers.get("content-disposition"),/attachment/);
  assert.equal(csv.headers.get("cache-control"),"private, no-store");
  assert.doesNotMatch(await csv.text(),/Agent B/);
  assert.match(await (await download(["agents.synthese"],"admin")).text(),/Agent B/);
});
