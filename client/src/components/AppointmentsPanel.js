import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarDays, MapPin, Pencil, UserRound } from "lucide-react";
import PlatformIcon from "./PlatformIcon";

const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function AppointmentList({ items, onEdit, editingKey, renderEditor }) {
  const groups = new Map();
  for (const item of items) {
    const date = new Date(item.appointmentAt);
    if (Number.isNaN(date.getTime())) continue;
    const day = dayFormat.format(date);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(item);
  }
  return (
    <div className="agenda-list">
      {Array.from(groups, ([day, rows]) => (
        <section key={day} className="agenda-day">
          <h3>{day}</h3>
          <ul>{rows.map(item => {
            const key = item.platform + ":" + item.conversationId;
            const location = [item.agency, item.place && !item.agency?.includes(item.place) && item.place].filter(Boolean).join(" · ");
            return (
              <li key={key}>
                <div className="agenda-entry">
                  <time dateTime={item.appointmentAt}>{timeFormat.format(new Date(item.appointmentAt))}</time>
                  <div className="agenda-contact">
                    <strong>{item.name}</strong>
                    <span><PlatformIcon platform={item.platform} size={13} />{({facebook:"Facebook",instagram:"Instagram",whatsapp:"WhatsApp",email:"E-mail",telephone:"Téléphone"})[item.platform] || item.platform}</span>
                  </div>
                  <div className="agenda-details">
                    {location && <span><MapPin size={14} />{location}</span>}
                    {item.agent && <span title="Agent responsable"><UserRound size={14} />{item.agent}</span>}
                    {item.bookedBy && item.bookedBy !== item.agent && <small>Pris par {item.bookedBy}</small>}
                  </div>
                  {onEdit && <button type="button" className="ui-icon-button" aria-label={"Modifier le rendez-vous de " + item.name}
                    title="Modifier le rendez-vous" aria-expanded={editingKey === key} onClick={() => onEdit(editingKey === key ? null : key)}><Pencil size={16} /></button>}
                </div>
                {editingKey === key && renderEditor?.(item)}
              </li>
            );
          })}</ul>
        </section>
      ))}
    </div>
  );
}

export default function AppointmentsPanel({ data }) {
  return (
    <section className="agenda-preview">
      <header><h2><CalendarDays size={19} /> Rendez-vous</h2><Link to="/agenda">Ouvrir l’agenda <ArrowUpRight size={15} /></Link></header>
      {data ? <>
        <dl className="appointment-summary">
          <div><dt>Restants aujourd’hui</dt><dd>{data.todayCount}</dd></div>
          <div><dt>Dans les 7 prochains jours</dt><dd>{data.next7DaysCount}</dd></div>
          <div><dt>Fixés sur {data.range || 30} jours</dt><dd>{data.bookedInRange}</dd></div>
          <div><dt>Passés</dt><dd>{data.pastCount}</dd></div>
        </dl>
        {data.upcoming?.length ? <AppointmentList items={data.upcoming.slice(0, 4)} /> : <p>Aucun rendez-vous à venir.</p>}
      </> : <p>Agenda indisponible.</p>}
    </section>
  );
}
