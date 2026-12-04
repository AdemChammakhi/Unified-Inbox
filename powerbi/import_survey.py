"""Prepare the aggregated survey feed from a Medtours analysis export and its Plotly charts."""
import argparse
import base64
import json
import os
import struct
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

OUTPUT = Path(__file__).resolve().parents[1] / "server" / "data" / "powerbi" / "survey.json"
PRODUCTS = {
    "Omra": "Omra", "London stay": "Séjour à Londres", "Flight tickets": "Billetterie",
    "Istanbul trip": "Istanbul", "Barcelona stay": "Barcelone", "Spain organised trip": "Circuit en Espagne",
    "Canada": "Canada", "Paris": "Paris", "Egypt": "Égypte", "Not specified": "Non précisé",
}
CAUSES = {
    "Visa refused": "Refus de visa", "London stay — reason not given": "Londres · motif non précisé",
    "Omra — reason not given": "Omra · motif non précisé", "No reason recorded": "Motif non renseigné",
    "Guide / on-site service": "Guide ou prestation sur place", "Money: deposit / refund unfulfilled": "Acompte ou remboursement",
    "Sales conduct (referrer)": "Relation commerciale", "Hotel change / organisation": "Hôtel ou organisation",
}
STATUS = {"Sold": "Vente", "Hot lead": "Prospect chaud", "Considering": "En réflexion",
          "Walk-in client": "Passage en agence", "Group leader": "Responsable de groupe",
          "Not interested": "Non intéressé", "Do not contact": "Ne plus contacter",
          "No follow-up recorded": "Suivi non renseigné"}
TIERS = {"A": "A · À contacter en priorité", "B": "B · À accompagner", "C": "C · À requalifier"}

def plot(path, kind):
    content = path.read_text(encoding="utf-8")
    args = content.split("Plotly.newPlot(", 1)[1].split(",", 1)[1].lstrip()
    traces, _ = json.JSONDecoder().raw_decode(args)
    return next(trace for trace in traces if trace["type"] == kind)

def numbers(data):
    if isinstance(data, list):
        return data
    fmt = {"i1": "b", "u1": "B", "i2": "h", "u2": "H", "i4": "i", "u4": "I"}[data["dtype"]]
    return [v for (v,) in struct.iter_unpack("<" + fmt, base64.b64decode(data["bdata"], validate=True))]

def rows(book, sheet):
    records = iter(book[sheet].values)
    headings = next(records)
    return (dict(zip(headings, values)) for values in records)

def extract(directory, workbook):
    book = load_workbook(workbook, data_only=True, read_only=True)
    try:
        agents = [{"agent": r["Commercial"], **{k: int(r[k]) for k in
                  ("base", "very_sat", "somewhat_sat", "unsat", "refusal", "unknown")}}
                  for r in rows(book, "By agent")]
        products = [{"produit": PRODUCTS.get(r["product"], r["product"]), "avis": r["n"],
                     "positifs": r["satisfied"], "negatifs": r["unhappy"]} for r in rows(book, "Products")]
        tier_counts = Counter((r["commercial"], TIERS[r["tier"][0]]) for r in rows(book, "Hot leads"))
        kpis = {r["KPI"]: r["Value"] for r in rows(book, "KPIs")}
    finally:
        book.close()
    funnel = plot(directory / "03_funnel.html", "funnel")
    reached = sum(sum(a[k] for k in ("very_sat","somewhat_sat","unsat","refusal","unknown")) for a in agents)
    rated = sum(a["very_sat"] + a["somewhat_sat"] + a["unsat"] for a in agents)
    satisfied = sum(a["very_sat"] + a["somewhat_sat"] for a in agents)
    base = sum(a["base"] for a in agents)
    if (base, reached, rated) != (kpis["Customers in base"], kpis["Customers reached"], kpis["Rated answers"]):
        raise ValueError("Les effectifs du classeur ne concordent pas.")
    if numbers(funnel["x"]) != [reached, rated, satisfied, sum(a["very_sat"] for a in agents)]:
        raise ValueError("L’entonnoir et le classeur proviennent de campagnes différentes.")
    tree = plot(directory / "08_dissatisfaction_treemap.html", "treemap")
    labels = dict(zip(tree["ids"], tree["labels"]))
    parents = dict(zip(tree["ids"], tree["parents"]))
    parent_ids = set(tree["parents"])
    causes = []
    for key, n in zip(tree["ids"], numbers(tree["values"])):
        if key not in parent_ids:
            product_key = parents[key]
            product = labels[product_key]
            causes.append({"agent": labels[parents[product_key]], "produit": PRODUCTS.get(product, product),
                           "motif": CAUSES.get(labels[key], labels[key]), "effectif": n})
    if sum(c["effectif"] for c in causes) != rated - satisfied:
        raise ValueError("Les causes documentées ne couvrent pas tous les avis négatifs.")
    sankey = plot(directory / "09_sankey.html", "sankey")
    names, edges = sankey["node"]["label"], sankey["link"]
    edges = [(names[a], names[b], n) for a, b, n in zip(numbers(edges["source"]),
             numbers(edges["target"]), numbers(edges["value"]))]
    responses = {a["agent"] for a in agents}
    if sum(n for a, _, n in edges if a in responses) != reached:
        raise ValueError("Le diagramme de flux ne correspond pas à la même enquête.")
    flow = [{"avis": a, "suite": STATUS.get(b,b), "effectif": n} for a,b,n in edges if a not in responses]
    if sum(v["effectif"] for v in flow) != rated:
        raise ValueError("Les suites commerciales ne concordent pas avec les avis exprimés.")
    return {"agents": agents, "produits": products, "motifs": causes, "flux": flow,
            "priorites": [{"agent": a, "priorite": t, "effectif": n} for (a,t),n in sorted(tier_counts.items())],
            "entonnoir": [{"etape": s, "ordre": i, "effectif": n} for i, (s,n) in enumerate(zip(
                          ["Clients joints","Avis exprimés","Avis positifs","Très satisfaits"], numbers(funnel["x"])),1)]}

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("workbook", type=Path)
    cli.add_argument("--charts", type=Path, help="Directory with the three HTML charts. Defaults to the workbook directory.")
    options = cli.parse_args()
    result = extract(options.charts or options.workbook.parent, options.workbook)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temp = OUTPUT.with_suffix(".json.new")
    temp.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temp, OUTPUT)
    print("Export agrégé vérifié.")
