"use strict";

const search = document.querySelector("#search");
const manage = document.querySelector("#manage");
const editor = document.querySelector("#editor");
const dialog = new A11yDialog(editor);
const background = document.querySelectorAll(".top, main");
const closeEditor = document.querySelector("#close-editor");
const toolbar = document.querySelector("#edit-toolbar");
const settingsPanel = document.querySelector("#service-settings");
const errorNotice = document.querySelector("#error");
const state = document.querySelector("#state");
const list = document.querySelector("#services");

const drafts = new Map();
let services = [];
let selectedId;
let editing = false;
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
  closeEditor.disabled = value;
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
  const name = field("Display name", values.name, service.name || String(service.id));
  const url = field("Launch link", values.url, safeUrl(service.url)?.href || "https://");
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
  const visibilityIcon = element("span", visible.checked ? "eye" : "eye off");
  visibilityIcon.setAttribute("aria-hidden", "true");
  visible.addEventListener("change", () => visibilityIcon.classList.toggle("off", !visible.checked));
  visibility.append(visible, visibilityIcon, "Show on dashboard");

  const actions = element("div", "actions");
  const save = element("button", "save", "Save changes");
  save.type = "submit";
  save.setAttribute("aria-label", `Save changes for ${serviceName(service)}`);
  const feedback = element("span", "feedback");
  feedback.setAttribute("role", "status");
  actions.append(save, feedback);
  const reset = element("button", "quiet", "Use defaults");
  reset.type = "button";
  reset.addEventListener("click", () => {
    name.input.value = "";
    url.input.value = "";
    url.input.removeAttribute("aria-invalid");
    drafts.set(service.id, readValues());
    feedback.textContent = "";
    name.input.focus();
  });
  actions.insertBefore(reset, feedback);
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
    reset.disabled = true;
    let saved = false;
    try {
      const result = await request("/api/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: service.id, ...preference }),
      });
      if (result.ok !== true) throw new Error("The server did not confirm the save.");
      saved = true;
      service.customName = preference.name;
      service.customUrl = preference.url;
      service.visible = preference.visible;
      drafts.delete(service.id);
    } catch (error) {
      feedback.dataset.error = "true";
      feedback.textContent = `Could not save changes. ${error.message}`;
    } finally {
      name.input.readOnly = false;
      url.input.readOnly = false;
      visible.disabled = false;
      reset.disabled = false;
      setBusy(false);
    }
    if (saved) {
      dialog.hide();
      render();
      focusEditedTile();
    }
  });

  return { form };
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

function render() {
  const query = search.value.trim().toLowerCase();
  const matches = services.filter(service => editing
    ? [serviceName(service), service.name, service.server].some(value => value?.toLowerCase().includes(query))
    : service.visible !== false);
  const names = new Map();
  for (const service of matches) {
    const name = serviceName(service).toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  state.hidden = matches.length > 0;
  state.textContent = !loaded ? busy ? "Loading services…" : "Service list unavailable."
    : editing ? "No services match your search." : "No visible services. Use Edit to add some.";
  const fragment = document.createDocumentFragment();
  for (const service of matches) {
    const item = document.createElement("li");
    const name = serviceName(service);
    const url = safeUrl(service.customUrl || service.url);
    const tile = element(editing ? "button" : url ? "a" : "div", "tile");
    if (editing) {
      const shown = service.visible !== false;
      tile.type = "button";
      tile.dataset.service = service.id;
      tile.title = name;
      tile.dataset.shown = String(shown);
      tile.setAttribute("aria-label", `Edit ${name}, ${shown ? "shown" : "hidden"}`);
      const badge = element("span", shown ? "eye badge" : "eye badge off");
      badge.setAttribute("aria-hidden", "true");
      tile.append(badge);
      tile.addEventListener("click", event => openSettings(service, event));
    } else if (url) {
      tile.href = url.href;
      tile.target = "_blank";
      tile.rel = "noopener noreferrer";
    }
    tile.append(iconFor(service), element("span", "name", name));
    if (editing && service.server) tile.append(element("small", "", service.server));
    else if (!url) tile.append(element("small", "", "No link"));
    else if (names.get(name.toLowerCase()) > 1 && service.server) tile.append(element("small", "", service.server));
    item.append(tile);
    fragment.append(item);
  }
  list.replaceChildren(fragment);
}

function openSettings(service, event) {
  if (busy) return;
  selectedId = service.id;
  const title = element("div", "settings-title");
  const identity = element("div", "settings-identity");
  identity.append(element("h3", "", serviceName(service)),
    element("p", "settings-meta", [service.server, service.name].filter(Boolean).join(" · ")));
  title.append(iconFor(service), identity);
  settingsPanel.replaceChildren(title, settings(service).form);
  dialog.show(event);
  for (const section of background) section.inert = true;
  document.documentElement.classList.add("editor-open");
}
async function loadServices() {
  const data = await request("/api/services", { cache: "no-store" });
  if (!Array.isArray(data.services)) throw new Error("The server returned an invalid service list.");
  services = data.services;
  loaded = true;
}

async function update() {
  if (busy || editing) return;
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
  editing = !editing;
  toolbar.hidden = !editing;
  manage.setAttribute("aria-pressed", String(editing));
  manage.setAttribute("aria-label", editing ? "Finish editing" : "Edit services");
  manage.title = editing ? "Finish editing" : "Edit services";
  manage.firstElementChild.textContent = editing ? "✓" : "✎";
  search.value = "";
  render();
});
function focusEditedTile() {
  const tile = [...list.querySelectorAll("button[data-service]")].find(button => button.dataset.service === selectedId);
  (tile || manage).focus();
}
dialog.on("hide", event => {
  if (busy) {
    event.preventDefault();
    return;
  }
  for (const section of background) section.inert = false;
  document.documentElement.classList.remove("editor-open");
});
search.addEventListener("input", render);
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
setInterval(() => { if (!document.hidden) update(); }, 60000);
update();
