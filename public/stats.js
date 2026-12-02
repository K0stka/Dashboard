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
  chart.setAttribute("aria-label", label + " trend, up to 60 minutes, on a 0 to 100 percent scale");
  const ctx = chart.getContext("2d");
  const cutoff = samples.at(-1).time - 59 * 60_000;
  const points = samples.filter(sample => sample.time >= cutoff);
  if (ctx && points.length) {
    ctx.strokeStyle = "#494c59";
    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.lineTo(216, 26);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [index, sample] of points.entries()) {
      const x = 2 + 212 * (sample.time - cutoff) / (59 * 60_000);
      const y = 50 - Math.max(0, Math.min(100, sample[key])) * .48;
      if (index === 0 || sample.time - points[index - 1].time > 120_000) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  row.append(statElement("span", "metric-label", label), chart,
    statElement("strong", "metric-value", Math.round(current) + "%"));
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
        card.append(metric("CPU", server.samples, "cpu", "#93aaff"),
          metric("RAM", server.samples, "memory", "#72d3b9"));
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
