"use strict";

const clock = document.querySelector("#clock");
const clockDate = document.querySelector("#clock-date");
const serverStats = document.querySelector("#server-stats");
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });

function updateClock() {
  const now = new Date();
  clock.dateTime = now.toISOString();
  clock.textContent = timeFormat.format(now);
  clockDate.textContent = dateFormat.format(now);
}

function statElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function metric(label, samples, key, color) {
  const current = samples.at(-1)[key];
  const row = statElement("div", "metric");
  const chart = statElement("canvas", "sparkline");
  chart.width = 216;
  chart.height = 52;
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", label + " usage over the last hour, in three-minute averages");
  const ctx = chart.getContext("2d");
  const buckets = Array.from({ length: 20 }, () => ({ sum: 0, count: 0 }));
  const newest = samples.at(-1).time;
  for (const sample of samples) {
    const index = 19 - Math.floor((newest - sample.time) / 180_000);
    if (!buckets[index]) continue;
    buckets[index].sum += Math.max(0, Math.min(100, sample[key]));
    buckets[index].count++;
  }
  if (ctx) {
    for (const [index, bucket] of buckets.entries()) {
      if (!bucket.count) continue;
      const height = Math.max(3, Math.round(50 * bucket.sum / bucket.count / 100));
      ctx.globalAlpha = index === 19 ? 1 : .58;
      ctx.fillStyle = color;
      ctx.fillRect(index * 11, 51 - height, 7, height);
    }
  }
  const heading = statElement("div", "metric-heading");
  heading.append(statElement("span", "metric-label", label),
    statElement("strong", "metric-value", Math.round(current) + "%"));
  row.append(heading, chart);
  return row;
}

async function updateServerStats() {
  try {
    const response = await fetch("/api/stats", { cache: "no-store" });
    if (!response.ok) throw new Error("Stats request failed.");
    const { servers } = await response.json();
    const cards = servers.map(server => {
      const card = statElement("article", "server-stat");
      card.append(statElement("h2", "", server.name));
      const last = server.samples.at(-1);
      if (last && Date.now() - last.time <= 5 * 60_000) {
        const metrics = statElement("div", "server-metrics");
        metrics.append(metric("CPU", server.samples, "cpu", "#a4b5fb"),
          metric("RAM", server.samples, "memory", "#8bc5b9"));
        card.append(metrics);
      } else {
        card.append(statElement("p", "stats-message", "Stats unavailable"));
      }
      return card;
    });
    serverStats.replaceChildren(...cards);
  } catch {
    serverStats.replaceChildren(statElement("p", "stats-message", "Server stats unavailable"));
  }
}

updateClock();
updateServerStats();
setInterval(updateClock, 1000);
setInterval(() => { if (!document.hidden) updateServerStats(); }, 60000);
