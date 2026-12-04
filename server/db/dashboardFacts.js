"use strict";

const { db } = require("./sql");
const { stageOf } = require("./reference");
const { STAGE_LABEL, ETAPES, QUALIFICATIONS, stageOfPair } = require("../constants/pipeline");

const platforms = { facebook: "Facebook", instagram: "Instagram", whatsapp: "WhatsApp", email: "E-mail", call: "Téléphone", tiktok: "TikTok" };
const statuses = { open: "Ouvert", pending: "En attente", resolved: "Résolu" };
const callStatuses = { ANSWERED: "Répondu", "NO ANSWER": "Sans réponse", BUSY: "Occupé" };
const unknownStage = "Étape historique indéterminée";
const historicStage = new Map(QUALIFICATIONS.map(q => {
  const possible = new Set(ETAPES.map(e => stageOfPair(e.key, q.key)));
  return [q.label, possible.size === 1 ? STAGE_LABEL[[...possible][0]] : unknownStage];
}));

// Use the warehouse's prospect flags against the operational tables, so CRM
// users can see work recorded since the overnight ETL. One dossier per channel.
const prospectSql = `
WITH messages AS (
  SELECT conversation_id, agent_replied = MAX(CASE WHEN sender_type = N'agent' THEN 1 ELSE 0 END)
  FROM dbo.message GROUP BY conversation_id
), answered_calls AS (
  SELECT DISTINCT conversation_id FROM dbo.call_log WHERE is_answered_flag = 1
), dossiers AS (
  SELECT jour = CONVERT(char(10), DATEADD(hour, 1, dbo.fn_DateTimeCombine(c.created_date, c.created_time)), 23),
    c.platform, c.status, c.classification_id, c.qualification_id,
    agentId = u.user_id, agent = NULLIF(TRIM(CONCAT(u.first_name, N' ', u.last_name)), N''),
    campagne = COALESCE(NULLIF(TRIM(k.title), N''), N'Sans campagne'),
    sansEtape = CASE WHEN c.classified_date IS NULL OR c.classification_id IS NULL THEN 1 ELSE 0 END,
    repondu = CASE WHEN m.agent_replied = 1 OR a.conversation_id IS NOT NULL OR
      (c.external_id LIKE N'IMPORT-%' AND m.conversation_id IS NULL AND c.classified_date IS NOT NULL) THEN 1 ELSE 0 END,
    rdv = CASE WHEN c.appointment_date IS NOT NULL AND c.appointment_date <> '19000101' THEN 1 ELSE 0 END,
    gagne = CASE WHEN q.qualification_group = N'Gagné' THEN 1 ELSE 0 END,
    terminal = COALESCE(q.is_terminal, 0)
  FROM dbo.conversations c
  LEFT JOIN messages m ON m.conversation_id = c.conversation_id
  LEFT JOIN answered_calls a ON a.conversation_id = c.conversation_id
  LEFT JOIN dbo.campaigns k ON k.campaign_id = c.campaign_id
  LEFT JOIN dbo.qualifications q ON q.qualification_id = c.qualification_id
  LEFT JOIN dbo.users u ON u.user_id = COALESCE(c.assigned_to_user_id, c.locked_by_user_id)
  WHERE c.deleted_date IS NULL
)
SELECT jour, platform, status, classification_id, qualification_id, agentId, agent, campagne,
       sansEtape, repondu, rdv, gagne, terminal, n = COUNT(*)
FROM dossiers GROUP BY jour, platform, status, classification_id, qualification_id, agentId, agent, campagne,
       sansEtape, repondu, rdv, gagne, terminal`;

// An extension identifies the operator at the time of the call. CRM manual
// entries have no measured duration and older entries may have no operator.
const callSql = `
WITH logs AS (
  SELECT jour = CONVERT(char(10), DATEADD(hour, 1, dt.called_at), 23),
    canal = COALESCE(NULLIF(TRIM(ch.name), N''), N'Canal inconnu'), l.direction, l.call_status,
    agentId = u.user_id, agent = NULLIF(TRIM(CONCAT(u.first_name, N' ', u.last_name)), N''),
    duree = CASE WHEN l.duration_seconds >= 0 AND NOT (l.source_channel = N'crm' AND l.duration_seconds = 0)
                 THEN CONVERT(bigint, l.duration_seconds) END
  FROM dbo.call_log l
  LEFT JOIN dbo.channels ch ON ch.channel_id = l.channel_id
  LEFT JOIN dbo.channel_call_config cfg ON cfg.channel_id = l.channel_id
  CROSS APPLY (SELECT called_at = dbo.fn_DateTimeCombine(l.call_date,l.call_time),
    leg = CASE WHEN l.direction = N'outbound' THEN l.src_channel_ref ELSE l.dst_channel_ref END) dt
  OUTER APPLY (
    SELECT TOP 1 ea.user_id FROM dbo.extension_agents ea
    WHERE ea.extension_number = CASE WHEN dt.leg LIKE N'SIP/%-%'
      THEN SUBSTRING(dt.leg, 5, NULLIF(CHARINDEX(N'-',dt.leg,5),0)-5) END
      AND dt.called_at >= dbo.fn_DateTimeCombine(ea.valid_from_date, ea.valid_from_time)
      AND (ea.valid_to_date IS NULL OR dt.called_at < dbo.fn_DateTimeCombine(ea.valid_to_date,ea.valid_to_time))
    ORDER BY ea.valid_from_date DESC, ea.valid_from_time DESC, ea.extension_agent_id DESC
  ) assigned_ext
  LEFT JOIN dbo.users u ON u.user_id = COALESCE(
    CASE WHEN l.source_channel = N'crm' AND l.dst_channel_ref LIKE N'CRM-USER/%'
         THEN TRY_CONVERT(int,SUBSTRING(l.dst_channel_ref,10,50)) END, assigned_ext.user_id, cfg.default_agent_user_id)
)
SELECT jour,canal,direction,call_status,agentId,agent,n=COUNT(*),chronometres=COUNT(duree),
       secondes=COALESCE(SUM(duree),0)
FROM logs GROUP BY jour,canal,direction,call_status,agentId,agent`;

