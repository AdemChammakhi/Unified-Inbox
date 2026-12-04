import React from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Funnel, FunnelChart, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { count, periodLabel, share, DataTable } from "./ReportCharts";

const colors = ["#21646c","#c36632","#456a93","#a68032","#846694","#447d61","#a25161","#668599","#9b6657","#6d7297"];
const color = i => colors[i % colors.length];
const decimals = new Intl.NumberFormat("fr-FR",{maximumFractionDigits:1});
export const duration = seconds => {
  if (!Number.isFinite(seconds)) return "—";
  const whole = Math.round(seconds);
  return whole < 60 ? whole+" s" : Math.floor(whole/60)+" min "+String(whole%60).padStart(2,"0")+" s";
};
export const hours = number => decimals.format(number)+" h";
const percentage = value => share(value,1);
const empty = <p className="report-empty">Aucune donnée pour cette sélection.</p>;
const tipStyle = { background:"var(--bg-card)", border:"1px solid var(--border-secondary)", color:"var(--text-primary)", borderRadius:5, fontSize:"0.82rem" };
const axis = {fill:"var(--text-secondary)",fontSize:11};
const grid = <CartesianGrid stroke="var(--border-primary)" strokeDasharray="3 4" vertical={false}/>;

function Details({ caption, headings, rows }) {
  return <details className="kpi-details"><summary>Voir les valeurs</summary>
    <DataTable caption={caption} headings={headings} rows={rows}/></details>;
}

export function SparkCard({ title,value,rows,field,format=count,note }) {
  return <article className="kpi-card">
    <h3>{title}</h3><strong>{format(value)}</strong>
    <div className="kpi-spark" aria-hidden="true"><ResponsiveContainer width="100%" height={38}>
      <LineChart data={rows} margin={{left:2,right:3,top:4,bottom:3}}>
        <YAxis hide domain={[0,"auto"]}/><Line dataKey={field} type="linear" stroke="var(--accent-alt)" strokeWidth={2}
          dot={rows.filter(r=>Number.isFinite(r[field])).length===1} connectNulls={false} isAnimationActive={false}/>
      </LineChart></ResponsiveContainer></div>
    <small>{note || (rows[0]?.label.length===7 ? "Évolution mensuelle" : "Évolution quotidienne")}</small>
    <Details caption={title} headings={["Période",title]} rows={rows.map(r=>[periodLabel(r.label),format(r[field])])}/>
  </article>;
}

export function Gauge({title,part,total,basis}) {
  const ratio = total ? part/total : null;
  return <article className="kpi-gauge">
    <h3>{title}</h3><div className="kpi-dial">
      <svg viewBox="0 0 132 74" aria-hidden="true">
        <path d="M 9 66 A 57 57 0 0 1 123 66" pathLength="100" className="dial-track"/>
        {ratio!==null && ratio>0 && <path d="M 9 66 A 57 57 0 0 1 123 66" pathLength="100"
          strokeDasharray={Math.min(100,ratio*100)+" 100"} className="dial-value"/>}
      </svg><strong>{share(part,total)}</strong></div>
    <small>{count(part)} sur {count(total)} {basis}</small>
  </article>;
}

export function Distribution({rows,donut=false,format=count}) {
  const data=rows.filter(r=>r.count>0);
  if (!data.length) return empty;
  const total=data.reduce((sum,r)=>sum+r.count,0);
  return <div className="kpi-distribution"><div className="kpi-pie" aria-hidden="true">
    <ResponsiveContainer width="100%" height={172}><PieChart><Pie data={data} dataKey="count" nameKey="label"
      innerRadius={donut ? "52%" : 0} outerRadius="86%" startAngle={90} endAngle={-270} stroke="var(--bg-card)" isAnimationActive={false}>
      {data.map((r,i)=><Cell key={r.label} fill={color(i)}/>)}</Pie>
      <Tooltip contentStyle={tipStyle} formatter={v=>format(Number(v))}/></PieChart></ResponsiveContainer></div>
    <ul className="kpi-key">{data.map((r,i)=><li key={r.label}><i style={{background:color(i)}}/>
      <span>{r.label}</span><b>{format(r.count)}</b><small>{share(r.count,total)}</small></li>)}</ul>
  </div>;
}

function linesData(matrix) {
  return matrix.rows.map(r=>Object.fromEntries([["label",r.label],...r.values.map((v,i)=>["s"+i,v])]));
}

