import React, { useEffect, useState } from "react";
import { Star, CalendarDays } from "lucide-react";
import { TYPOLOGIES } from "../constants/pipeline";
import RdvForm from "./RdvForm";

// The dossier and appointment write through the same classification API.
const formatRdv = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const DossierPanel = ({ dossier, onSave, platform, customerId, canEdit = true }) => {
  const d = dossier || {};
  const [invoice, setInvoice] = useState(d.invoiceRef || "");
  const [phone, setPhone] = useState(d.phone || "");
  const storedPax = Number.isInteger(d.pax) ? String(d.pax) : "";
  const [pax, setPax] = useState(storedPax);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    setPax(storedPax);
  }, [storedPax]);

  useEffect(() => {
    setInvoice(d.invoiceRef || "");
  }, [d.invoiceRef]);
  useEffect(() => {
    setPhone(d.phone || "");
  }, [d.phone]);

  const save = async (field, patch) => {
    setSaving(field);
    setError(null);
    try {
      await onSave(patch);
    } catch (err) {
      setError(err?.response?.data?.message || "Enregistrement impossible.");
    } finally {
      setSaving("");
    }
  };

  const busy = (f) => saving === f;

  return (
    <div className="dossier-panel">
      <fieldset className="record-section"><legend>Demande du prospect</legend>
      <div className="record-grid">
        <label className="record-field">
          <span className="field-label">Typologie de la demande</span>
          <select
            value={d.typologie || ""}
            disabled={!canEdit || busy("typologie")}
            onChange={(e) => save("typologie", { typologie: e.target.value })}
          >
            <option value="">— Non renseignée —</option>
            {TYPOLOGIES.map((t) => (
              <option key={t.key} value={t.key}>{t.label}</option>
            ))}
          </select>
        </label>

        {/* Number of travellers the request is for */}
        <label className="record-field">
          <span className="field-label">Voyageurs (PAX)</span>
          <span className="inline-field">
            <input
              type="number"
              min={1}
              max={999}
              value={pax}
              placeholder="ex. 4"
              disabled={!canEdit || busy("pax")}
              onChange={(e) => setPax(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save("pax", { pax: pax.trim() === "" ? null : Number(pax) });
              }}
            />
            {canEdit && pax.trim() !== storedPax && (
              <button
                className="ui-button" type="button"
                disabled={busy("pax")}
                onClick={() => save("pax", { pax: pax.trim() === "" ? null : Number(pax) })}
              >
                {busy("pax") ? "…" : "Enregistrer"}
              </button>
            )}
          </span>
        </label>

        {/* The prospect's number, recorded from the conversation: WhatsApp
            leads already are their number, the other platforms have none */}
        <label className="record-field">
          <span className="field-label">Téléphone</span>
          <span className="inline-field">
            <input
              type="tel"
              value={phone}
              maxLength={30}
              placeholder={
                platform === "whatsapp" && customerId
                  ? `+${customerId} (WhatsApp)`
                  : "ex. +216 98 000 000"
              }
              disabled={!canEdit || busy("phone")}
              onChange={(e) => setPhone(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save("phone", { phone: phone.trim() });
              }}
            />
            {canEdit && phone.trim() !== (d.phone || "") && (
              <button
                className="ui-button" type="button"
                disabled={busy("phone")}
                onClick={() => save("phone", { phone: phone.trim() })}
              >
                {busy("phone") ? "…" : "Enregistrer"}
              </button>
            )}
          </span>
        </label>

      </div>
      </fieldset>
      <fieldset className="record-section"><legend>Suivi du dossier</legend>
      <div className="record-grid">
        <label className="record-field">
          <span className="field-label">Référence de facture</span>
          <span className="inline-field">
            <input
              value={invoice}
              maxLength={60}
              placeholder="ex. F-2026-0142"
              disabled={!canEdit || busy("invoiceRef")}
              onChange={(e) => setInvoice(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save("invoiceRef", { invoiceRef: invoice.trim() });
              }}
            />
            {canEdit && invoice.trim() !== (d.invoiceRef || "") && (
              <button
                className="ui-button" type="button"
                disabled={busy("invoiceRef")}
                onClick={() => save("invoiceRef", { invoiceRef: invoice.trim() })}
              >
                {busy("invoiceRef") ? "…" : "Enregistrer"}
              </button>
            )}
          </span>
        </label>

        <label className="record-field">
          <span className="field-label">Priorité</span>
          <button
            type="button"
            className="ui-button priority-toggle"
            disabled={!canEdit || busy("isPriority")}
            onClick={() => save("isPriority", { isPriority: !d.isPriority })}
            aria-pressed={Boolean(d.isPriority)}
          >
            <Star size={13} fill={d.isPriority ? "currentColor" : "none"} />
            {d.isPriority ? "Dossier prioritaire" : "Marquer prioritaire"}
          </button>
        </label>
      </div>
      </fieldset>

      {error && <div className="ui-error" role="alert">{error}</div>}

      {/* The appointment: date, place, agency and agent, saved together */}
      <fieldset className="record-section"><legend>
          <CalendarDays size={12} /> Rendez-vous
          {d.appointmentAt && (
            <span className="record-hint">· fixé le {formatRdv(d.appointmentAt)}</span>
          )}
        </legend>
        <RdvForm dossier={d} onSave={onSave} canEdit={canEdit} />
      </fieldset>

    </div>
  );
};

export default DossierPanel;
