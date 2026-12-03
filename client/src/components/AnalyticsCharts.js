import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";

export default function AnalyticsCharts({ analytics, colors }) {
  const dailyData = analytics?.dailyData || [];
  const platformPieData = (analytics?.byPlatform || []).map(p => ({ name: p._id, value: p.count }));
  return (
    <div className="charts-grid">
      {/* Daily message volume */}
      <div className="chart-card">
        <div className="chart-card-title">Volume quotidien</div>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart
            data={dailyData}
            margin={{ top: 0, right: 0, left: -20, bottom: 0 }}
          >
            <XAxis
              dataKey="date"
              tick={{ fontSize: 11, fill: "var(--text-faint)" }}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "var(--text-faint)" }}
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                background: "var(--bg-card)",
                border: "1px solid var(--border-primary)",
                borderRadius: 8,
                fontSize: 12,
              }}
              cursor={{ fill: "var(--bg-hover)" }}
            />
            <Bar
              dataKey="total"
              fill="#E8833A"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Platform breakdown */}
      <div className="chart-card">
        <div className="chart-card-title">Par canal</div>
        {platformPieData.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "40px 0",
              color: "var(--text-faint)",
              fontSize: 13,
            }}
          >
            Aucune donnée
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie
                data={platformPieData}
                cx="35%"
                cy="50%"
                innerRadius={45}
                outerRadius={75}
                paddingAngle={3}
                dataKey="value"
                label={({ name, percent, cx: pcx, cy: pcy, midAngle, outerRadius: or }) => {
                  const RADIAN = Math.PI / 180;
                  const radius = or + 18;
                  const x = pcx + radius * Math.cos(-midAngle * RADIAN);
                  const y = pcy + radius * Math.sin(-midAngle * RADIAN);
                  return (
                    <text
                      x={x}
                      y={y}
                      fill="var(--text-faint)"
                      textAnchor={x > pcx ? "start" : "end"}
                      dominantBaseline="central"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {`${(percent * 100).toFixed(0)}%`}
                    </text>
                  );
                }}
                labelLine={false}
              >
                {platformPieData.map((_, idx) => (
                  <Cell
                    key={idx}
                    fill={colors[idx % colors.length]}
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: "var(--bg-card)",
                  border: "1px solid var(--border-primary)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend
                layout="vertical"
                align="right"
                verticalAlign="middle"
                iconType="circle"
                iconSize={8}
                formatter={(value) =>
                  value.charAt(0).toUpperCase() + value.slice(1)
                }
                wrapperStyle={{ fontSize: 12, lineHeight: "22px", paddingLeft: 10 }}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
