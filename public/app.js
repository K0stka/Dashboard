"use strict";

const search = document.querySelector("#search");
const refresh = document.querySelector("#refresh");
const refreshLabel = document.querySelector("#refresh-label");
const manage = document.querySelector("#manage");
const intro = document.querySelector("#intro");
const sync = document.querySelector("#sync");
const errorNotice = document.querySelector("#error");
const count = document.querySelector("#count");
const state = document.querySelector("#state");
const hosts = document.querySelector("#hosts");
const list = document.querySelector("#services");

const drafts = new Map();
let services = [];
let managing = false;
let loaded = false;
let busy = false;
let selectedHost = "";

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) {
    throw new Error(typeof data?.error === "string" ? data.error : "The server could not complete the request.");
  }
  return data;
}

function showError(message = "") {
  errorNotice.hidden = !message;
  errorNotice.textContent = message;
}

function setBusy(value) {
  busy = value;
  search.readOnly = value;
  refresh.disabled = value;
  manage.disabled = value;
  list.setAttribute("aria-busy", String(value));
}

function serviceName(service) {
  return service.customName || service.name || String(service.id);
}

function field(label, value, placeholder) {
  const wrapper = element("label", "field", label);
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.placeholder = placeholder;
  wrapper.append(input);
  return { wrapper, input };
}

function settings(service) {
  const form = element("form", "settings");
  const values = drafts.get(service.id) || {
    name: service.customName || "",
    url: service.customUrl || "",
    visible: service.visible !== false,
  };
  const name = field("Display name override", values.name, service.name || String(service.id));
  const url = field("Launch URL override", values.url, safeUrl(service.url)?.href || "https://");
  url.input.inputMode = "url";
  url.input.autocapitalize = "none";
  url.input.spellcheck = false;
  if (service.portUrls?.length > 1) {
    const suggestions = document.createElement("datalist");
    suggestions.id = `ports-${encodeURIComponent(service.id)}`;
    url.input.setAttribute("list", suggestions.id);
    for (const candidate of service.portUrls) {
      const option = document.createElement("option");
      option.value = candidate;
      suggestions.append(option);
    }
    url.wrapper.append(suggestions);
  }

  const visibility = element("label", "visibility");
  const visible = document.createElement("input");
  visible.type = "checkbox";
  visible.checked = values.visible;
  visibility.append(visible, "Show on dashboard");

  const actions = element("div", "actions");
  const save = element("button", "save", "Save changes");
  save.type = "submit";
  save.setAttribute("aria-label", `Save changes for ${serviceName(service)}`);
  const feedback = element("span", "feedback");
  feedback.setAttribute("role", "status");
  actions.append(save, feedback);
  form.append(visibility, name.wrapper, url.wrapper, actions);

  function readValues() {
    return { name: name.input.value, url: url.input.value, visible: visible.checked };
  }

  form.addEventListener("input", () => {
    drafts.set(service.id, readValues());
    url.input.removeAttribute("aria-invalid");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) {
      feedback.textContent = "Please wait for the current request to finish.";
      return;
    }
    const preference = readValues();
    preference.name = preference.name.trim();
    preference.url = preference.url.trim();
    if (preference.url && !safeUrl(preference.url)) {
      feedback.dataset.error = "true";
      feedback.textContent = "Enter a full HTTP or HTTPS URL, or clear the field to restore the default.";
      url.input.setAttribute("aria-invalid", "true");
      url.input.focus();
      return;
    }
    url.input.removeAttribute("aria-invalid");
    feedback.dataset.error = "false";
    feedback.textContent = "Saving…";
    setBusy(true);
    name.input.readOnly = true;
    url.input.readOnly = true;
    visible.disabled = true;
    let saved = false;
    try {
      const result = await request("/api/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: service.id, ...preference }),
      });
      if (result.ok !== true) throw new Error("The server did not confirm the save.");
      saved = true;
      await loadServices();
      drafts.delete(service.id);
      render({ savedId: service.id, restoreFocus: form.contains(document.activeElement) });
    } catch (error) {
      feedback.dataset.error = "true";
      feedback.textContent = saved
        ? `Changes saved, but the service list could not be updated. ${error.message}`
        : `Could not save changes. ${error.message}`;
    } finally {
      name.input.readOnly = false;
      url.input.readOnly = false;
      visible.disabled = false;
      setBusy(false);
    }
  });

  return { form, save, feedback };
}

