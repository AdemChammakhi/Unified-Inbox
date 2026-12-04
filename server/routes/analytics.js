const express = require("express");
const router = express.Router();
const { db, at } = require("../db/sql");
const { isPlaceholderName } = require("../db/contacts");
const conversations = require("../db/conversations");
const { protect, authorize } = require("../middleware/auth");

// Counts of "clients" are distinct customers who wrote: one conversation per
// customer per platform (server/db/conversations.js), over incoming messages
// by the time they were SENT (sent_*), never stored (created_*): opening an
// old thread syncs its history from Graph today, and must not count it as
// today's clients (decisions.md open item 4, closed by D14; the MongoDB
// version made the same change in PR #20).

/** WHERE fragment: a message sent at or after the @<prefix>_date/_time pair. */
const sentSince = (prefix) =>
  `(m.sent_date > @${prefix}_date OR (m.sent_date = @${prefix}_date AND m.sent_time >= @${prefix}_time))`;

async function distinctClientsSince(prefix, params) {
  return db.scalar(
    `SELECT COUNT(DISTINCT m.conversation_id) FROM dbo.message m
     WHERE m.sender_type = N'contact' AND ${sentSince(prefix)}`,
    params,
  );
}

async function clientsByPlatform(params) {
  return (
    await db.query(
      `SELECT _id = c.platform, count = COUNT(DISTINCT m.conversation_id)
       FROM dbo.message m JOIN dbo.conversations c ON c.conversation_id = m.conversation_id
       WHERE m.sender_type = N'contact' AND ${sentSince("since")}
       GROUP BY c.platform
       ORDER BY count DESC`,
      params,
    )
  ).rows;
}

function windows(range) {
  const now = new Date();
  const since = new Date(now - range * 24 * 60 * 60 * 1000);
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const weekStart = new Date(now - 7 * 24 * 60 * 60 * 1000);
  return {
    ...at("since", since),
    ...at("today", todayStart),
    ...at("week", weekStart),
  };
}

// GET /api/analytics/summary?range=7  (range: 1, 7, 30)
router.get(
  "/summary",
  protect,
  authorize("admin", "manager"),
  async (req, res) => {
    try {
      const range = parseInt(req.query.range) || 7;
      const params = windows(range);

      const [
        totalInRange,
        todayCount,
        weekCount,
        byPlatform,
        dailySeries,
        activeAgentCount,
      ] = await Promise.all([
        // Distinct clients in range (1 per customer, not per message)
        distinctClientsSince("since", params),
        // Distinct clients today
        distinctClientsSince("today", params),
        // Distinct clients this week
        distinctClientsSince("week", params),
        // Distinct clients by platform
        clientsByPlatform(params),
        // Daily series — distinct clients per day per platform
        db
          .query(
            `SELECT date = CONVERT(char(10), m.sent_date, 23), c.platform,
                    count = COUNT(DISTINCT m.conversation_id)
             FROM dbo.message m JOIN dbo.conversations c ON c.conversation_id = m.conversation_id
             WHERE m.sender_type = N'contact' AND ${sentSince("since")}
             GROUP BY m.sent_date, c.platform
             ORDER BY m.sent_date`,
            params,
          )
          .then((r) => r.rows),
        // Active agents (have locks)
        db.scalar(
          `SELECT COUNT(DISTINCT locked_by_user_id) FROM dbo.conversations
           WHERE locked_by_user_id IS NOT NULL AND deleted_date IS NULL`,
        ),
      ]);

      // Reshape daily series into chart-friendly format
      const dateMap = {};
      for (const row of dailySeries) {
        const { date, platform } = row;
        if (!dateMap[date]) dateMap[date] = { date };
        dateMap[date][platform] = row.count;
      }
      const dailyData = Object.values(dateMap)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((day) => {
          const total = Object.entries(day)
            .filter(([k]) => k !== "date")
            .reduce((sum, [, v]) => sum + v, 0);
          return { ...day, total };
        });

      return res.json({
        totalInRange: totalInRange || 0,
        todayCount: todayCount || 0,
        weekCount: weekCount || 0,
        byPlatform,
        dailyData,
        activeAgentCount: activeAgentCount || 0,
      });
    } catch (err) {
      console.error("Analytics error:", err.message);
      return res.status(500).json({ message: "Analytics failed" });
    }
  },
);

// GET /api/analytics/agents — agent reply leaderboard
router.get(
  "/agents",
  protect,
  authorize("admin", "manager"),
  async (req, res) => {
    try {
      // Count outgoing messages per agent (sender_user_id, set when a reply
      // is sent from the CRM)
      const rows = (
        await db.query(
          `SELECT u.user_id, u.first_name, u.last_name, u.role, replies = COUNT(*)
           FROM dbo.message m JOIN dbo.users u ON u.user_id = m.sender_user_id
           WHERE m.sender_type <> N'contact'
           GROUP BY u.user_id, u.first_name, u.last_name, u.role
           ORDER BY replies DESC`,
        )
      ).rows;

      return res.json({
        agents: rows.map((r) => ({
          agentId: String(r.user_id),
          name: `${r.first_name} ${r.last_name}`,
          role: r.role,
          replies: r.replies,
        })),
      });
    } catch (err) {
      console.error("Agents analytics error:", err.message);
      return res.status(500).json({ message: "Agent analytics failed" });
    }
  },
);