export function TimeChart({rows,field="n",label,smoothed=false,matrix}) {
  const data=matrix ? linesData(matrix) : rows;
  if (!data?.length || (matrix && !matrix.keys.length)) return empty;
  const x=<XAxis dataKey="label" tickFormatter={periodLabel} tick={axis} minTickGap={28} axisLine={false} tickLine={false}/>;
  const y=<YAxis tick={axis} allowDecimals={false} axisLine={false} tickLine={false} width={42}/>;
  const tip=<Tooltip contentStyle={tipStyle} labelFormatter={periodLabel} formatter={(v,n)=>[count(Number(v)),n]}/>;
  const margin={left:0,right:16,top:12,bottom:4};
  return <><ResponsiveContainer width="100%" height={235}>
    {matrix ? <AreaChart data={data} margin={margin}>{grid}{x}{y}{tip}
      {matrix.keys.map((key,i)=><Area key={key} name={key} dataKey={"s"+i} stackId="platforms" type="linear"
        stroke={color(i)} fill={color(i)} fillOpacity={0.79} isAnimationActive={false}/>)}</AreaChart>
    : <LineChart data={data} margin={margin}>{grid}{x}{y}{tip}
      <Line name={label} dataKey={field} type={smoothed ? "monotone" : "linear"} stroke="var(--report-ink)"
        dot={data.length===1} strokeWidth={2.5} isAnimationActive={false}/></LineChart>}
  </ResponsiveContainer>
  {matrix && <Legend keys={matrix.keys}/>}
  <Details caption={label} headings={["Période",...(matrix ? matrix.keys : [label])]}
    rows={matrix ? matrix.rows.map(r=>[periodLabel(r.label),...r.values.map(count)]) : data.map(r=>[periodLabel(r.label),count(r[field])])}/></>;
}

function Legend({keys}) {
  return <ul className="kpi-legend">{keys.map((k,i)=><li key={k}><i style={{background:color(i)}}/>{k}</li>)}</ul>;
}

export function Columns({rows}) {
  if (!rows.length) return empty;
  return <><div className="kpi-wide-chart"><div style={{minWidth:Math.max(360,rows.length*60)}}>
    <ResponsiveContainer width="100%" height={236}><BarChart data={rows} margin={{top:8,bottom:2,left:0,right:12}}>
      {grid}<XAxis dataKey="label" interval={0} angle={-35} textAnchor="end" height={72} tick={axis}
        tickFormatter={v=>v.length>14?v.slice(0,13)+"…":v}/><YAxis width={40} tick={axis} allowDecimals={false}/>
      <Tooltip contentStyle={tipStyle} formatter={v=>[count(Number(v)),"Prospects"]}/>
      <Bar dataKey="count" fill={color(0)} maxBarSize={42} isAnimationActive={false}/></BarChart></ResponsiveContainer>
  </div></div><Details caption="Prospects par étape" headings={["Étape","Prospects"]} rows={rows.map(r=>[r.label,count(r.count)])}/></>;
}

export function FunnelStages({rows}) {
  if (!rows.length) return empty;
  return <><div className="kpi-funnel"><ResponsiveContainer width="100%" height={Math.max(165,rows.length*23)}>
    <FunnelChart margin={{left:5,right:5,top:2,bottom:2}}><Tooltip contentStyle={tipStyle} formatter={v=>[count(Number(v)),"Prospects"]}/>
      <Funnel data={rows} dataKey="count" nameKey="label" isAnimationActive={false} stroke="var(--bg-card)">
        {rows.map((r,i)=><Cell key={r.label} fill={color(i)}/>)}</Funnel></FunnelChart></ResponsiveContainer>
    <ol className="kpi-key">{rows.map((r,i)=><li key={r.label}><i style={{background:color(i)}}/><span>{r.label}</span><b>{count(r.count)}</b></li>)}</ol>
  </div></>;
}

export function Stacks({matrix,normalized=false,caption}) {
  const {keys,rows}=matrix;
  const max=Math.max(0,...rows.map(r=>r.count));
  if (!max) return empty;
  return <><div className="kpi-stacks">{rows.map(r=><div className="kpi-stack-row" key={r.label}>
    <span>{r.label}</span><div className="kpi-stack-track" aria-label={r.label+", "+count(r.count)}>
    {r.values.map((v,i)=> v>0 && <i key={keys[i]} style={{width:100*v/(normalized?r.count:max)+"%",background:color(i)}}
      title={keys[i]+" · "+count(v)+" · "+share(v,r.count)}/>)}</div><b>{normalized ? "100 %" : count(r.count)}</b>
  </div>)}</div><Legend keys={keys}/>
    <Details caption={caption} headings={["Groupe",...keys]} rows={rows.map(r=>[r.label,...r.values.map(v=>normalized ? share(v,r.count)+" · "+count(v) : count(v))])}/></>;
}

export function Horizontal({rows,rate=false}) {
  if (!rows.length) return empty;
  const max=rate ? 1 : Math.max(1,...rows.map(r=>r.count));
  return <ul className="kpi-horizontal">{rows.map(r=><li key={r.label}><div><span>{r.label}</span>
    <strong>{rate ? (r.count==null ? "—" : percentage(r.count)) : count(r.count)}</strong></div>
    <div className="kpi-bar-track"><i style={{width:Math.min(100,100*(r.count || 0)/max)+"%"}}/></div></li>)}</ul>;
}