function serviceRow(service) {
  const item = document.createElement("li");
  const name = serviceName(service);
  const url = safeUrl(service.customUrl || service.url);
  const row = element(url ? "a" : "div", "service-row");
  const identity = element("div", "identity");
  identity.append(element("h3", "", name));
  if (service.server) {
    const host = element("p", "host", service.server);
    host.dataset.remote = String(service.server === "K0stkaVPS");
    identity.append(host);
  }
  row.append(identity, element("span", "address", url
    ? url.host + (url.pathname === "/" ? "" : url.pathname)
    : "No launch URL"));
  if (url) {
    row.href = url.href;
    row.target = "_blank";
    row.rel = "noopener noreferrer";
    row.setAttribute("aria-label", `Open ${name} (opens in a new tab)`);
    row.append(element("span", "launch", "Open"));
  }
  item.append(row);
  return item;
}

function renderHosts(available) {
  const counts = new Map();
  for (const { server } of services) {
    if (server) counts.set(server, 0);
  }
  for (const { server } of available) {
    if (counts.has(server)) counts.set(server, counts.get(server) + 1);
  }
  if (selectedHost && !counts.has(selectedHost)) selectedHost = "";
  const focusedHost = hosts.contains(document.activeElement) ? document.activeElement.dataset.host : null;
  hosts.replaceChildren();
  for (const [server, total] of [["", available.length], ...[...counts].sort()]) {
    const button = element("button", "host-filter", server || "All servers");
    button.type = "button";
    button.dataset.host = server;
    button.setAttribute("aria-pressed", String(selectedHost === server));
    button.append(element("span", "host-count", loaded ? String(total) : ""));
    button.addEventListener("click", () => {
      if (busy) return;
      selectedHost = server;
      render();
    });
    hosts.append(button);
    if (focusedHost === server) button.focus();
  }
}

function render({ savedId, restoreFocus } = {}) {
  const query = search.value.trim().toLowerCase();
  const available = services.filter((service) => managing || service.visible !== false);
  renderHosts(available);
  const candidates = available.filter(service => !selectedHost || service.server === selectedHost);
  const matches = candidates.filter((service) => {
    const searchable = [serviceName(service), service.name, service.server, service.id, service.customUrl || service.url];
    return searchable.some((value) => String(value ?? "").toLowerCase().includes(query));
  });

  count.textContent = loaded ? `${matches.length} of ${candidates.length} services` : "";
  state.hidden = matches.length > 0;
  if (!loaded) state.textContent = busy ? "Loading services…" : "Service list unavailable. Use Refresh to try again.";
  else if (candidates.length === 0) {
    state.textContent = selectedHost && services.length
      ? "No services are shown for this server."
      : services.length
      ? "All services are hidden. Use Manage services to show them."
      : "No services were discovered.";
  } else if (matches.length === 0) state.textContent = "No services match your search.";

  const fragment = document.createDocumentFragment();
  let savedSettings;
  for (const service of matches) {
    const item = serviceRow(service);
    if (managing) {
      const controls = settings(service);
      const details = document.createElement("details");
      details.open = drafts.has(service.id) || service.id === savedId;
      details.append(element("summary", "", "Edit service"), controls.form);
      item.append(details);
      if (service.id === savedId) savedSettings = controls;
    }
    fragment.append(item);
  }
  list.replaceChildren(fragment);
  if (savedSettings) {
    if (restoreFocus) savedSettings.save.focus();
    savedSettings.feedback.textContent = "Changes saved.";
  } else if (restoreFocus) {
    search.focus();
  }
}

async function loadServices(force = false) {
  const data = await request(force ? "/api/services?refresh=1" : "/api/services", { cache: "no-store" });
  if (!Array.isArray(data.services)) throw new Error("The server returned an invalid service list.");
  services = data.services;
  loaded = true;
  const updatedAt = data.updatedAt ? new Date(data.updatedAt) : null;
  sync.textContent = updatedAt && Number.isFinite(updatedAt.getTime())
    ? `Updated ${updatedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
    : "";
}

async function refreshServices(force = false) {
  if (busy) return;
  setBusy(true);
  showError();
  refreshLabel.textContent = force ? "Refreshing…" : "Refresh";
  try {
    await loadServices(force);
  } catch (error) {
    showError(`Could not ${force ? "refresh" : "load"} services. ${error.message}`);
  } finally {
    refreshLabel.textContent = "Refresh";
    setBusy(false);
    render();
  }
}

search.addEventListener("input", () => render());
refresh.addEventListener("click", () => refreshServices(true));
manage.addEventListener("click", () => {
  managing = !managing;
  manage.setAttribute("aria-pressed", String(managing));
  manage.textContent = managing ? "Done managing" : "Manage services";
  intro.textContent = managing
    ? "Choose which services appear and customize their names and links. Clear an override to restore its default."
    : "Find and open services running in your home lab.";
  render();
});

refreshServices();
