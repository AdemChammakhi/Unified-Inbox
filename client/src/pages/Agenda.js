import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout";
import { AppointmentList } from "../components/AppointmentsPanel";
import RdvForm from "../components/RdvForm";
import { useAuth } from "../context/AuthContext";
import { appointmentsUrl } from "../utils/appointments";

const PERIODS = [
  { key: "upcoming", label: "Tous les rendez-vous à venir", count: "upcomingCount" },
  { key: "today", label: "Restants aujourd’hui", count: "todayCount" },
  { key: "week", label: "Dans les 7 prochains jours", count: "next7DaysCount" },
];
const PAGE_SIZE = 25;

export default function Agenda() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [period, setPeriod] = useState(PERIODS[0]);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const query = useQuery({
    queryKey: ["agenda", user._id, user.role, period.key, page],
    queryFn: async ({ signal }) => {
      const { data } = await axios.get(appointmentsUrl({ period: period.key, offset: page * PAGE_SIZE, limit: PAGE_SIZE }), {
        signal, headers: { Authorization: "Bearer " + user.token },
      });
      return data;
    },
    // Totals describe every period; keep them visible while the new page loads.
    placeholderData: previous => previous && { ...previous, upcoming: [] },
    refetchOnMount: "always",
    refetchInterval: editing ? false : 60000,
  });
  const { data } = query;
  const loadingPage = query.isLoading || query.isPlaceholderData;
  const total = data?.[period.count] ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  useEffect(() => {
    if (data && !loadingPage && page > lastPage) setPage(lastPage);
  }, [data, loadingPage, page, lastPage]);

  function move(next) {
    setEditing(null);
    setPage(next);
    setNotice("");
  }
  async function save(item, patch) {
    await axios.put("/api/classifications", { conversationId: item.conversationId, platform: item.platform, ...patch },
      { headers: { Authorization: "Bearer " + user.token } });
    setEditing(null);
    setNotice(patch.appointmentAt === null ? "Rendez-vous retiré." : "Rendez-vous mis à jour.");
    await cache.invalidateQueries({ queryKey: ["agenda", user._id] });
  }

  return (
    <DashboardLayout>
      <div className="agenda-page">
        <header className="page-heading">
          <div><h1>Rendez-vous</h1><p>{user.role === "marketing" ? "Agenda des dossiers dont vous avez la charge." : "Agenda de l’équipe commerciale."}</p></div>
          <button type="button" className="ui-button" disabled={query.isFetching} onClick={() => query.refetch()}><RefreshCw size={15} /> Actualiser</button>
        </header>
        <div className="agenda-periods" role="group" aria-label="Période des rendez-vous">
          {PERIODS.map(p => <button type="button" key={p.key} aria-pressed={period.key === p.key} onClick={() => { setPeriod(p); move(0); }}>
            <span>{p.label}</span><strong>{data?.[p.count] ?? "—"}</strong>
          </button>)}
        </div>
        {notice && <p className="ui-notice" role="status">{notice}</p>}
        {query.isError && <div className="ui-error" role="alert">Impossible de charger les rendez-vous. <button className="text-action" onClick={() => query.refetch()}>Réessayer</button></div>}
        <section className="agenda-book" aria-label="Liste des rendez-vous" aria-busy={query.isFetching}>
          {loadingPage ? <p className="ui-empty">Chargement des rendez-vous…</p> : data && (
            data.upcoming.length ? <AppointmentList items={data.upcoming} editingKey={editing} onEdit={key => { setEditing(key); setNotice(""); }}
              renderEditor={item => <div className="agenda-editor"><RdvForm dossier={{
                appointmentAt: item.appointmentAt, appointmentPlace: item.place, appointmentAgencyId: item.agencyId,
                appointmentAgencyName: item.agency, appointmentAgent: item.agent,
              }} onSave={patch => save(item, patch)} onCancel={() => setEditing(null)} /></div>} />
            : <div className="ui-empty"><CalendarDays size={26} /><p>Aucun rendez-vous sur cette période.</p></div>
          )}
          {total > PAGE_SIZE && <footer className="agenda-pagination">
            <span>{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} sur {total}</span>
            <button type="button" className="ui-icon-button" aria-label="Page précédente" disabled={page === 0} onClick={() => move(page - 1)}><ChevronLeft size={17} /></button>
            <button type="button" className="ui-icon-button" aria-label="Page suivante" disabled={page >= lastPage} onClick={() => move(page + 1)}><ChevronRight size={17} /></button>
          </footer>}
        </section>
      </div>
    </DashboardLayout>
  );
}