// Older history stores the qualification alone. After exact stage tracking
// starts for a dossier, only the portion before its first anchor is eligible
// for historical reconstruction. Open intervals have no measured exit.
const timingSql = `
WITH dossiers AS (
  SELECT c.conversation_id, f.field_value AS exacts
  FROM dbo.conversations c LEFT JOIN dbo.contact_custom_fields f
    ON f.contact_id=c.contact_id AND f.field_key=CONCAT(N'stage-timing-',c.conversation_id)
  WHERE c.deleted_date IS NULL
), changes AS (
  SELECT h.conversation_id,h.qualification_id,entree=dt.t,
    sortie=LEAD(dt.t) OVER (PARTITION BY h.conversation_id ORDER BY dt.t,h.history_id)
  FROM dbo.conversation_qualification_history h
  CROSS APPLY (SELECT t=dbo.fn_DateTimeCombine(h.changed_date,h.changed_time)) dt
), spans AS (
  SELECT etape=CAST(NULL AS nvarchar(100)), qualification=q.label, h.entree, b.sortie
  FROM changes h JOIN dossiers d ON d.conversation_id=h.conversation_id
  JOIN dbo.qualifications q ON q.qualification_id=h.qualification_id
  CROSS APPLY (SELECT ancre=TRY_CONVERT(datetime2(3),JSON_VALUE(d.exacts,'$[0].start'),127)) a
  CROSS APPLY (SELECT sortie=CASE WHEN a.ancre < h.sortie THEN a.ancre ELSE h.sortie END) b
  WHERE h.sortie IS NOT NULL AND h.entree < b.sortie
  UNION ALL
  SELECT e.etape,NULL,e.entree,e.sortie FROM dossiers d
  CROSS APPLY OPENJSON(d.exacts) WITH (etape nvarchar(100) '$.stage',
      entree datetime2(3) '$.start', sortie datetime2(3) '$.end') e
  WHERE e.sortie > e.entree
)
SELECT jour=CONVERT(char(10),DATEADD(hour,1,sortie),23),etape,qualification,
       secondes=SUM(DATEDIFF_BIG(second,entree,sortie))
FROM spans GROUP BY CONVERT(char(10),DATEADD(hour,1,sortie),23),etape,qualification`;

let cached;
let pending;
async function loadFacts() {
  const [prospects, calls, timings] = await Promise.all([db.query(prospectSql), db.query(callSql), db.query(timingSql)]);
  // Keep namesakes distinct in the charts and in the Power BI agent dimension.
  const nameIds = new Map();
  for (const r of [...prospects.rows, ...calls.rows]) {
    if (!r.agent) continue;
    if (!nameIds.has(r.agent)) nameIds.set(r.agent, new Set());
    nameIds.get(r.agent).add(r.agentId);
  }
  const agent = r => ({
    agentId: r.agentId == null ? "" : String(r.agentId),
    agent: nameIds.get(r.agent)?.size > 1 ? r.agent + " (n° " + r.agentId + ")" : r.agent || "Non attribué"
  });
  return {
    actualiseLe: new Date().toISOString(),
    dossiers: prospects.rows.map(r => ({
      jour: r.jour, plateforme: platforms[r.platform] || "Autre", statut: statuses[r.status] || "Inconnu",
      etape: r.sansEtape ? "Sans étape" : STAGE_LABEL[stageOf(r.classification_id, r.qualification_id)],
      campagne: r.campagne, ...agent(r), sansEtape: !!r.sansEtape, repondu: !!r.repondu, rdv: !!r.rdv,
      gagne: !!r.gagne, terminal: !!r.terminal, ouvert: !r.terminal && r.status !== "resolved", n: r.n
    })),
    appels: calls.rows.map(r => ({
      jour: r.jour, canal: r.canal, statut: callStatuses[r.call_status] || "Inconnu", ...agent(r),
      entrant: r.direction === "inbound", repondu: r.call_status === "ANSWERED",
      manque: r.direction === "inbound" && r.call_status !== "ANSWERED", sansReponse: r.call_status === "NO ANSWER",
      n: r.n, chronometres: r.chronometres, secondes: Number(r.secondes)
    })),
    durees: timings.rows.map(r => ({ jour: r.jour, etape: STAGE_LABEL[r.etape] || historicStage.get(r.qualification) || unknownStage,
      heures: Number(r.secondes) / 3600 }))
  };
}

function readFacts() {
  if (cached && Date.now() - Date.parse(cached.actualiseLe) < 60000) return Promise.resolve(cached);
  if (!pending) pending = loadFacts().then(data => (cached = data)).finally(() => { pending = null; });
  return pending;
}

module.exports = { readFacts, historicStage };
