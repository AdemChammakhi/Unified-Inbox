"""Add a filterable CSV export page to the private MedTours Power BI projects."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TABLE = "Export des indicateurs"
PAGE = "Export CSV"
BUTTON = "Exporter en CSV"
DATES = "Jours indicateurs"
COLUMNS = ("Clé", "Rubrique", "Indicateur", "Mesure", "Détail", "Ventilation", "Segment", "Précision", "Unité")
VALUE = "Valeur CSV"
STATE = "Disponibilité"
SYNC = {"groupName": "Période des indicateurs", "fieldChanges": False, "filterChanges": True}


def ident(*parts):
    return hashlib.sha256("/".join(parts).encode()).hexdigest()[:20]


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def literal(text):
    return '"' + text.replace('"', '""') + '"'


def dax_field(table, name):
    return "'" + table.replace("'", "''") + "'[" + name.replace("]", "]]") + "]"


def make_export_table(entries, types, formats):
    records, branches, missing = [], [], []
    for key, page, title, dims, measure, detail, percent_of in entries:
        table, metric = measure
        ref = dax_field(table, metric)
        format_string = formats[measure]
        unit = "%" if percent_of or "%" in format_string else "s" if '"s"' in format_string else "h" if '"h"' in format_string else "nombre"
        fields = [dax_field(*dim) for dim in dims]
        group_values, filters, date_checks = [], [], []
        for index, (dim, field) in enumerate(zip(dims, fields)):
            dtype = types[dim]
            variable = ("vA", "vB", "vC")[index]
            label, key_value = field, variable
            if dtype == "dateTime":
                label = f'FORMAT({field}, "yyyy-MM-dd", "en-US")'
                key_value = f'DATE(VALUE(LEFT({variable},4)), VALUE(MID({variable},6,2)), VALUE(RIGHT({variable},2)))'
                date_checks.append(f'CONTAINS(VALUES({field}), {field}, {key_value})')
            elif dtype != "string":
                label = f'FORMAT({field}, "0", "en-US")'
                key_value = f"VALUE({variable})"
            group_values.append(label)
            filters.append(f"KEEPFILTERS(TREATAS({{{key_value}}}, {field}))")
        values = [literal(v) for v in (key,page,title,metric.removesuffix(" (carte)"),detail)]
        values += group_values + ['""'] * (3-len(fields)) + [literal(unit)]
        pairs = ", ".join(f"{literal(col)}, {v}" for col,v in zip(COLUMNS, values))
        formula = ref
        if fields:
            # Keep observed categories, including agents with unmeasured calls.
            basis = ref
            if table == "Journal des appels" and (metric == "Durée moyenne des appels" or metric.startswith("Taux d’appels manqués")):
                basis = dax_field(table, "Total appels")
            records.append(f'SELECTCOLUMNS(SUMMARIZECOLUMNS({", ".join(fields)}, "__présent", {basis}), {pairs})')
            formula = f'CALCULATE({ref}, {", ".join(filters)})'
        else:
            records.append("ROW("+pairs+")")
        if percent_of:
            base_filters = filters[:-1]
            denominator = f'CALCULATE({ref}, {", ".join(base_filters)})' if base_filters else ref
            formula = f"100 * DIVIDE({formula}, {denominator})"
        elif unit == "%":
            formula = "100 * " + formula
        if date_checks:
            formula = f'IF({" && ".join(date_checks)}, {formula})'
        branches.append(f"{literal(key)}, {formula}")
        if not dims or (table == "Journal des appels" and metric == "Durée moyenne des appels" and dims[0][0] == "Agents indicateurs"):
            missing.append(literal(key))
    key_ref = dax_field(TABLE, "Clé")
    variables = [f"VAR {v} = SELECTEDVALUE({dax_field(TABLE,col)})" for v,col in zip(("vA","vB","vC"),COLUMNS[5:8])]
    measure = "\n".join([*variables, f"RETURN SWITCH(SELECTEDVALUE({key_ref}),", ",\n".join(branches) + ")"])
    return {"name":TABLE,
            "columns":[{"name":c,"type":"calculatedTableColumn","dataType":"string","sourceColumn":"["+c+"]",
                        "summarizeBy":"none",**({"isHidden":True} if c=="Clé" else {})} for c in COLUMNS],
            "partitions":[{"name":TABLE,"mode":"import","source":{"type":"calculated","expression":"UNION(\n"+",\n".join(records)+"\n)"}}],
            "measures":[{"name":VALUE,"expression":measure,"formatString":"#,0.######"},
                        {"name":STATE,"expression":f'IF(SELECTEDVALUE({key_ref}) IN {{{", ".join(missing)}}} && ISBLANK([{VALUE}]), "Non renseignée", BLANK())'}]}


def collect(pages, source_pages):
    entries = []
    for p in source_pages:
        folder = pages/p
        name = read(folder/"page.json")["displayName"]
        files = sorted((folder/"visuals").glob("*/visual.json"), key=lambda f:read(f)["position"]["tabOrder"])
        for path in files:
            c = read(path)
            v = c["visual"]
            kind = v["visualType"]
            if "query" not in v or kind == "slicer":
                continue
            title = v["visualContainerObjects"]["title"][0]["properties"]["text"]["expr"]["Literal"]["Value"][1:-1].replace("''","'")
            dims, measures, trend = [], [], []
            for role, group in v["query"]["queryState"].items():
                if role in ("MinValue","MaxValue","TargetValue","Tooltips"):
                    continue
                for projection in group["projections"]:
                    field_kind, f = next(iter(projection["field"].items()))
                    field = (f["Expression"]["SourceRef"]["Entity"],f["Property"])
                    if role == "TrendVisualCategory":
                        trend.append(field)
                    elif field_kind == "Measure":
                        measures.append(field)
                    elif field_kind == "Column":
                        dims.append(field)
                    else:
                        raise ValueError(f"Unsupported field in {title}: {field_kind}")
            if len(dims) > 3 or not measures:
                raise ValueError("Unknown export layout: "+title)
            for m in measures:
                def add(axes, detail, pct=False):
                    key = ident(p, c["name"], m[1], detail)
                    entries.append((key,name,title,axes,m,detail,pct))
                add(dims,"Valeur")
                if trend:
                    add(trend,"Mini-courbe")
                if kind == "hundredPercentStackedBarChart" or title == "Part des prospects terminaux":
                    add(dims,"Part du total",True)
    return entries


def prop(v):
    if isinstance(v, bool):
        text = str(v).lower()
    elif isinstance(v, int):
        text = str(v)+"D"
    else:
        text = "'"+v.replace("'","''")+"'"
    return {"expr":{"Literal":{"Value":text}}}


def props(**values):
    return [{"properties":{k:prop(v) for k,v in values.items()}}]


def schema(item, version):
    return {"$schema":f"https://developer.microsoft.com/json-schemas/fabric/item/report/definition/{item}/{version}/schema.json"}


def visual(folder, name, pos, config, layer):
    key = ident(folder.name,name)
    x,y,w,h = pos
    write(folder/"visuals"/key/"visual.json",{**schema("visualContainer","2.0.0"),"name":key,
          "position":{"x":x,"y":y,"width":w,"height":h,"z":layer,"tabOrder":layer},"visual":config})


def button(folder, label, pos, destination, layer, web=False):
    action = {"show":True, "type":"WebUrl" if web else "PageNavigation",
              ("webUrl" if web else "navigationSection"):destination}
    text = props(show=True,text=label,fontFamily="Segoe UI Semibold",fontSize=12)
    text[0]["selector"]={"id":"default"}
    text[0]["properties"]["fontColor"]={"solid":{"color":prop("#FFFFFF")}}
    fill = props(show=True,transparency=0)
    fill[0]["selector"]={"id":"default"}
    fill[0]["properties"]["fillColor"]={"solid":{"color":prop("#176C75")}}
    visual(folder,label,pos,{"visualType":"actionButton",
           "objects":{"text":text,"fill":fill,"shape":props(tileShape="rectangle",rectangleRoundedCurve=6),
                      "icon":[{"properties":{"show":prop(False)},"selector":{"id":"default"}}]},
           "visualContainerObjects":{"visualLink":props(**action),"title":props(show=False),"visualHeader":props(show=False)}},layer)


def chart(folder, label, kind, fields, pos, layer, mode=None, sync=False):
    projections=[]
    for table, name, is_measure in fields:
        source = {"Expression":{"SourceRef":{"Entity":table}},"Property":name}
        projections.append({"field":{"Measure" if is_measure else "Column":source},"queryRef":table+"."+name,"nativeQueryRef":name})
    config={"visualType":kind, "query":{"queryState":{"Values":{"projections":projections}}},
            "visualContainerObjects":{"title":props(show=True,text=label,fontSize=12)}, "drillFilterOtherVisuals":True}
    if mode:
        config["objects"]={"data":props(mode=mode),"selection":props(singleSelect=False,selectAllCheckboxEnabled=True,strictSingleSelect=False)}
    if sync:
        config["syncGroup"]=SYNC
    visual(folder,label,pos,config,layer)


def build(root, name):
    pages=root/(name+".Report")/"definition/pages"
    bim=root/(name+".SemanticModel")/"model.bim"
    doc=read(bim)
    model=doc["model"]
    index=read(pages/"pages.json")
    export_id=ident(name,PAGE)
    source_pages=[p for p in index["pageOrder"] if p!=export_id and read(pages/p/"page.json").get("visibility")!="HiddenInViewMode"]
    entries=collect(pages,source_pages)
    types={(t["name"],c["name"]):c["dataType"] for t in model["tables"] for c in t["columns"]}
    formats={(t["name"],m["name"]):m.get("formatString","") for t in model["tables"] for m in t.get("measures",[])}
    table=make_export_table(entries,types,formats)
    model["tables"]=[t for t in model["tables"] if t["name"]!=TABLE]+[table]
    write(bim,doc)
    target=pages/export_id
    write(target/"page.json",{**schema("page","2.0.0"),"name":export_id,"displayName":PAGE,
          "displayOption":"FitToWidth","width":1280,"height":840,"visibility":"HiddenInViewMode"})
    index["pageOrder"]=[p for p in index["pageOrder"] if p!=export_id]+[export_id]
    write(pages/"pages.json",index)
    title={"paragraphs":[{"textRuns":[{"value":"Exporter les indicateurs en CSV","textStyle":{"fontSize":"22pt","fontFamily":"Segoe UI Semibold","color":"#193846"}}]},
                         {"textRuns":[{"value":"Filtrez le tableau, puis ouvrez son menu (…) et choisissez « Exporter les données » et le format CSV.","textStyle":{"fontSize":"12pt","color":"#445865"}}]}]}
    visual(target,"Titre",(24,14,878,72),{"visualType":"textbox","objects":{"general":[{"properties":title}]}},1)
    button(target,"Retour au rapport",(1059,21,194,39),source_pages[0],2)
    for order,(field,x,width) in enumerate([("Rubrique",24,242),("Indicateur",280,385),("Détail",678,210)],3):
        chart(target,field,"slicer",[(TABLE,field,False)],(x,96,width,83),order,"Dropdown")
    commercial=name=="Commercial"
    if commercial:
        chart(target,"Période","slicer",[(DATES,"Jour",False)],(900,96,355,83),6,"Between",True)
    columns=["Rubrique","Indicateur","Mesure","Détail","Ventilation","Segment"]
    if not commercial:
        columns.append("Précision")
    columns.append("Unité")
    chart(target,"Données à exporter","tableEx",[(TABLE,c,False) for c in columns]+[(TABLE,VALUE,True),(TABLE,STATE,True)],(24,189,1232,571),7)
    view="accueil" if commercial else "satisfaction"
    button(target,"Options du fichier dans Medbox",(24,779,285,39),
           "https://medbox.agency/rapports?rapport="+view+"&export=csv",8,web=True)
    for p in source_pages:
        folder=pages/p
        button(folder,BUTTON,(855,15,191,36),export_id,99)
        if commercial:
            period_file=folder/"visuals"/ident(p,"Période")/"visual.json"
            data=read(period_file)
            data["visual"]["syncGroup"]=SYNC
            write(period_file,data)
    return source_pages, entries


if __name__=="__main__":
    for local in ("Commercial","Satisfaction"):
        src, entries=build(ROOT,local)
        print(local,len(src),"source pages,",len(entries),"export series")