// GET /api/analytics/appointments?range=30
// The RDV agenda: how many appointments were booked, how they are split
// between still-upcoming and already-past, and the next ones in order.
// `range` scopes the *booked in* count (when the dossier was last edited);
// the upcoming list is not range-bound — an appointment three months out
// still matters today.
router.get("/appointments", protect, async (req, res) => {
  try {
    const range = Number.parseInt(req.query.range, 10) || 30;
    const offset = Number(req.query.offset ?? 0);
    const limit = Number(req.query.limit ?? 50);
    const period = req.query.period || "upcoming";
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647 ||
        !Number.isInteger(limit) || limit < 1 || limit > 100 ||
        !["upcoming", "today", "week"].includes(period)) {
      return res.status(400).json({ message: "Paramètres d’agenda invalides." });
    }
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    // The form and list display local time in the browser. Accept its next
    // midnight so the “today” count also works when the server runs in UTC.
    const dayEnd = new Date(req.query.dayEnd);
    const day = 86400000;
    const params = {
      ...at("since", new Date(now.getTime() - range * day)), ...at("now", now),
      ...at("tomorrow", dayEnd > now && dayEnd - now <= 26 * 3600000 ? dayEnd : tomorrow),
      ...at("week", new Date(now.getTime() + 7 * day)),
      key: conversations.DOSSIER_FIELD, offset, limit,
    };
    const rdv = "dbo.fn_DateTimeCombine(c.appointment_date, c.appointment_time)";
    // Compare the stored date/time pair directly. Imported date-only appointments
    // fall at midnight, the same convention as fn_DateTimeCombine in the SELECT.
    const time = "ISNULL(c.appointment_time, CAST('00:00' AS time(0)))";
    const upcomingFrom = `(c.appointment_date > @now_date OR (c.appointment_date = @now_date AND ${time} >= @now_time))`;
    const before = (prefix) => `(c.appointment_date < @${prefix}_date OR (c.appointment_date = @${prefix}_date AND ${time} < @${prefix}_time))`;
    const beforeTomorrow = before("tomorrow");
    const beforeWeek = before("week");
    let where = "c.appointment_date IS NOT NULL AND c.deleted_date IS NULL";
    if (req.user.role === "marketing") {
      params.agentId = Number(req.user._id);
      where += " AND COALESCE(c.locked_by_user_id, c.assigned_to_user_id, c.classified_by_user_id) = @agentId";
    }
    const until = period === "today" ? " AND " + beforeTomorrow : period === "week" ? " AND " + beforeWeek : "";
    const [counts, page] = await Promise.all([
      db.one(
        `SELECT total = COUNT(*),
            bookedInRange = COUNT(CASE WHEN c.classified_date > @since_date OR
              (c.classified_date = @since_date AND c.classified_time >= @since_time) THEN 1 END),
            upcomingCount = COUNT(CASE WHEN ${upcomingFrom} THEN 1 END),
            todayCount = COUNT(CASE WHEN ${upcomingFrom} AND ${beforeTomorrow} THEN 1 END),
            next7DaysCount = COUNT(CASE WHEN ${upcomingFrom} AND ${beforeWeek} THEN 1 END)
         FROM dbo.conversations c WHERE ${where}`, params),
      req.query.countsOnly === "1" ? { rows: [] } : db.query(
        `SELECT c.platform, c.external_id, c.participant_external_id, c.participant_name,
                appointment_at = ${rdv}, u.first_name, u.last_name, extras_json = f.field_value
         FROM dbo.conversations c
         LEFT JOIN dbo.users u ON u.user_id = c.classified_by_user_id
         LEFT JOIN dbo.contact_custom_fields f ON f.contact_id = c.contact_id AND f.field_key = @key
         WHERE ${where} AND ${upcomingFrom}${until}
         ORDER BY c.appointment_date, c.appointment_time, c.conversation_id
         OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`, params),
    ]);

    // The agenda is useless without a name: the customer's, from their
    // conversation, else a readable fallback. Where the RDV takes place and
    // who receives the customer come from the contact's "dossier" field.
    const upcoming = page.rows.map((d) => {
      const key = d.participant_external_id || d.external_id;
      const x = conversations.parseExtras(d.extras_json);
      return {
        conversationId: key,
        platform: conversations.apiPlatform(d.platform),
        name: !isPlaceholderName(d.participant_name, key)
          ? d.participant_name
          : d.platform === "whatsapp"
            ? `+${key}`
            : `Client ${String(key).slice(-4)}`,
        appointmentAt: d.appointment_at,
        place: x.appointmentPlace || "",
        agency: x.appointmentAgencyName || "",
        agencyId: x.appointmentAgencyId || "",
        agent: x.appointmentAgent || "",
        bookedBy: d.first_name
          ? `${d.first_name || ""} ${d.last_name || ""}`.trim()
          : null,
      };
    });

    return res.json({
      range,
      total: counts?.total || 0,
      bookedInRange: counts?.bookedInRange || 0,
      upcomingCount: counts.upcomingCount,
      todayCount: counts.todayCount,
      next7DaysCount: counts.next7DaysCount,
      pastCount: counts.total - counts.upcomingCount,
      upcoming,
    });
  } catch (err) {
    console.error("Appointments analytics error:", err.message);
    return res.status(500).json({ message: "Failed to load appointments" });
  }
});

