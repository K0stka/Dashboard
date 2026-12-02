"use strict";

const search = document.querySelector("#search");
const manage = document.querySelector("#manage");
const editor = document.querySelector("#editor");
const errorNotice = document.querySelector("#error");
const state = document.querySelector("#state");
const list = document.querySelector("#services");

const drafts = new Map();
let services = [];
let managing = false;
let loaded = false;
let busy = false;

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

const logos = new Map([
  ["backrest", "backrest"], ["dashy", "dashy"], ["databasus", "databasus"],
  ["jellyfin", "jellyfin"], ["komodo-core", "komodo"], ["komodo", "komodo"],
  ["mysql", "mysql"], ["phpmyadmin", "phpmyadmin"], ["speedtest-tracker", "speedtest-tracker"],
  ["speedtest", "speedtest-tracker"], ["umami", "umami"], ["uptime-kuma", "uptime-kuma"],
]);
logos.set("immich", "immich");

function iconFor(service) {
  const icon = element("span", "icon");
  icon.setAttribute("aria-hidden", "true");
  const source = [service.image, service.name].filter(Boolean).join(" ").toLowerCase();
  const logo = [...logos].find(([name]) => new RegExp(`(?:^|[^a-z0-9])${name}(?:$|[^a-z0-9])`).test(source))?.[1];
  function fallback() {
    const colorIndex = [...service.id].reduce((hash, letter) => (hash * 31 + letter.codePointAt(0)) >>> 0, 0) % 4;
    icon.className = "icon " + ["teal", "plum", "blue", "rust"][colorIndex];
    icon.textContent = Array.from(serviceName(service).trim())[0]?.toUpperCase() || "?";
  }
  if (logo) {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", fallback, { once: true });
    image.src = "/assets/apps/" + logo + ".png";
    icon.append(image);
  } else fallback();
  return icon;
}

function render({ savedId, restoreFocus } = {}) {
  const query = search.value.trim().toLowerCase();
  const matches = services.filter(service => managing
    ? [serviceName(service), service.name, service.server].some(value => value?.toLowerCase().includes(query))
    : service.visible !== false);
  const names = new Map();
  for (const service of matches) {
    const name = serviceName(service).toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  state.hidden = matches.length > 0;
  state.textContent = !loaded ? busy ? "Loading services…" : "Service list unavailable."
    : managing ? "No services match your search." : "No visible services. Use Edit to add some.";
  list.className = managing ? "edit-list" : "tiles";
  const fragment = document.createDocumentFragment();
  let savedSettings;
  for (const service of matches) {
    const item = document.createElement("li");
    const name = serviceName(service);
    if (managing) {
      const controls = settings(service);
      const details = document.createElement("details");
      details.open = drafts.has(service.id) || service.id === savedId;
      const summary = element("summary", "", name);
      summary.append(element("small", "", [service.server, service.visible === false ? "Hidden" : ""].filter(Boolean).join(" · ")));
      details.append(summary, controls.form);
      item.append(details);
      if (service.id === savedId) savedSettings = controls;
    } else {
      const url = safeUrl(service.customUrl || service.url);
      const tile = element(url ? "a" : "div", "tile");
      if (url) {
        tile.href = url.href;
        tile.target = "_blank";
        tile.rel = "noopener noreferrer";
      }
      tile.append(iconFor(service), element("span", "name", name));
      if (!url) tile.append(element("small", "", "No link"));
      else if (names.get(name.toLowerCase()) > 1 && service.server) tile.append(element("small", "", service.server));
      item.append(tile);
    }
    fragment.append(item);
  }
  list.replaceChildren(fragment);
  if (savedSettings) {
    if (restoreFocus) savedSettings.save.focus();
    savedSettings.feedback.textContent = "Changes saved.";
  }
}

async function loadServices() {
  const data = await request("/api/services", { cache: "no-store" });
  if (!Array.isArray(data.services)) throw new Error("The server returned an invalid service list.");
  services = data.services;
  loaded = true;
}

async function update() {
  if (busy || (loaded && managing)) return;
  setBusy(true);
  try {
    await loadServices();
    showError();
  } catch (error) {
    showError(error.message);
  } finally {
    setBusy(false);
    render();
  }
}

manage.addEventListener("click", () => {
  managing = !managing;
  manage.setAttribute("aria-pressed", String(managing));
  manage.setAttribute("aria-label", managing ? "Finish editing" : "Edit services");
  manage.title = managing ? "Finish editing" : "Edit services";
  manage.firstElementChild.textContent = managing ? "✓" : "✎";
  editor.hidden = !managing;
  render();
  if (managing) search.focus();
});
search.addEventListener("input", () => render());
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
setInterval(() => { if (!document.hidden) update(); }, 60000);
update();