// GET /api/analytics/ad-attribution?range=30
// Which ads conversations come from. The ad a customer tapped is recorded
// once, on their conversation (dbo.campaigns + conversations.campaign_id,
// decision E14); the per-message ad context MongoDB kept is not stored
// (decision D3). So an ad counts the conversations attributed to it that
// received a customer message in the range, and each counts as one
// attributed message; totalMessages is every incoming message of those
// conversations in the range.
router.get("/ad-attribution", protect, async (req, res) => {
  try {
    const range = parseInt(req.query.range) || 30;
    const since = new Date(Date.now() - range * 24 * 60 * 60 * 1000);

    const rows = (
      await db.query(
        `WITH active AS (
           SELECT c.campaign_id, c.conversation_id, c.platform,
                  n = COUNT(*), last_at = MAX(dbo.fn_DateTimeCombine(m.sent_date, m.sent_time))
           FROM dbo.conversations c
           JOIN dbo.message m ON m.conversation_id = c.conversation_id
           WHERE c.campaign_id IS NOT NULL AND c.deleted_date IS NULL
             AND m.sender_type = N'contact' AND ${sentSince("since")}
           GROUP BY c.campaign_id, c.conversation_id, c.platform
         )
         SELECT TOP (50) k.campaign_id, k.external_id, k.title, k.permalink,
                conversations = COUNT(*), total_messages = SUM(a.n), last_at = MAX(a.last_at),
                platforms = (SELECT STRING_AGG(p.platform, N',')
                             FROM (SELECT DISTINCT x.platform FROM active x WHERE x.campaign_id = k.campaign_id) p)
         FROM dbo.campaigns k
         JOIN active a ON a.campaign_id = k.campaign_id
         GROUP BY k.campaign_id, k.external_id, k.title, k.permalink
         ORDER BY last_at DESC`,
        at("since", since),
      )
    ).rows;

    const ads = rows
      .map((a) => ({
        key: a.external_id,
        title: a.title || "(untitled ad)",
        kind: "ad",
        photoUrl: null,
        url: a.permalink || null,
        platforms: String(a.platforms || "")
          .split(",")
          .filter(Boolean)
          .map(conversations.apiPlatform),
        conversations: Number(a.conversations) || 0,
        attributedMessages: Number(a.conversations) || 0,
        totalMessages: Number(a.total_messages) || 0,
        lastAt: a.last_at,
      }))
      .sort((x, y) => y.conversations - x.conversations || y.totalMessages - x.totalMessages);

    return res.json({ range, ads });
  } catch (err) {
    console.error("Ad attribution error:", err.message);
    return res.status(500).json({ message: "Ad attribution failed" });
  }
});

// GET /api/analytics/marketing-summary — for agents
router.get("/marketing-summary", protect, async (req, res) => {
  try {
    const range = parseInt(req.query.range) || 7;
    const params = windows(range);

    const [rangeCount, todayCount, weekCount, byPlatform, recentRows] =
      await Promise.all([
        // Distinct clients in selected range
        distinctClientsSince("since", params),
        // Distinct clients today
        distinctClientsSince("today", params),
        // Distinct clients this week
        distinctClientsSince("week", params),
        // Distinct clients by platform in selected range
        clientsByPlatform(params),
        db
          .query(
            `SELECT TOP (5) m.message_id, c.platform, c.participant_name, m.content,
                    customer_key = COALESCE(c.participant_external_id, c.external_id),
                    sent_at = dbo.fn_DateTimeCombine(m.sent_date, m.sent_time)
             FROM dbo.message m JOIN dbo.conversations c ON c.conversation_id = m.conversation_id
             WHERE m.sender_type = N'contact'
             ORDER BY m.sent_date DESC, m.sent_time DESC, m.message_id DESC`,
          )
          .then((r) => r.rows),
      ]);

    // An unresolved name reads "User 1234", as in the inbox lists
    const recentMessages = recentRows.map((m) => ({
      _id: String(m.message_id),
      platform: m.platform,
      senderName: isPlaceholderName(m.participant_name, m.customer_key)
        ? `User ${String(m.customer_key).slice(-4)}`
        : m.participant_name,
      content: m.content || "",
      // The dashboard reads createdAt; it gets the time the message was sent
      createdAt: m.sent_at,
    }));

    return res.json({
      rangeCount: rangeCount || 0,
      todayCount: todayCount || 0,
      weekCount: weekCount || 0,
      byPlatform,
      recentMessages,
    });
  } catch (err) {
    console.error("Marketing summary error:", err.message);
    return res.status(500).json({ message: "Marketing analytics failed" });
  }
});

module.exports = router;
